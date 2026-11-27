/**
 * HPCO Harvest Profile — Google Drive Field Photos Organizer & JSON API
 * ============================================================================
 *
 * SETUP & DEPLOYMENT INSTRUCTIONS
 * 1. Open the Google Sheet linked to your "HARVEST SCHEDULE" Google Form.
 * 2. Go to Extensions -> Apps Script, delete any starter code, and paste
 *    this entire file. Save the project (e.g., "HPCO Drive Photos API").
 * 3. Review the `CONFIG` block below (sheet name / column header keywords).
 * 4. Run `organizeExistingFiles()` once manually from the Apps Script editor
 *    to backfill and organize all previously submitted photos by sender.
 *    (Approve Google Drive & Sheets permissions when prompted.)
 * 5. Set up automatic organization on new Form submissions:
 *    - In Apps Script, open "Triggers" (alarm clock icon on left sidebar).
 *    - Click "+ Add Trigger".
 *    - Choose function: `organizeBySender`
 *    - Event source: "From spreadsheet" -> Event type: "On form submit".
 *    - Save.
 * 6. Deploy as Web App:
 *    - Click "Deploy" -> "New deployment" -> Type: "Web app".
 *    - Execute as: "Me"
 *    - Who has access: "Anyone"
 *    - Copy the Web App URL (`https://script.google.com/macros/s/.../exec`)
 *      and set it as `VITE_DRIVE_PHOTOS_API_URL` in your app `.env`.
 * 7. IMPORTANT SHARING REMINDER:
 *    Set the root Drive folder (`HARVEST SCHEDULE (File responses)`) sharing
 *    to **Anyone with the link -> Viewer** so `drive.google.com/thumbnail`
 *    URLs render directly inside the web app browser.
 */

var CONFIG = {
  // Root Google Drive folder URL or ID ("HARVEST SCHEDULE (File responses)")
  ROOT_FOLDER_URL:
    "https://drive.google.com/drive/folders/1CQDLaZTsGSvPr7s0HGPyjmLr2F7JiTxVz8QNvXg5llu6UFtefx6psxjXAnHzPqzQuZBz_hPd",

  // Parent folder created inside the root folder for sender subfolders
  ORGANIZED_PARENT_NAME: "Organized by Sender",

  // Subfolder names created inside each sender's folder
  SENDER_GEOTAGGED_SUBFOLDER: "Geotagged Photos",
  SENDER_SCREENSHOTS_SUBFOLDER: "Google Earth Screenshots",

  // Existing form upload folders inside the root folder (optional reference)
  GEOTAGGED_SOURCE_FOLDER: "GEOTAGGED PHOTOS (File responses)",
  SCREENSHOTS_SOURCE_FOLDER:
    "Screenshot of the area plotted in Google Earth (File responses)",

  // Leave blank to read the first sheet, or specify the Form Responses sheet name
  FORM_SHEET_NAME: "",

  // Case-insensitive header keyword matches (first matching column is used)
  SENDER_HEADER_KEYWORDS: [
    "sender",
    "planter",
    "submitted by",
    "your name",
    "full name",
    "name",
  ],
  GEOTAGGED_HEADER_KEYWORDS: ["geotagged", "field photo", "geotag"],
  SCREENSHOT_HEADER_KEYWORDS: ["screenshot", "google earth", "plotted"],
  TIMESTAMP_HEADER_KEYWORDS: ["timestamp", "date"],
  EMAIL_HEADER_KEYWORDS: [
    "email address",
    "email",
    "sender email",
    "submitted by email",
  ],
  INSPECTOR_HEADER_KEYWORDS: [
    "inspector",
    "inspector name",
    "submitted by",
    "field inspector",
    "enumerator",
  ],
};

/**
 * Extracts a Google Drive folder or file ID from a URL or returns the raw ID.
 */
function extractDriveId(input) {
  if (!input) return "";
  var str = String(input).trim();
  if (!str) return "";

  var patterns = [
    /\/folders\/([a-zA-Z0-9_-]{10,})/,
    /\/file\/d\/([a-zA-Z0-9_-]{10,})/,
    /[?&]id=([a-zA-Z0-9_-]{10,})/,
    /\/d\/([a-zA-Z0-9_-]{10,})/,
  ];

  for (var i = 0; i < patterns.length; i++) {
    var match = str.match(patterns[i]);
    if (match && match[1]) {
      return match[1];
    }
  }

  if (/^[a-zA-Z0-9_-]{15,}$/.test(str)) {
    return str;
  }
  return "";
}

/**
 * Parses one cell containing single or multiple comma-/newline-separated
 * Google Drive URLs (supporting `open?id=...`, `/file/d/...`, `uc?id=...`).
 */
function extractDriveFileIds(cellValue) {
  if (!cellValue) return [];
  var parts = String(cellValue).split(/[\n,]+/);
  var ids = [];
  var seen = {};

  for (var i = 0; i < parts.length; i++) {
    var id = extractDriveId(parts[i]);
    if (id && !seen[id]) {
      seen[id] = true;
      ids.push(id);
    }
  }
  return ids;
}

/**
 * Normalizes a sender/planter name for consistent matching & deduplication.
 */
function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sanitizes a sender name so it is safe to use as a Google Drive folder name.
 */
function sanitizeFolderName(name) {
  var cleaned = String(name || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "Unknown Sender";
}

function getRootFolder() {
  var rootId = extractDriveId(CONFIG.ROOT_FOLDER_URL);
  if (!rootId) {
    throw new Error(
      "Invalid CONFIG.ROOT_FOLDER_URL: could not parse folder ID.",
    );
  }
  return DriveApp.getFolderById(rootId);
}

function getOrCreateSubfolder(parentFolder, folderName) {
  var existing = parentFolder.getFoldersByName(folderName);
  if (existing.hasNext()) {
    return existing.next();
  }
  return parentFolder.createFolder(folderName);
}

function setPublicViewAccess(target, label) {
  if (!target || typeof target.setSharing !== "function") return false;
  try {
    target.setSharing(
      DriveApp.Access.ANYONE_WITH_LINK,
      DriveApp.Permission.VIEW,
    );
    return true;
  } catch (err) {
    Logger.log(
      "Warning: could not set ANYONE_WITH_LINK VIEW on " +
        (label || "item") +
        ": " +
        err,
    );
    return false;
  }
}

/**
 * Finds or creates a sender's folder inside `Organized by Sender`, matching
 * case-insensitively across normalized names so "Juan Dela Cruz" and
 * "JUAN DELA CRUZ" land in the same folder.
 */
function getOrCreateSenderFolders(organizedRoot, senderName) {
  var displayName = sanitizeFolderName(senderName);
  var targetNorm = normalizeName(displayName);
  var senderFolder = null;

  var folders = organizedRoot.getFolders();
  while (folders.hasNext()) {
    var folder = folders.next();
    if (normalizeName(folder.getName()) === targetNorm) {
      senderFolder = folder;
      break;
    }
  }

  if (!senderFolder) {
    senderFolder = organizedRoot.createFolder(displayName);
  }

  var geotaggedFolder = getOrCreateSubfolder(
    senderFolder,
    CONFIG.SENDER_GEOTAGGED_SUBFOLDER,
  );
  var screenshotsFolder = getOrCreateSubfolder(
    senderFolder,
    CONFIG.SENDER_SCREENSHOTS_SUBFOLDER,
  );

  setPublicViewAccess(senderFolder, 'sender folder "' + displayName + '"');
  setPublicViewAccess(
    geotaggedFolder,
    'geotagged folder for "' + displayName + '"',
  );
  setPublicViewAccess(
    screenshotsFolder,
    'screenshots folder for "' + displayName + '"',
  );

  return {
    senderFolder: senderFolder,
    geotaggedFolder: geotaggedFolder,
    screenshotsFolder: screenshotsFolder,
  };
}

function findColumnIndex(headers, keywords) {
  for (var k = 0; k < keywords.length; k++) {
    var kw = String(keywords[k]).toLowerCase();
    for (var c = 0; c < headers.length; c++) {
      var h = String(headers[c] || "")
        .toLowerCase()
        .trim();
      if (h && h.indexOf(kw) !== -1) {
        return c;
      }
    }
  }
  return -1;
}

function getFormSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error(
      "No active spreadsheet found. Open this script from the Form Responses Google Sheet.",
    );
  }
  if (CONFIG.FORM_SHEET_NAME) {
    var named = ss.getSheetByName(CONFIG.FORM_SHEET_NAME);
    if (named) return named;
  }
  return ss.getSheets()[0];
}

function folderContainsFile(folder, fileId) {
  var files = folder.getFiles();
  while (files.hasNext()) {
    if (files.next().getId() === fileId) {
      return true;
    }
  }
  return false;
}

/**
 * Places a Drive file into `targetFolder` without breaking the original Google
 * Form sheet URL (moving preserves the exact FILE_ID; falls back to shortcut
 * if cross-owner permissions block moveTo).
 */
function placeFileInSenderFolder(fileId, targetFolder) {
  if (!fileId) return false;
  try {
    var file = DriveApp.getFileById(fileId);
    setPublicViewAccess(file, "file " + fileId);

    if (folderContainsFile(targetFolder, fileId)) {
      return true;
    }
    try {
      file.moveTo(targetFolder);
      setPublicViewAccess(file, "moved file " + fileId);
      return true;
    } catch (moveErr) {
      if (typeof targetFolder.createShortcut === "function") {
        var shortcut = targetFolder.createShortcut(fileId);
        setPublicViewAccess(shortcut, "shortcut for " + fileId);
        return true;
      }
      Logger.log("Could not move or shortcut file " + fileId + ": " + moveErr);
      return false;
    }
  } catch (err) {
    Logger.log("Skipping fileId " + fileId + ": " + err);
    return false;
  }
}

function processFormRow(organizedRoot, columnMap, rowValues) {
  var senderRaw = columnMap.sender >= 0 ? rowValues[columnMap.sender] : "";
  var senderName = sanitizeFolderName(senderRaw);
  var geoCell = columnMap.geotagged >= 0 ? rowValues[columnMap.geotagged] : "";
  var ssCell = columnMap.screenshot >= 0 ? rowValues[columnMap.screenshot] : "";

  var geoIds = extractDriveFileIds(geoCell);
  var ssIds = extractDriveFileIds(ssCell);
  if (geoIds.length === 0 && ssIds.length === 0) {
    return 0;
  }

  var folders = getOrCreateSenderFolders(organizedRoot, senderName);
  var count = 0;

  for (var i = 0; i < geoIds.length; i++) {
    if (placeFileInSenderFolder(geoIds[i], folders.geotaggedFolder)) {
      count += 1;
    }
  }
  for (var j = 0; j < ssIds.length; j++) {
    if (placeFileInSenderFolder(ssIds[j], folders.screenshotsFolder)) {
      count += 1;
    }
  }
  return count;
}

function resolveColumnMap(headers) {
  return {
    sender: findColumnIndex(headers, CONFIG.SENDER_HEADER_KEYWORDS),
    geotagged: findColumnIndex(headers, CONFIG.GEOTAGGED_HEADER_KEYWORDS),
    screenshot: findColumnIndex(headers, CONFIG.SCREENSHOT_HEADER_KEYWORDS),
    timestamp: findColumnIndex(headers, CONFIG.TIMESTAMP_HEADER_KEYWORDS),
    email: findColumnIndex(headers, CONFIG.EMAIL_HEADER_KEYWORDS),
    inspector: findColumnIndex(headers, CONFIG.INSPECTOR_HEADER_KEYWORDS),
  };
}

function cleanOptionalText(value) {
  var text = String(value == null ? "" : value).trim();
  return text ? text : null;
}

/**
 * Fallback parser for Google Forms uploaded filenames (`... - <Name>.ext` or `Inspector-<Name>`).
 */
function extractInspectorFromFilename(filename) {
  var raw = String(filename || "").trim();
  if (!raw) return null;

  var base = raw.replace(/\.[^.]+$/, "").trim();
  var tagged = base.match(/(?:^|[\s_-])inspector[-_\s]+(.+)$/i);
  if (tagged && tagged[1]) {
    var parsedTag = tagged[1].replace(/\s+/g, " ").trim();
    if (parsedTag) return parsedTag;
  }

  var sepIdx = base.lastIndexOf(" - ");
  if (sepIdx > -1) {
    var candidate = base.slice(sepIdx + 3).replace(/\s+/g, " ").trim();
    if (candidate && !/^\d+$/.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

function buildFileMetaById() {
  var map = {};
  try {
    var sheet = getFormSheet();
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow < 2 || lastCol < 1) return map;

    var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var col = resolveColumnMap(values[0]);

    for (var r = 1; r < values.length; r++) {
      var row = values[r];
      var inspectorEmail = col.email >= 0 ? cleanOptionalText(row[col.email]) : null;
      var inspectorName = col.inspector >= 0 ? cleanOptionalText(row[col.inspector]) : null;
      if (!inspectorEmail && !inspectorName) continue;

      var geoIds = col.geotagged >= 0 ? extractDriveFileIds(row[col.geotagged]) : [];
      var ssIds = col.screenshot >= 0 ? extractDriveFileIds(row[col.screenshot]) : [];
      var allIds = geoIds.concat(ssIds);

      for (var i = 0; i < allIds.length; i++) {
        map[allIds[i]] = {
          inspectorName: inspectorName,
          inspectorEmail: inspectorEmail,
        };
      }
    }
  } catch (err) {
    Logger.log("Warning: could not index sheet inspector/email metadata: " + err);
  }
  return map;
}

/**
 * Installable `On form submit` trigger handler.
 * Automatically organizes uploaded geotagged photos and Google Earth
 * screenshots into `Organized by Sender/<Sender Name>/...`.
 */
function organizeBySender(e) {
  if (!e || !e.range) {
    return organizeExistingFiles();
  }

  var sheet = e.range.getSheet();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var columnMap = resolveColumnMap(headers);
  var rowValues = sheet
    .getRange(e.range.getRow(), 1, 1, sheet.getLastColumn())
    .getValues()[0];

  var rootFolder = getRootFolder();
  var organizedRoot = getOrCreateSubfolder(
    rootFolder,
    CONFIG.ORGANIZED_PARENT_NAME,
  );
  setPublicViewAccess(rootFolder, "root folder");
  setPublicViewAccess(organizedRoot, CONFIG.ORGANIZED_PARENT_NAME);
  return processFormRow(organizedRoot, columnMap, rowValues);
}

/**
 * Manual backfill function: scans every row in the Form Responses sheet
 * and organizes all existing files into sender subfolders idempotently.
 */
function organizeExistingFiles() {
  var sheet = getFormSheet();
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 1) {
    Logger.log("No form submission rows found.");
    return 0;
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var columnMap = resolveColumnMap(values[0]);
  var rootFolder = getRootFolder();
  var organizedRoot = getOrCreateSubfolder(
    rootFolder,
    CONFIG.ORGANIZED_PARENT_NAME,
  );
  setPublicViewAccess(rootFolder, "root folder");
  setPublicViewAccess(organizedRoot, CONFIG.ORGANIZED_PARENT_NAME);

  var processedCount = 0;
  for (var r = 1; r < values.length; r++) {
    processedCount += processFormRow(organizedRoot, columnMap, values[r]);
  }
  Logger.log(
    "Organized " +
      processedCount +
      " photo file(s) across " +
      (values.length - 1) +
      " row(s).",
  );
  return processedCount;
}

/**
 * Standalone helper: walks the root and organized sender folders and sets
 * `ANYONE_WITH_LINK` (`VIEW`) sharing on folders and every photo inside.
 */
function makeOrganizedPhotosPublic() {
  var rootFolder = getRootFolder();
  setPublicViewAccess(rootFolder, "root folder");

  var updatedFiles = 0;
  var updatedFolders = 0;

  function shareFolderTree(folder, depthLabel) {
    if (!folder) return;
    if (setPublicViewAccess(folder, depthLabel || folder.getName())) {
      updatedFolders += 1;
    }

    var files = folder.getFiles();
    while (files.hasNext()) {
      var file = files.next();
      if (file.isTrashed()) continue;
      var target = file;
      if (
        typeof file.getTargetId === "function" &&
        file.getMimeType() === "application/vnd.google-apps.shortcut"
      ) {
        try {
          var targetId = file.getTargetId();
          if (targetId) target = DriveApp.getFileById(targetId);
        } catch (err) {
          // Keep original file handle if shortcut resolution fails
        }
      }
      if (setPublicViewAccess(target, target.getName())) {
        updatedFiles += 1;
      }
    }

    var subfolders = folder.getFolders();
    while (subfolders.hasNext()) {
      var sub = subfolders.next();
      if (!sub.isTrashed()) {
        shareFolderTree(sub, sub.getName());
      }
    }
  }

  var organizedIter = rootFolder.getFoldersByName(CONFIG.ORGANIZED_PARENT_NAME);
  if (organizedIter.hasNext()) {
    shareFolderTree(organizedIter.next(), CONFIG.ORGANIZED_PARENT_NAME);
  }

  Logger.log(
    "Updated sharing on " +
      updatedFolders +
      " folder(s) and " +
      updatedFiles +
      " file(s).",
  );
  return { folders: updatedFolders, files: updatedFiles };
}

function serializeDriveFile(file, fileMetaMap) {
  var resolvedFile = file;
  if (
    typeof file.getTargetId === "function" &&
    file.getMimeType() === "application/vnd.google-apps.shortcut"
  ) {
    try {
      var targetId = file.getTargetId();
      if (targetId) {
        resolvedFile = DriveApp.getFileById(targetId);
      }
    } catch (err) {
      // Fall back to shortcut metadata if target lookup fails
    }
  }

  var fileId = resolvedFile.getId();
  var fileName = resolvedFile.getName();
  var created = resolvedFile.getDateCreated();
  var sheetMeta = fileMetaMap && fileMetaMap[fileId] ? fileMetaMap[fileId] : null;
  var inspectorName =
    (sheetMeta && sheetMeta.inspectorName) ||
    extractInspectorFromFilename(fileName) ||
    null;
  var inspectorEmail = (sheetMeta && sheetMeta.inspectorEmail) || null;

  return {
    id: fileId,
    name: fileName,
    thumbnailUrl:
      "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w800",
    fullUrl: "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w2000",
    lh3ThumbnailUrl: "https://lh3.googleusercontent.com/d/" + fileId + "=w800",
    lh3FullUrl: "https://lh3.googleusercontent.com/d/" + fileId + "=w2000",
    driveUrl: "https://drive.google.com/file/d/" + fileId + "/view",
    uploadedAt: created ? created.toISOString() : new Date().toISOString(),
    inspectorName: inspectorName,
    inspectorEmail: inspectorEmail,
  };
}

function collectFilesFromFolder(folder, fileMetaMap) {
  var items = [];
  if (!folder) return items;

  var files = folder.getFiles();
  while (files.hasNext()) {
    var file = files.next();
    if (file.isTrashed()) continue;
    items.push(serializeDriveFile(file, fileMetaMap));
  }

  items.sort(function (a, b) {
    return b.uploadedAt.localeCompare(a.uploadedAt);
  });
  return items;
}

function collectDeduplicatedInspectors(geotaggedPhotos, googleEarthScreenshots) {
  var list = [];
  var seen = {};
  var combined = (geotaggedPhotos || []).concat(googleEarthScreenshots || []);

  for (var i = 0; i < combined.length; i++) {
    var item = combined[i];
    var name = item && item.inspectorName ? String(item.inspectorName).trim() : null;
    var email = item && item.inspectorEmail ? String(item.inspectorEmail).trim() : null;
    if (!name && !email) continue;

    var key = String(name || "").toLowerCase() + "|" + String(email || "").toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    list.push({
      name: name,
      email: email,
    });
  }
  return list;
}

/**
 * Web App GET endpoint returning CORS-friendly JSON grouped by sender.
 */
function doGet(e) {
  try {
    var rootFolder = getRootFolder();
    var fileMetaMap = buildFileMetaById();
    var organizedIter = rootFolder.getFoldersByName(
      CONFIG.ORGANIZED_PARENT_NAME,
    );
    var senders = [];

    if (organizedIter.hasNext()) {
      var organizedRoot = organizedIter.next();
      var senderFolders = organizedRoot.getFolders();

      while (senderFolders.hasNext()) {
        var senderFolder = senderFolders.next();
        if (senderFolder.isTrashed()) continue;

        var senderName = senderFolder.getName();
        var geoIter = senderFolder.getFoldersByName(
          CONFIG.SENDER_GEOTAGGED_SUBFOLDER,
        );
        var ssIter = senderFolder.getFoldersByName(
          CONFIG.SENDER_SCREENSHOTS_SUBFOLDER,
        );

        var geotaggedPhotos = geoIter.hasNext()
          ? collectFilesFromFolder(geoIter.next(), fileMetaMap)
          : [];
        var googleEarthScreenshots = ssIter.hasNext()
          ? collectFilesFromFolder(ssIter.next(), fileMetaMap)
          : [];
        var totalPhotos =
          geotaggedPhotos.length + googleEarthScreenshots.length;

        if (totalPhotos === 0) continue;

        senders.push({
          senderName: senderName,
          normalizedName: normalizeName(senderName),
          totalPhotos: totalPhotos,
          inspectors: collectDeduplicatedInspectors(
            geotaggedPhotos,
            googleEarthScreenshots,
          ),
          geotaggedPhotos: geotaggedPhotos,
          googleEarthScreenshots: googleEarthScreenshots,
        });
      }

      senders.sort(function (a, b) {
        return a.senderName.localeCompare(b.senderName);
      });
    }

    var payload = {
      updatedAt: new Date().toISOString(),
      senders: senders,
    };

    return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
      ContentService.MimeType.JSON,
    );
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({
        error:
          err && err.message ? err.message : "Failed to read Drive photos.",
        updatedAt: new Date().toISOString(),
        senders: [],
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
