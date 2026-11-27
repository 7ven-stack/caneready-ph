/**
 * HPCO Harvest Profile — Google Drive Field Photos Organizer & JSON API
 * ============================================================================
 *
 * SETUP & DEPLOYMENT INSTRUCTIONS
 * 1. Open the Google Sheet linked to your "HARVEST SCHEDULE" Google Form.
 * 2. Go to Extensions -> Apps Script, delete any starter code, and paste
 *    this entire file. Save the project (e.g., "HPCO Drive Photos API").
 * 3. Review the `CONFIG` block below (sheet name / column header keywords).
 * 4. Run `organizeExistingFiles()` from the Apps Script editor to backfill
 *    and organize submitted photos by sender. It is resumable: if you have a
 *    large archive and it pauses near the 6-minute limit, simply run it again
 *    and it will skip already-organized files.
 * 5. Run `makeOrganizedPhotosPublic()` if any existing uploaded files do not
 *    yet have "Anyone with the link (Viewer)" permissions.
 * 6. Set up automatic organization on new Form submissions:
 *    - In Apps Script, open "Triggers" (alarm clock icon on left sidebar).
 *    - Click "+ Add Trigger".
 *    - Choose function: `organizeBySender`
 *    - Event source: "From spreadsheet" -> Event type: "On form submit".
 *    - Save.
 * 7. Deploy as Web App:
 *    - Click "Deploy" -> "New deployment" (or "Manage deployments" -> Edit ->
 *      "New version") -> Type: "Web app".
 *    - Execute as: "Me"
 *    - Who has access: "Anyone"
 *    - Copy the Web App URL (`https://script.google.com/macros/s/.../exec`)
 *      and set it as `VITE_DRIVE_PHOTOS_API_URL` in your app `.env`.
 * Copy Image uses this deployment to read images already shared by link in Drive.
 * RSSI uses the same deployment with `?source=rssi`. Run
 * `organizeExistingRssiFiles()` for RSSI backfill and `makeRssiPhotosPublic()`
 * to enable link viewing for the backfill.
 * Run `installRssiFormSubmitTrigger()` once from this Apps Script editor to auto-sort new RSSI submissions.
 */

var CONFIG = {
  DEFAULT_SOURCE: "harvest",
  SOURCES: {
    harvest: {
      LABEL: "Harvest Schedule",
      SPREADSHEET_URL:
        "https://docs.google.com/spreadsheets/d/1JDTrMIXAzA3eBJaJerudn_ZiUgNVNqlxotnVR_Ja9SA/edit",
      RESPONSE_FOLDER_URL:
        "https://drive.google.com/drive/folders/1m2VsNoFKSkBz2GQ7J5PwrYX_1aspQJaWefXVzG0W-SCsncQ8f9HfGFBjOC-XmaPG9XYiGo-7",
      // Preserve the existing sender folders in the Harvest geotagged upload folder.
      ORGANIZER_FOLDER_URL:
        "https://drive.google.com/drive/folders/1CQDLaZTsGSvPr7s0HGPyjmLr2F7JiTxVz8QNvXg5llu6UFtefx6psxjXAnHzPqzQuZBz_hPd",
      SOURCE_FOLDERS: {
        "GEOTAGGED PHOTOS (File responses)": "geotagged",
        "Screenshot of the area plotted in Google Earth (File responses)": "screenshot",
      },
      SENDER_HEADER_KEYWORDS: [
        "planter's name", "planter", "farm owner", "landowner", "owner",
        "account name", "sender", "your name", "full name", "name",
      ],
      GEOTAGGED_HEADER_KEYWORDS: [
        "geotagged", "field photo", "geotag", "actual photo", "cane photo", "site photo",
      ],
      SCREENSHOT_HEADER_KEYWORDS: [
        "screenshot", "google earth", "plotted", "map image", "sketch",
      ],
      TIMESTAMP_HEADER_KEYWORDS: [
        "timestamp", "date submitted", "submission date", "date of inspection", "date",
      ],
      EMAIL_HEADER_KEYWORDS: ["email address", "sender email", "submitted by email", "email"],
      INSPECTOR_HEADER_KEYWORDS: [
        "name of inspector", "inspector", "inspector name", "field inspector",
        "enumerator", "submitted by", "uploaded by",
      ],
      INCLUDE_OTHER_UPLOADS: true,
      SHARE_WHEN_ORGANIZING: true,
    },
    rssi: {
      LABEL: "RSSI Inspection",
      SPREADSHEET_URL:
        "https://docs.google.com/spreadsheets/d/1aSGY06lOn3ps6ybrg_VHQcvPHUI7WuIBX7NO5OWB2JY/edit",
      RESPONSE_FOLDER_URL:
        "https://drive.google.com/drive/folders/1QE6aZE_EryDbr02DBDeFSYONEquiEswjmxA7hKJix_KGgzudMv_VCcnqi4ouXzsKnRHR2ZEQ",
      FORM_SHEET_NAME: "Form Responses 1",
      SOURCE_FOLDERS: {
        "Geotagged Photos (File responses)": "geotagged",
        "Field Condition Photos (File responses)": "geotagged",
        "Field Entrance or Landmark (File responses)": "geotagged",
        "Screenshot of the area plotted in Google Earth (File responses)": "screenshot",
      },
      SENDER_HEADER_KEYWORDS: ["Planter's Name"],
      GEOTAGGED_HEADER_KEYWORDS: ["Geotagged Photos", "Field Condition Photos", "Field Entrance or Landmark"],
      SCREENSHOT_HEADER_KEYWORDS: ["Screenshot of the area plotted in Google Earth"],
      TIMESTAMP_HEADER_KEYWORDS: ["Timestamp", "Date of Inspection"],
      EMAIL_HEADER_KEYWORDS: ["Email Address"],
      INSPECTOR_HEADER_KEYWORDS: ["Field Evaluator"],
    },
  },

  // Parent folder created inside the root folder for sender subfolders
  ORGANIZED_PARENT_NAME: "Organized by Sender",

  // Subfolder names created inside each sender's folder
  SENDER_GEOTAGGED_SUBFOLDER: "Geotagged Photos",
  SENDER_SCREENSHOTS_SUBFOLDER: "Google Earth Screenshots",

  // Default fallback folder/sender name when a form row has blank planter/sender name
  UNSPECIFIED_SENDER_NAME: "Unspecified Planter",

  // Max runtime (ms) for organizeExistingFiles() before pausing safely (4.5 min)
  MAX_BACKFILL_RUNTIME_MS: 270000,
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
 * Parses one cell containing single or multiple comma-/newline-/space-separated
 * Google Drive URLs (supporting `open?id=...`, `/file/d/...`, `uc?id=...`).
 * Returns `{ ids: string[], skipped: number }`.
 */
function parseDriveCellUrls(cellValue) {
  if (cellValue == null || cellValue === "") {
    return { ids: [], skipped: 0 };
  }
  var raw = String(cellValue).trim();
  if (!raw) {
    return { ids: [], skipped: 0 };
  }

  var parts = raw.split(/[\n,]+/);
  var ids = [];
  var seen = {};
  var skipped = 0;

  for (var i = 0; i < parts.length; i++) {
    var token = String(parts[i] || "").trim();
    if (!token) continue;

    // Also handle multiple URLs pasted without commas (space-separated https://...)
    var subTokens =
      token.indexOf("http") !== -1 && token.split(/https?:\/\//).length > 2
        ? token.match(/https?:\/\/[^\s,]+/g) || [token]
        : [token];

    for (var s = 0; s < subTokens.length; s++) {
      var candidate = String(subTokens[s] || "").trim();
      if (!candidate) continue;
      var id = extractDriveId(candidate);
      if (id) {
        if (!seen[id]) {
          seen[id] = true;
          ids.push(id);
        }
      } else if (/drive\.google\.com|docs\.google\.com|https?:\/\//i.test(candidate)) {
        skipped += 1;
      }
    }
  }

  return { ids: ids, skipped: skipped };
}

function extractDriveFileIds(cellValue) {
  return parseDriveCellUrls(cellValue).ids;
}

/**
 * Normalizes a sender/planter name for consistent matching & deduplication.
 */
function normalizeName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/[.,'"`\-()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sanitizes a sender name so it is safe to use as a Google Drive folder name.
 * Blank names group under `"Unspecified Planter"`.
 */
function sanitizeFolderName(name) {
  var cleaned = String(name == null ? "" : name)
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || /^(n\/a|none|null|undefined|-|—)$/i.test(cleaned)) {
    return CONFIG.UNSPECIFIED_SENDER_NAME;
  }
  return cleaned;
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
    var dupIdx = parsedTag.indexOf(" - ");
    if (dupIdx > -1) {
      var head = parsedTag.slice(0, dupIdx).trim();
      var tail = parsedTag.slice(dupIdx + 3).trim();
      if (tail && !/^\d+$/.test(tail)) {
        parsedTag = normalizeName(head) === normalizeName(tail) ? tail : head;
      } else {
        parsedTag = head;
      }
    }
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

function getRootFolder(folderUrl) {
  var rootId = extractDriveId(folderUrl);
  if (!rootId) {
    throw new Error(
      "Could not parse the configured Drive folder ID.",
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
    target.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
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
 * case-insensitively across normalized names.
 */
function getOrCreateSenderFolders(organizedRoot, senderName, folderCache, source) {
  var displayName = sanitizeFolderName(senderName);
  var targetNorm = normalizeName(displayName);

  if (folderCache && folderCache[targetNorm]) {
    return folderCache[targetNorm];
  }

  var senderFolder = null;
  var folders = organizedRoot.getFolders();
  while (folders.hasNext()) {
    var folder = folders.next();
    if (normalizeName(folder.getName()) === targetNorm) {
      senderFolder = folder;
      break;
    }
  }

  var folderIsNew = !senderFolder;
  if (folderIsNew) senderFolder = organizedRoot.createFolder(displayName);
  if (source.SHARE_WHEN_ORGANIZING && (folderIsNew || source.SHARE_EXISTING_UPLOADS)) {
    setPublicViewAccess(senderFolder, 'sender folder "' + displayName + '"');
  }

  var geotaggedFolder = getOrCreateSubfolder(
    senderFolder,
    CONFIG.SENDER_GEOTAGGED_SUBFOLDER,
  );
  var screenshotsFolder = getOrCreateSubfolder(
    senderFolder,
    CONFIG.SENDER_SCREENSHOTS_SUBFOLDER,
  );

  var result = {
    senderFolder: senderFolder,
    geotaggedFolder: geotaggedFolder,
    screenshotsFolder: screenshotsFolder,
  };

  if (folderCache) {
    folderCache[targetNorm] = result;
  }
  return result;
}

function headerMatchesAny(headerText, keywords) {
  var h = String(headerText || "")
    .toLowerCase()
    .trim();
  if (!h) return false;
  for (var k = 0; k < keywords.length; k++) {
    var kw = String(keywords[k]).toLowerCase();
    if (h.indexOf(kw) !== -1) return true;
  }
  return false;
}

function findColumnIndex(headers, keywords, excludeIndices) {
  var excluded = excludeIndices || {};
  for (var k = 0; k < keywords.length; k++) {
    var kw = String(keywords[k]).toLowerCase();
    for (var c = 0; c < headers.length; c++) {
      if (excluded[c]) continue;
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

/**
 * Returns ALL column indices whose header matches any keyword in `keywords`.
 */
function findAllColumnIndices(headers, keywords, excludeIndices) {
  var excluded = excludeIndices || {};
  var indices = [];
  for (var c = 0; c < headers.length; c++) {
    if (excluded[c]) continue;
    if (headerMatchesAny(headers[c], keywords)) {
      indices.push(c);
    }
  }
  return indices;
}

/**
 * Resolves single metadata columns + ALL photo upload columns across the header row.
 */
function resolveColumnMap(headers, source) {
  var screenshotCols = findAllColumnIndices(headers, source.SCREENSHOT_HEADER_KEYWORDS);
  var screenshotSet = {};
  for (var i = 0; i < screenshotCols.length; i++) {
    screenshotSet[screenshotCols[i]] = true;
  }

  var geotaggedCols = findAllColumnIndices(
    headers,
    source.GEOTAGGED_HEADER_KEYWORDS,
    screenshotSet,
  );
  var photoColsSet = {};
  for (var s = 0; s < screenshotCols.length; s++) photoColsSet[screenshotCols[s]] = true;
  for (var g = 0; g < geotaggedCols.length; g++) photoColsSet[geotaggedCols[g]] = true;

  var emailCol = findColumnIndex(headers, source.EMAIL_HEADER_KEYWORDS, photoColsSet);
  var inspectorCol = findColumnIndex(headers, source.INSPECTOR_HEADER_KEYWORDS, photoColsSet);

  var senderExcluded = {};
  for (var key in photoColsSet) senderExcluded[key] = true;
  if (emailCol >= 0) senderExcluded[emailCol] = true;
  if (inspectorCol >= 0) senderExcluded[inspectorCol] = true;

  var senderCol = findColumnIndex(headers, source.SENDER_HEADER_KEYWORDS, senderExcluded);
  // Fallback if the form only has one name column shared with inspector/sender
  if (senderCol < 0) {
    senderCol = findColumnIndex(headers, source.SENDER_HEADER_KEYWORDS, photoColsSet);
  }

  // Also allow additional sender/planter name columns in case earlier columns are blank on some rows
  var allSenderCols = findAllColumnIndices(headers, source.SENDER_HEADER_KEYWORDS, senderExcluded);
  if (senderCol >= 0) {
    allSenderCols = allSenderCols.filter(function (col) {
      return col !== senderCol;
    });
    allSenderCols.unshift(senderCol);
  }

  return {
    sender: senderCol,
    senderCols: allSenderCols,
    geotagged: geotaggedCols.length > 0 ? geotaggedCols[0] : -1,
    geotaggedCols: geotaggedCols,
    screenshot: screenshotCols.length > 0 ? screenshotCols[0] : -1,
    screenshotCols: screenshotCols,
    timestamp: findColumnIndex(headers, source.TIMESTAMP_HEADER_KEYWORDS, photoColsSet),
    inspectionDate: findColumnIndex(headers, ["date of inspection"], photoColsSet),
    email: emailCol,
    inspector: inspectorCol,
  };
}

/**
 * Extracts sender name, inspector, email, timestamp, and ALL geotagged/screenshot
 * file IDs from a single Form Responses row (including any unmatched column that
 * contains a `drive.google.com` link).
 */
function parseFormRowData(headers, columnMap, rowValues, source) {
  var senderRaw = "";
  if (columnMap.senderCols && columnMap.senderCols.length > 0) {
    for (var sc = 0; sc < columnMap.senderCols.length; sc++) {
      var candidateSender = cleanOptionalText(rowValues[columnMap.senderCols[sc]]);
      if (candidateSender) {
        senderRaw = candidateSender;
        break;
      }
    }
  } else if (columnMap.sender >= 0) {
    senderRaw = cleanOptionalText(rowValues[columnMap.sender]) || "";
  }
  var senderName = sanitizeFolderName(senderRaw);

  var inspectorEmail =
    columnMap.email >= 0 ? cleanOptionalText(rowValues[columnMap.email]) : null;
  var inspectorName =
    columnMap.inspector >= 0
      ? cleanOptionalText(rowValues[columnMap.inspector])
      : null;

  var rowTimestampIso = null;
  var dateColumns = [columnMap.timestamp, columnMap.inspectionDate];
  for (var d = 0; d < dateColumns.length; d++) {
    var rawTs = rowValues[dateColumns[d]];
    if (!rawTs) continue;
    var parsedDate = rawTs instanceof Date ? rawTs : new Date(rawTs);
    if (!isNaN(parsedDate.getTime())) {
      rowTimestampIso = parsedDate.toISOString();
      break;
    }
  }

  var geoIds = [];
  var ssIds = [];
  var seenGeo = {};
  var seenSs = {};
  var checkedCols = {};
  var skippedUrls = 0;

  for (var g = 0; g < columnMap.geotaggedCols.length; g++) {
    var gCol = columnMap.geotaggedCols[g];
    checkedCols[gCol] = true;
    var parsedGeo = parseDriveCellUrls(rowValues[gCol]);
    skippedUrls += parsedGeo.skipped;
    for (var gi = 0; gi < parsedGeo.ids.length; gi++) {
      var gid = parsedGeo.ids[gi];
      if (!seenGeo[gid]) {
        seenGeo[gid] = true;
        geoIds.push(gid);
      }
    }
  }

  for (var s = 0; s < columnMap.screenshotCols.length; s++) {
    var sCol = columnMap.screenshotCols[s];
    checkedCols[sCol] = true;
    var parsedSs = parseDriveCellUrls(rowValues[sCol]);
    skippedUrls += parsedSs.skipped;
    for (var si = 0; si < parsedSs.ids.length; si++) {
      var sid = parsedSs.ids[si];
      if (!seenSs[sid]) {
        seenSs[sid] = true;
        ssIds.push(sid);
      }
    }
  }

  // Harvest also accepts legacy uploads in additional or renamed columns.
  for (var c = 0; source.INCLUDE_OTHER_UPLOADS && c < rowValues.length; c++) {
    if (checkedCols[c]) continue;
    var cellVal = rowValues[c];
    if (cellVal == null || cellVal === "") continue;
    var cellStr = String(cellVal);
    if (cellStr.indexOf("drive.google.com") === -1 && cellStr.indexOf("docs.google.com") === -1) {
      continue;
    }

    var parsedExtra = parseDriveCellUrls(cellStr);
    skippedUrls += parsedExtra.skipped;
    if (parsedExtra.ids.length === 0) continue;

    var isScreenshotCol = headerMatchesAny(headers[c], source.SCREENSHOT_HEADER_KEYWORDS);
    for (var ei = 0; ei < parsedExtra.ids.length; ei++) {
      var eid = parsedExtra.ids[ei];
      if (isScreenshotCol) {
        if (!seenSs[eid]) {
          seenSs[eid] = true;
          ssIds.push(eid);
        }
      } else if (!seenGeo[eid]) {
        seenGeo[eid] = true;
        geoIds.push(eid);
      }
    }
  }

  return {
    senderName: senderName,
    inspectorName: inspectorName,
    inspectorEmail: inspectorEmail,
    timestampIso: rowTimestampIso,
    geoIds: geoIds,
    ssIds: ssIds,
    skippedUrls: skippedUrls,
  };
}

function sheetContainsDriveLinksOrHeaders(values, source) {
  if (!values || values.length === 0) return false;
  var headers = values[0] || [];
  var colMap = resolveColumnMap(headers, source);
  if (
    colMap.geotaggedCols.length > 0 ||
    colMap.screenshotCols.length > 0
  ) {
    return true;
  }
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    for (var c = 0; c < row.length; c++) {
      var cell = row[c];
      if (cell == null || cell === "") continue;
      var s = String(cell);
      if (
        s.indexOf("drive.google.com") !== -1 ||
        s.indexOf("docs.google.com") !== -1
      ) {
        return true;
      }
    }
  }
  return false;
}

function getFormSpreadsheet(source) {
  var sheetId = extractDriveId(source.SPREADSHEET_URL);
  var openError = null;
  if (source.SPREADSHEET_URL) {
    if (!sheetId) throw new Error("Invalid source spreadsheet URL.");
    try {
      return SpreadsheetApp.openById(sheetId);
    } catch (err) {
      openError = err;
    }
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active && (!sheetId || active.getId() === sheetId)) {
    return active;
  }
  throw openError || new Error("No Form Responses spreadsheet found.");
}

/**
 * Returns all response tabs, including archived tabs, with their values.
 */
function getAllFormSheets(source) {
  var ss = getFormSpreadsheet(source);
  if (source.FORM_SHEET_NAME) {
    var named = ss.getSheetByName(source.FORM_SHEET_NAME);
    if (!named) throw new Error("Configured Form Responses tab was not found.");
    var nRow = named.getLastRow();
    var nCol = named.getLastColumn();
    if (nRow < 1 || nCol < 1) return [];
    return [
      {
        sheet: named,
        name: named.getName(),
        values: named.getRange(1, 1, nRow, nCol).getValues(),
      },
    ];
  }

  var sheets = ss.getSheets();
  var matched = [];
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i];
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow < 1 || lastCol < 1) continue;
    var vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
    if (/^form responses\b/i.test(sh.getName()) || sheetContainsDriveLinksOrHeaders(vals, source)) {
      matched.push({
        sheet: sh,
        name: sh.getName(),
        values: vals,
      });
    }
  }
  return matched;
}

function folderContainsFile(folder, fileId) {
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next();
    if (f.getId() === fileId) return true;
    if (
      typeof f.getTargetId === "function" &&
      f.getMimeType() === "application/vnd.google-apps.shortcut"
    ) {
      try {
        if (f.getTargetId() === fileId) return true;
      } catch (err) {
        // Ignore shortcut target error
      }
    }
  }
  return false;
}

/**
 * Builds a fast lookup set of all file IDs already inside `Organized by Sender` subfolders
 * so `organizeExistingFiles()` can skip them immediately and resume after timeouts.
 */
function buildOrganizedFileIdSet(organizedRoot) {
  var organizedIds = {};
  if (!organizedRoot) return organizedIds;

  var senderFolders = organizedRoot.getFolders();
  while (senderFolders.hasNext()) {
    var senderFolder = senderFolders.next();
    if (senderFolder.isTrashed()) continue;

    var subFolders = senderFolder.getFolders();
    while (subFolders.hasNext()) {
      var sub = subFolders.next();
      if (sub.isTrashed()) continue;

      var files = sub.getFiles();
      while (files.hasNext()) {
        var file = files.next();
        if (file.isTrashed()) continue;
        organizedIds[file.getId()] = true;
        if (
          typeof file.getTargetId === "function" &&
          file.getMimeType() === "application/vnd.google-apps.shortcut"
        ) {
          try {
            var targetId = file.getTargetId();
            if (targetId) organizedIds[targetId] = true;
          } catch (err) {
            // Ignore shortcut target error
          }
        }
      }
    }
  }
  return organizedIds;
}

/**
 * Places a Drive file into `targetFolder` without breaking the original Google
 * Form sheet URL (moving preserves the exact FILE_ID; falls back to shortcut
 * if cross-owner permissions block moveTo).
 */
function placeFileInSenderFolder(fileId, targetFolder, alreadyOrganizedSet, source) {
  if (!fileId) return false;
  if (alreadyOrganizedSet && alreadyOrganizedSet[fileId]) {
    return false;
  }
  try {
    if (folderContainsFile(targetFolder, fileId)) {
      if (source.SHARE_EXISTING_UPLOADS) {
        setPublicViewAccess(DriveApp.getFileById(fileId), "file " + fileId);
      }
      if (alreadyOrganizedSet) alreadyOrganizedSet[fileId] = true;
      return false;
    }
    var file = DriveApp.getFileById(fileId);
    if (source.SHARE_WHEN_ORGANIZING) setPublicViewAccess(file, "file " + fileId);

    try {
      file.moveTo(targetFolder);
      if (alreadyOrganizedSet) alreadyOrganizedSet[fileId] = true;
      return true;
    } catch (moveErr) {
      if (typeof targetFolder.createShortcut === "function") {
        var shortcut = targetFolder.createShortcut(fileId);
        if (source.SHARE_WHEN_ORGANIZING) {
          setPublicViewAccess(shortcut, "shortcut for " + fileId);
        }
        if (alreadyOrganizedSet) alreadyOrganizedSet[fileId] = true;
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

function processFormRow(
  organizedRoot,
  headers,
  columnMap,
  rowValues,
  alreadyOrganizedSet,
  folderCache,
  source,
) {
  var rowData = parseFormRowData(headers, columnMap, rowValues, source);
  if (rowData.geoIds.length === 0 && rowData.ssIds.length === 0) {
    return 0;
  }

  // Check if all files in this row are already organized before touching Drive folders
  var hasPending = false;
  if (alreadyOrganizedSet) {
    for (var c1 = 0; c1 < rowData.geoIds.length; c1++) {
      if (!alreadyOrganizedSet[rowData.geoIds[c1]]) {
        hasPending = true;
        break;
      }
    }
    if (!hasPending) {
      for (var c2 = 0; c2 < rowData.ssIds.length; c2++) {
        if (!alreadyOrganizedSet[rowData.ssIds[c2]]) {
          hasPending = true;
          break;
        }
      }
    }
    if (!hasPending) return 0;
  }

  var folders = getOrCreateSenderFolders(
    organizedRoot,
    rowData.senderName,
    folderCache,
    source,
  );
  var count = 0;

  for (var i = 0; i < rowData.geoIds.length; i++) {
    if (
      placeFileInSenderFolder(
        rowData.geoIds[i],
        folders.geotaggedFolder,
        alreadyOrganizedSet,
        source,
      )
    ) {
      count += 1;
    }
  }
  for (var j = 0; j < rowData.ssIds.length; j++) {
    if (
      placeFileInSenderFolder(
        rowData.ssIds[j],
        folders.screenshotsFolder,
        alreadyOrganizedSet,
        source,
      )
    ) {
      count += 1;
    }
  }
  return count;
}

/**
 * Installable `On form submit` trigger handler.
 */
function organizeBySender(e) {
  if (!e || !e.range) {
    return organizeExistingFiles();
  }

  var sheet = e.range.getSheet();
  var sheetId = sheet.getParent().getId();
  var sourceKey = Object.keys(CONFIG.SOURCES).find(function (key) {
    return extractDriveId(CONFIG.SOURCES[key].SPREADSHEET_URL) === sheetId;
  });
  if (!sourceKey) return 0;
  if (sourceKey === "rssi") return organizeRssiSubmission(e.range, sheet);
  return organizeSubmittedRow(e.range, sheet, CONFIG.SOURCES[sourceKey]);
}

function organizeRssiBySender(e) {
  if (!e || !e.range) return organizeExistingRssiFiles();

  var sheet = e.range.getSheet();
  if (sheet.getParent().getId() !== getRssiSpreadsheetId()) return 0;
  return organizeRssiSubmission(e.range, sheet);
}

function organizeRssiSubmission(range, sheet) {
  // Apply link viewing to the submitted upload and sender folder, including on retries.
  var source = Object.assign({}, CONFIG.SOURCES.rssi, {
    SHARE_WHEN_ORGANIZING: true,
    SHARE_EXISTING_UPLOADS: true,
  });
  return organizeSubmittedRow(range, sheet, source);
}

function organizeSubmittedRow(range, sheet, source) {
  if (source.FORM_SHEET_NAME && source.FORM_SHEET_NAME !== sheet.getName()) return 0;

  var columnCount = sheet.getLastColumn();
  var headers = sheet.getRange(1, 1, 1, columnCount).getValues()[0];
  var columnMap = resolveColumnMap(headers, source);
  var rowValues = sheet.getRange(range.getRow(), 1, 1, columnCount).getValues()[0];

  var rootFolder = getRootFolder(source.ORGANIZER_FOLDER_URL || source.RESPONSE_FOLDER_URL);
  var organizedRoot = getOrCreateSubfolder(
    rootFolder,
    CONFIG.ORGANIZED_PARENT_NAME,
  );
  return processFormRow(
    organizedRoot,
    headers,
    columnMap,
    rowValues,
    null,
    {},
    source,
  );
}

function getRssiSpreadsheetId() {
  var rssiSheetId = extractDriveId(CONFIG.SOURCES.rssi.SPREADSHEET_URL);
  if (!rssiSheetId) throw new Error("Invalid RSSI response spreadsheet URL in CONFIG.");
  return rssiSheetId;
}

function getRssiFormSubmitTriggers(rssiSheetId) {
  return ScriptApp.getProjectTriggers().filter(function (trigger) {
    return trigger.getEventType() === ScriptApp.EventType.ON_FORM_SUBMIT &&
      trigger.getTriggerSource() === ScriptApp.TriggerSource.SPREADSHEETS &&
      trigger.getTriggerSourceId() === rssiSheetId;
  });
}

function installRssiFormSubmitTrigger() {
  var rssiSheetId = getRssiSpreadsheetId();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var existing = getRssiFormSubmitTriggers(rssiSheetId).find(function (trigger) {
      var handler = trigger.getHandlerFunction();
      return handler === "organizeRssiBySender" || handler === "organizeBySender";
    });
    if (existing) {
      Logger.log("RSSI form-submit trigger already installed (" + existing.getHandlerFunction() + ").");
      return existing;
    }
    var installed = ScriptApp.newTrigger("organizeRssiBySender")
      .forSpreadsheet(rssiSheetId)
      .onFormSubmit()
      .create();
    Logger.log("Installed organizeRssiBySender for RSSI INSPECTION FORM (Responses).");
    return installed;
  } finally {
    lock.releaseLock();
  }
}

function removeRssiFormSubmitTrigger() {
  var rssiSheetId = getRssiSpreadsheetId();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var triggers = getRssiFormSubmitTriggers(rssiSheetId).filter(function (trigger) {
      return trigger.getHandlerFunction() === "organizeRssiBySender";
    });
    triggers.forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });
    Logger.log("Removed " + triggers.length + " organizeRssiBySender trigger(s) for RSSI.");
    return triggers.length;
  } finally {
    lock.releaseLock();
  }
}

function organizeExistingFiles() {
  return organizeSourceFiles(CONFIG.SOURCES.harvest);
}

function organizeExistingRssiFiles() {
  return organizeSourceFiles(CONFIG.SOURCES.rssi);
}

/**
 * Resumable manual backfill function: scans every row in the Form Responses sheet,
 * skips files already inside `Organized by Sender`, and pauses cleanly before the
 * 6-minute execution limit so re-running finishes the remaining files.
 */
function organizeSourceFiles(source) {
  var startTime = Date.now();
  var sheetTabs = getAllFormSheets(source);
  if (sheetTabs.length === 0) {
    Logger.log("No form submission rows found across any spreadsheet tab.");
    return 0;
  }

  var rootFolder = getRootFolder(source.ORGANIZER_FOLDER_URL || source.RESPONSE_FOLDER_URL);
  var organizedRoot = getOrCreateSubfolder(
    rootFolder,
    CONFIG.ORGANIZED_PARENT_NAME,
  );
  if (source.SHARE_WHEN_ORGANIZING) {
    setPublicViewAccess(rootFolder, "root folder");
    setPublicViewAccess(organizedRoot, CONFIG.ORGANIZED_PARENT_NAME);
  }

  var alreadyOrganizedSet = buildOrganizedFileIdSet(organizedRoot);
  var folderCache = {};
  var processedCount = 0;
  var totalRowsScanned = 0;

  for (var t = 0; t < sheetTabs.length; t++) {
    var values = sheetTabs[t].values;
    var headers = values[0];
    var columnMap = resolveColumnMap(headers, source);

    for (var r = 1; r < values.length; r++) {
      if (Date.now() - startTime > CONFIG.MAX_BACKFILL_RUNTIME_MS) {
        Logger.log(
          "Paused safely on tab \"" +
            sheetTabs[t].name +
            "\" row " +
            (r + 1) +
            " after organizing " +
            processedCount +
            " new file(s). Re-run the backfill for " + source.LABEL + " to continue.",
        );
        return processedCount;
      }
      totalRowsScanned += 1;
      processedCount += processFormRow(
        organizedRoot,
        headers,
        columnMap,
        values[r],
        alreadyOrganizedSet,
        folderCache,
        source,
      );
    }
  }

  Logger.log(
    "Finished organizing " +
      processedCount +
      " new photo file(s) across " +
      sheetTabs.length +
      " tab(s) and " +
      totalRowsScanned +
      " row(s).",
  );
  return processedCount;
}

/**
 * Standalone helper: walks the root, source response folders, and organized
 * sender folders and sets `ANYONE_WITH_LINK` (`VIEW`) sharing on every file.
 */
function makeOrganizedPhotosPublic() {
  return makeSourcePhotosPublic(CONFIG.SOURCES.harvest);
}

function makeRssiPhotosPublic() {
  return makeSourcePhotosPublic(CONFIG.SOURCES.rssi);
}

function makeSourcePhotosPublic(source) {
  var startTime = Date.now();
  var rootFolder = getRootFolder(source.ORGANIZER_FOLDER_URL || source.RESPONSE_FOLDER_URL);

  var updatedFiles = 0;
  var updatedFolders = 0;

  function shareFolderTree(folder, depthLabel) {
    if (!folder || Date.now() - startTime > CONFIG.MAX_BACKFILL_RUNTIME_MS) return;
    if (setPublicViewAccess(folder, depthLabel || folder.getName())) {
      updatedFolders += 1;
    }

    var files = folder.getFiles();
    while (files.hasNext()) {
      if (Date.now() - startTime > CONFIG.MAX_BACKFILL_RUNTIME_MS) return;
      var file = files.next();
      if (file.isTrashed()) continue;
      if (setPublicViewAccess(file, file.getName())) {
        updatedFiles += 1;
      }
    }

    var subfolders = folder.getFolders();
    while (subfolders.hasNext()) {
      if (Date.now() - startTime > CONFIG.MAX_BACKFILL_RUNTIME_MS) return;
      var sub = subfolders.next();
      if (!sub.isTrashed()) {
        shareFolderTree(sub, sub.getName());
      }
    }
  }

  shareFolderTree(rootFolder, "ROOT");

  Logger.log(
    "Updated sharing on " +
      updatedFolders +
      " folder(s) and " +
      updatedFiles +
      " file(s).",
  );
  return { folders: updatedFolders, files: updatedFiles };
}

/**
 * Builds a photo object directly from a file ID + optional Drive/Sheet metadata
 * without requiring `DriveApp.getFileById()` to succeed.
 */
function buildPhotoObject(fileId, opts) {
  var shortId = String(fileId).slice(-6);
  var defaultName =
    opts.category === "screenshot"
      ? "Google Earth Screenshot (" + shortId + ").jpg"
      : "Geotagged Photo (" + shortId + ").jpg";
  var fileName = (opts && opts.name) || defaultName;
  var uploadedAt = (opts && opts.uploadedAt) || null;
  var inspectorName =
    (opts && opts.inspectorName) ||
    extractInspectorFromFilename(fileName) ||
    null;
  var inspectorEmail = (opts && opts.inspectorEmail) || null;

  return {
    id: fileId,
    name: fileName,
    thumbnailUrl:
      "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w800",
    fullUrl: "https://drive.google.com/thumbnail?id=" + fileId + "&sz=w2000",
    lh3ThumbnailUrl: "https://lh3.googleusercontent.com/d/" + fileId + "=w800",
    lh3FullUrl: "https://lh3.googleusercontent.com/d/" + fileId + "=w2000",
    driveUrl: "https://drive.google.com/file/d/" + fileId + "/view",
    uploadedAt: uploadedAt,
    inspectorName: inspectorName,
    inspectorEmail: inspectorEmail,
  };
}

/**
 * Fast batch scan of Drive folder iterators (`folder.getFiles()`) to index
 * filenames and creation dates without per-file `DriveApp.getFileById()` calls.
 * Also collects any folder files not listed in the Sheet so nothing is hidden.
 */
function scanDriveFoldersFast(source) {
  var fileIndex = {}; // fileId -> { name, uploadedAt }
  var folderSenders = {}; // normSender -> { senderName, geoIds: [], ssIds: [] }
  var unlinkedGeoIds = [];
  var unlinkedSsIds = [];
  var seenUnlinkedGeo = {};
  var seenUnlinkedSs = {};
  var startTime = Date.now();
  var MAX_SCAN_MS = 45000;

  function recordIndexedFile(file) {
    var fid = file.getId();
    if (
      typeof file.getTargetId === "function" &&
      file.getMimeType() === "application/vnd.google-apps.shortcut"
    ) {
      try {
        var tid = file.getTargetId();
        if (tid) fid = tid;
      } catch (err) {
        // Keep shortcut ID if target lookup fails
      }
    }
    if (!fileIndex[fid]) {
      var created = file.getDateCreated();
      fileIndex[fid] = {
        name: file.getName(),
        uploadedAt: created ? created.toISOString() : null,
      };
    }
    return fid;
  }

  function indexSourceFolder(folder, isScreenshot) {
    if (!folder || Date.now() - startTime > MAX_SCAN_MS) return;
    var files = folder.getFiles();
    while (files.hasNext()) {
      if (Date.now() - startTime > MAX_SCAN_MS) return;
      var file = files.next();
      if (file.isTrashed()) continue;
      var mime = String(file.getMimeType() || "").toLowerCase();
      if (
        mime.indexOf("image/") !== 0 &&
        !/\.(jpe?g|png|webp|heic|gif|bmp|tiff?)$/i.test(file.getName())
      ) continue;
      var fid = recordIndexedFile(file);
      if (isScreenshot) {
        if (!seenUnlinkedSs[fid]) {
          seenUnlinkedSs[fid] = true;
          unlinkedSsIds.push(fid);
        }
      } else if (!seenUnlinkedGeo[fid]) {
        seenUnlinkedGeo[fid] = true;
        unlinkedGeoIds.push(fid);
      }
    }
  }

  try {
    var rootFolder = getRootFolder(source.RESPONSE_FOLDER_URL);
    var organizerFolderId = extractDriveId(source.ORGANIZER_FOLDER_URL);
    // 1. Index any image/PDF files sitting directly in the root folder
    var rootFiles = rootFolder.getFiles();
    while (rootFiles.hasNext()) {
      if (Date.now() - startTime > MAX_SCAN_MS) break;
      var rf = rootFiles.next();
      if (rf.isTrashed()) continue;
      var mime = String(rf.getMimeType() || "").toLowerCase();
      if (
        mime.indexOf("image/") === 0 ||
        mime.indexOf("pdf") !== -1 ||
        /\.(jpe?g|png|webp|heic|gif|bmp|pdf)$/i.test(rf.getName())
      ) {
        var rfId = recordIndexedFile(rf);
        if (!seenUnlinkedGeo[rfId]) {
          seenUnlinkedGeo[rfId] = true;
          unlinkedGeoIds.push(rfId);
        }
      }
    }

    // 2. Index raw Google Form response subfolders (plus any additional upload subfolders)
    var organizedRoots = [];
    var subFolders = rootFolder.getFolders();
    while (subFolders.hasNext()) {
      if (Date.now() - startTime > MAX_SCAN_MS) break;
      var sub = subFolders.next();
      if (sub.isTrashed()) continue;
      var subName = sub.getName();
      if (subName === CONFIG.ORGANIZED_PARENT_NAME) {
        organizedRoots.push(sub);
        continue;
      }
      if (organizerFolderId && sub.getId() === organizerFolderId) {
        var nestedRoots = sub.getFoldersByName(CONFIG.ORGANIZED_PARENT_NAME);
        while (nestedRoots.hasNext()) organizedRoots.push(nestedRoots.next());
      }
      if (Object.prototype.hasOwnProperty.call(source.SOURCE_FOLDERS, subName)) {
        indexSourceFolder(sub, source.SOURCE_FOLDERS[subName] === "screenshot");
      } else if (source.INCLUDE_OTHER_UPLOADS) {
        indexSourceFolder(sub, headerMatchesAny(subName, source.SCREENSHOT_HEADER_KEYWORDS));
      }
    }

    // 3. Scan Organized by Sender subfolders, including the existing nested location.
    for (var o = 0; o < organizedRoots.length; o++) {
      if (Date.now() - startTime > MAX_SCAN_MS) break;
      if (organizedRoots[o].isTrashed()) continue;
      var senderFolders = organizedRoots[o].getFolders();
      while (senderFolders.hasNext()) {
        if (Date.now() - startTime > MAX_SCAN_MS) break;
        var senderFolder = senderFolders.next();
        if (senderFolder.isTrashed()) continue;

        var sName = sanitizeFolderName(senderFolder.getName());
        var sNorm = normalizeName(sName);
        if (!folderSenders[sNorm]) {
          folderSenders[sNorm] = {
            senderName: sName,
            geoIds: [],
            ssIds: [],
          };
        }

        var geoIter = senderFolder.getFoldersByName(
          CONFIG.SENDER_GEOTAGGED_SUBFOLDER,
        );
        if (geoIter.hasNext()) {
          var gFolder = geoIter.next();
          var gFiles = gFolder.getFiles();
          while (gFiles.hasNext()) {
            if (Date.now() - startTime > MAX_SCAN_MS) break;
            var gf = gFiles.next();
            if (gf.isTrashed()) continue;
            var gId = recordIndexedFile(gf);
            folderSenders[sNorm].geoIds.push(gId);
          }
        }

        var ssIter = senderFolder.getFoldersByName(
          CONFIG.SENDER_SCREENSHOTS_SUBFOLDER,
        );
        if (ssIter.hasNext()) {
          var sFolder = ssIter.next();
          var sFiles = sFolder.getFiles();
          while (sFiles.hasNext()) {
            if (Date.now() - startTime > MAX_SCAN_MS) break;
            var sf = sFiles.next();
            if (sf.isTrashed()) continue;
            var sId = recordIndexedFile(sf);
            folderSenders[sNorm].ssIds.push(sId);
          }
        }
      }
    }
  } catch (err) {
    Logger.log("Warning during fast folder index: " + err);
  }

  return {
    fileIndex: fileIndex,
    folderSenders: folderSenders,
    unlinkedGeoIds: unlinkedGeoIds,
    unlinkedSsIds: unlinkedSsIds,
  };
}

function collectDeduplicatedInspectors(geotaggedPhotos, googleEarthScreenshots) {
  var list = [];
  var byKey = {};
  var combined = (geotaggedPhotos || []).concat(googleEarthScreenshots || []);

  for (var i = 0; i < combined.length; i++) {
    var item = combined[i];
    var name =
      item && item.inspectorName ? String(item.inspectorName).trim() : null;
    var email =
      item && item.inspectorEmail ? String(item.inspectorEmail).trim() : null;
    if (!name && !email) continue;

    var key = name ? normalizeName(name) : String(email).toLowerCase();
    if (!byKey[key]) {
      var entry = { name: name, email: email };
      byKey[key] = entry;
      list.push(entry);
    } else {
      if (name && !byKey[key].name) byKey[key].name = name;
      if (email && !byKey[key].email) byKey[key].email = email;
    }
  }
  return list;
}

function getDrivePhotoImage(fileId) {
  var unavailable = { error: "Could not read a link-shared image from Drive." };
  if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId || "")) return unavailable;
  try {
    var file = DriveApp.getFileById(fileId);
    var access = file.getSharingAccess();
    // The web app runs as its owner. Check link access before reading any bytes.
    if (
      file.isTrashed() ||
      (access !== DriveApp.Access.ANYONE && access !== DriveApp.Access.ANYONE_WITH_LINK) ||
      (file.getSecurityUpdateEnabled() && file.getResourceKey())
    ) {
      return unavailable;
    }
    var mimeType = file.getMimeType();
    if (!/^image\//i.test(mimeType)) {
      return { error: "This Drive file is not an image." };
    }
    return {
      id: fileId,
      name: file.getName(),
      mimeType: mimeType,
      base64: Utilities.base64Encode(file.getBlob().getBytes()),
    };
  } catch (err) {
    return unavailable;
  }
}

/**
 * Web App GET endpoint returning CORS-friendly JSON grouped by sender.
 * Reads directly from the Google Sheet as the primary source of truth,
 * enriched with Drive folder metadata when available.
 */
function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === "image") {
    return ContentService.createTextOutput(JSON.stringify(getDrivePhotoImage(params.id)))
      .setMimeType(ContentService.MimeType.JSON);
  }
  var sourceKey = params.source || CONFIG.DEFAULT_SOURCE;
  if (!Object.prototype.hasOwnProperty.call(CONFIG.SOURCES, sourceKey)) {
    return ContentService.createTextOutput(JSON.stringify({
      error: "Unknown photo source. Use 'harvest' or 'rssi'.",
    })).setMimeType(ContentService.MimeType.JSON);
  }
  var source = CONFIG.SOURCES[sourceKey];
  var stats = {
    tabsScanned: 0,
    totalSheetRows: 0,
    rowsWithPhotos: 0,
    sheetPhotosFound: 0,
    organizedOnlyPhotosFound: 0,
    sourceFolderOnlyPhotosFound: 0,
    totalPhotosReturned: 0,
    skippedUrls: 0,
    sheetError: null,
  };
  try {
    var driveScan = scanDriveFoldersFast(source);
    var fileIndex = driveScan.fileIndex;
    var folderSenders = driveScan.folderSenders;
    var unlinkedGeoIds = driveScan.unlinkedGeoIds || [];
    var unlinkedSsIds = driveScan.unlinkedSsIds || [];

    var sendersByNorm = {};
    var seenFileIdsGlobal = {};
    var FALLBACK_OLDER_BUCKET_NAME = "Older / Unassigned Drive Photos";

    function getOrCreateSenderBucket(senderName) {
      var clean = senderName === FALLBACK_OLDER_BUCKET_NAME
        ? senderName
        : sanitizeFolderName(senderName);
      var norm = normalizeName(clean);
      if (!sendersByNorm[norm]) {
        sendersByNorm[norm] = {
          senderName: clean,
          normalizedName: norm,
          geotaggedPhotos: [],
          googleEarthScreenshots: [],
          seenGeo: {},
          seenSs: {},
        };
      }
      return sendersByNorm[norm];
    }

    // 1. Primary source of truth: read every row across ALL Form Response tabs in the Google Sheet
    try {
      var sheetTabs = getAllFormSheets(source);
      stats.tabsScanned = sheetTabs.length;
      if (sheetTabs.length === 0) throw new Error("No Form Responses tabs found.");

      for (var t = 0; t < sheetTabs.length; t++) {
        var values = sheetTabs[t].values;
        var headers = values[0];
        var columnMap = resolveColumnMap(headers, source);
        stats.totalSheetRows += values.length - 1;

        for (var r = 1; r < values.length; r++) {
          var rowData = parseFormRowData(headers, columnMap, values[r], source);
          stats.skippedUrls += rowData.skippedUrls;

          if (rowData.geoIds.length === 0 && rowData.ssIds.length === 0) {
            continue;
          }
          stats.rowsWithPhotos += 1;

          var bucket = getOrCreateSenderBucket(rowData.senderName);

          for (var g = 0; g < rowData.geoIds.length; g++) {
            var gid = rowData.geoIds[g];
            if (bucket.seenGeo[gid]) continue;
            bucket.seenGeo[gid] = true;
            seenFileIdsGlobal[gid] = true;
            stats.sheetPhotosFound += 1;

            var gMeta = fileIndex[gid] || null;
            bucket.geotaggedPhotos.push(
              buildPhotoObject(gid, {
                category: "geotagged",
                name: gMeta ? gMeta.name : null,
                uploadedAt:
                  rowData.timestampIso || (gMeta && gMeta.uploadedAt),
                inspectorName: rowData.inspectorName,
                inspectorEmail: rowData.inspectorEmail,
              }),
            );
          }

          for (var s = 0; s < rowData.ssIds.length; s++) {
            var sid = rowData.ssIds[s];
            if (bucket.seenSs[sid]) continue;
            bucket.seenSs[sid] = true;
            seenFileIdsGlobal[sid] = true;
            stats.sheetPhotosFound += 1;

            var sMeta = fileIndex[sid] || null;
            bucket.googleEarthScreenshots.push(
              buildPhotoObject(sid, {
                category: "screenshot",
                name: sMeta ? sMeta.name : null,
                uploadedAt:
                  rowData.timestampIso || (sMeta && sMeta.uploadedAt),
                inspectorName: rowData.inspectorName,
                inspectorEmail: rowData.inspectorEmail,
              }),
            );
          }
        }
      }
    } catch (sheetErr) {
      stats.sheetError = String(sheetErr);
    }

    // 2. Merge any extra files found inside `Organized by Sender` that were not in the Sheet
    for (var sNorm in folderSenders) {
      var fSender = folderSenders[sNorm];
      var fBucket = getOrCreateSenderBucket(fSender.senderName);

      for (var fg = 0; fg < fSender.geoIds.length; fg++) {
        var fgId = fSender.geoIds[fg];
        if (fBucket.seenGeo[fgId] || seenFileIdsGlobal[fgId]) continue;
        fBucket.seenGeo[fgId] = true;
        seenFileIdsGlobal[fgId] = true;
        stats.organizedOnlyPhotosFound += 1;
        var fgMeta = fileIndex[fgId] || null;
        fBucket.geotaggedPhotos.push(
          buildPhotoObject(fgId, {
            category: "geotagged",
            name: fgMeta ? fgMeta.name : null,
            uploadedAt: fgMeta ? fgMeta.uploadedAt : null,
          }),
        );
      }

      for (var fs = 0; fs < fSender.ssIds.length; fs++) {
        var fsId = fSender.ssIds[fs];
        if (fBucket.seenSs[fsId] || seenFileIdsGlobal[fsId]) continue;
        fBucket.seenSs[fsId] = true;
        seenFileIdsGlobal[fsId] = true;
        stats.organizedOnlyPhotosFound += 1;
        var fsMeta = fileIndex[fsId] || null;
        fBucket.googleEarthScreenshots.push(
          buildPhotoObject(fsId, {
            category: "screenshot",
            name: fsMeta ? fsMeta.name : null,
            uploadedAt: fsMeta ? fsMeta.uploadedAt : null,
          }),
        );
      }
    }

    // 3. Include any older/unlinked files still sitting in source folders or root folder
    for (var ug = 0; ug < unlinkedGeoIds.length; ug++) {
      var ugId = unlinkedGeoIds[ug];
      if (seenFileIdsGlobal[ugId]) continue;
      seenFileIdsGlobal[ugId] = true;
      stats.sourceFolderOnlyPhotosFound += 1;

      var ugMeta = fileIndex[ugId] || null;
      var ugBucket = getOrCreateSenderBucket(FALLBACK_OLDER_BUCKET_NAME);
      ugBucket.seenGeo[ugId] = true;
      ugBucket.geotaggedPhotos.push(
        buildPhotoObject(ugId, {
          category: "geotagged",
          name: ugMeta ? ugMeta.name : null,
          uploadedAt: ugMeta ? ugMeta.uploadedAt : null,
        }),
      );
    }

    for (var us = 0; us < unlinkedSsIds.length; us++) {
      var usId = unlinkedSsIds[us];
      if (seenFileIdsGlobal[usId]) continue;
      seenFileIdsGlobal[usId] = true;
      stats.sourceFolderOnlyPhotosFound += 1;

      var usMeta = fileIndex[usId] || null;
      var usBucket = getOrCreateSenderBucket(FALLBACK_OLDER_BUCKET_NAME);
      usBucket.seenSs[usId] = true;
      usBucket.googleEarthScreenshots.push(
        buildPhotoObject(usId, {
          category: "screenshot",
          name: usMeta ? usMeta.name : null,
          uploadedAt: usMeta ? usMeta.uploadedAt : null,
        }),
      );
    }

    // 3. Finalize sender objects & compute totalPhotosReturned
    var senders = [];
    for (var normKey in sendersByNorm) {
      var b = sendersByNorm[normKey];
      b.geotaggedPhotos.sort(function (a, b2) {
        return (b2.uploadedAt || "").localeCompare(a.uploadedAt || "");
      });
      b.googleEarthScreenshots.sort(function (a, b2) {
        return (b2.uploadedAt || "").localeCompare(a.uploadedAt || "");
      });

      var totalPhotos =
        b.geotaggedPhotos.length + b.googleEarthScreenshots.length;
      if (totalPhotos === 0) continue;

      stats.totalPhotosReturned += totalPhotos;
      senders.push({
        senderName: b.senderName,
        normalizedName: b.normalizedName,
        totalPhotos: totalPhotos,
        inspectors: collectDeduplicatedInspectors(
          b.geotaggedPhotos,
          b.googleEarthScreenshots,
        ),
        geotaggedPhotos: b.geotaggedPhotos,
        googleEarthScreenshots: b.googleEarthScreenshots,
      });
    }

    senders.sort(function (a, b) {
      return a.senderName.localeCompare(b.senderName);
    });

    var payload = {
      source: sourceKey,
      sourceLabel: source.LABEL,
      updatedAt: new Date().toISOString(),
      stats: stats,
      senders: senders,
    };

    return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
      ContentService.MimeType.JSON,
    );
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({
        source: sourceKey,
        sourceLabel: source.LABEL,
        error:
          err && err.message ? err.message : "Failed to read Drive photos.",
        updatedAt: new Date().toISOString(),
        stats: stats,
        senders: [],
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
