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
      categories: [
        {
          key: "geotagged", label: "Geotagged Photos",
          sourceFolder: "GEOTAGGED PHOTOS (File responses)",
          organizedSubfolder: "Geotagged Photos",
          headerKeywords: ["geotagged photos", "geotagged", "field photo", "geotag", "actual photo", "cane photo", "site photo"],
        },
        {
          key: "screenshots", label: "Google Earth Screenshots",
          sourceFolder: "Screenshot of the area plotted in Google Earth (File responses)",
          organizedSubfolder: "Google Earth Screenshots",
          headerKeywords: ["screenshot of the area plotted in google earth", "screenshot", "google earth", "plotted", "map image", "sketch"],
        },
      ],
      SENDER_HEADER_KEYWORDS: [
        "planter's name", "planter", "farm owner", "landowner", "owner",
        "account name", "sender", "your name", "full name", "name",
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
      categories: [
        {
          key: "geotagged", label: "Geotagged Photos",
          sourceFolder: "Geotagged Photos (File responses)",
          organizedSubfolder: "Geotagged Photos",
          headerKeywords: ["geotagged photos", "geotagged", "geotag"],
        },
        {
          key: "fieldCondition", label: "Field Condition Photos",
          sourceFolder: "Field Condition Photos (File responses)",
          organizedSubfolder: "Field Condition Photos",
          headerKeywords: ["field condition photos", "field condition", "condition photo", "condition"],
        },
        {
          key: "fieldEntrance", label: "Field Entrance / Landmark",
          sourceFolder: "Field Entrance or Landmark (File responses)",
          organizedSubfolder: "Field Entrance or Landmark",
          headerKeywords: ["field entrance or landmark", "field entrance", "entrance", "landmark"],
        },
        {
          key: "screenshots", label: "Google Earth Screenshots",
          sourceFolder: "Screenshot of the area plotted in Google Earth (File responses)",
          organizedSubfolder: "Google Earth Screenshots",
          headerKeywords: ["screenshot of the area plotted in google earth", "screenshot", "google earth", "plotted"],
        },
      ],
      SENDER_HEADER_KEYWORDS: ["Planter's Name"],
      TIMESTAMP_HEADER_KEYWORDS: ["Timestamp", "Date of Inspection"],
      EMAIL_HEADER_KEYWORDS: ["Email Address"],
      INSPECTOR_HEADER_KEYWORDS: ["Field Evaluator"],
    },
  },

  // Parent folder created inside the root folder for sender subfolders
  ORGANIZED_PARENT_NAME: "Organized by Sender",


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

  var result = categoryRecord(source, function (category) {
    return getOrCreateSubfolder(senderFolder, category.organizedSubfolder);
  });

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

function categoryRecord(source, valueForCategory) {
  var record = Object.create(null);
  source.categories.forEach(function (category) {
    record[category.key] = valueForCategory(category);
  });
  return record;
}

function matchPhotoCategory(headerText, source) {
  var header = String(headerText || "").trim().toLowerCase();
  var match = null;
  var longestKeyword = 0;
  for (var c = 0; c < source.categories.length; c++) {
    var category = source.categories[c];
    for (var k = 0; k < category.headerKeywords.length; k++) {
      var keyword = category.headerKeywords[k];
      if (header === keyword) return category;
      // The form also asks about leaf conditions in a non-upload column.
      if (keyword !== "condition" && keyword.length > longestKeyword && header.indexOf(keyword) !== -1) {
        longestKeyword = keyword.length;
        match = category;
      }
    }
  }
  return match;
}

function resolveColumnMap(headers, source) {
  var photoColsSet = {};
  var uploads = [];
  headers.forEach(function (header, index) {
    var category = matchPhotoCategory(header, source);
    if (!category) return;
    photoColsSet[index] = true;
    uploads.push({ index: index, category: category });
  });
  uploads.sort(function (a, b) {
    return source.categories.indexOf(a.category) - source.categories.indexOf(b.category);
  });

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
    uploads: uploads,
    photoColsSet: photoColsSet,
    timestamp: findColumnIndex(headers, source.TIMESTAMP_HEADER_KEYWORDS, photoColsSet),
    inspectionDate: findColumnIndex(headers, ["date of inspection"], photoColsSet),
    email: emailCol,
    inspector: inspectorCol,
  };
}

/** Extracts submission metadata and classifies each Drive upload by its column. */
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

  var uploads = [];
  var seenFileIds = new Set();
  var skippedUrls = 0;

  function readUploadColumn(index, category) {
    var parsed = parseDriveCellUrls(rowValues[index]);
    skippedUrls += parsed.skipped;
    parsed.ids.forEach(function (id) {
      if (seenFileIds.has(id)) return;
      seenFileIds.add(id);
      uploads.push({ id: id, category: category });
    });
  }

  columnMap.uploads.forEach(function (upload) {
    readUploadColumn(upload.index, upload.category);
  });

  // Preserve Harvest uploads found in additional or renamed columns.
  for (var c = 0; source.INCLUDE_OTHER_UPLOADS && c < rowValues.length; c++) {
    if (columnMap.photoColsSet[c]) continue;
    var cell = String(rowValues[c] || "");
    if (cell.indexOf("drive.google.com") === -1 && cell.indexOf("docs.google.com") === -1) continue;
    readUploadColumn(c, source.categories[0]);
  }

  return {
    senderName: senderName,
    inspectorName: inspectorName,
    inspectorEmail: inspectorEmail,
    timestampIso: rowTimestampIso,
    uploads: uploads,
    skippedUrls: skippedUrls,
  };
}

function sheetContainsDriveLinksOrHeaders(values, source) {
  if (!values || values.length === 0) return false;
  var headers = values[0] || [];
  var colMap = resolveColumnMap(headers, source);
  if (colMap.uploads.length > 0) return true;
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
    var file = files.next();
    if (!file.isTrashed() && getPhotoFileId(file) === fileId) return true;
  }
  return false;
}

/**
 * Builds a fast lookup set of all file IDs already inside `Organized by Sender` subfolders
 * so `organizeExistingFiles()` can skip them immediately and resume after timeouts.
 */
function indexOrganizedFiles(organizedRoot, source) {
  var bySender = Object.create(null);
  var senderFolders = organizedRoot.getFolders();
  while (senderFolders.hasNext()) {
    var senderFolder = senderFolders.next();
    if (senderFolder.isTrashed()) continue;
    var sender = normalizeName(senderFolder.getName());
    var byCategory = bySender[sender] || categoryRecord(source, function () { return new Set(); });
    bySender[sender] = byCategory;
    source.categories.forEach(function (category) {
      var subfolders = senderFolder.getFoldersByName(category.organizedSubfolder);
      while (subfolders.hasNext()) {
        var sub = subfolders.next();
        if (sub.isTrashed()) continue;
        var files = sub.getFiles();
        while (files.hasNext()) {
          var file = files.next();
          if (!file.isTrashed()) byCategory[category.key].add(getPhotoFileId(file));
        }
      }
    });
  }
  return bySender;
}

/**
 * Places a Drive file into `targetFolder` without breaking the original Google
 * Form sheet URL (moving preserves the exact FILE_ID; falls back to shortcut
 * if cross-owner permissions block moveTo).
 */
function placeFileInSenderFolder(fileId, targetFolder, source) {
  try {
    if (folderContainsFile(targetFolder, fileId)) {
      if (source.SHARE_EXISTING_UPLOADS) {
        setPublicViewAccess(DriveApp.getFileById(fileId), "file " + fileId);
      }
      return false;
    }
    var file = DriveApp.getFileById(fileId);
    if (source.SHARE_WHEN_ORGANIZING) setPublicViewAccess(file, "file " + fileId);

    try {
      file.moveTo(targetFolder);
      return true;
    } catch (moveErr) {
      if (typeof targetFolder.createShortcut === "function") {
        var shortcut = targetFolder.createShortcut(fileId);
        if (source.SHARE_WHEN_ORGANIZING) {
          setPublicViewAccess(shortcut, "shortcut for " + fileId);
        }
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
  backfillState,
  folderCache,
  source,
) {
  var rowData = parseFormRowData(headers, columnMap, rowValues, source);
  var uploads = rowData.uploads;
  if (backfillState) {
    var sender = normalizeName(rowData.senderName);
    var placed = backfillState.placed[sender];
    var seen = backfillState.seen[sender] || new Set();
    backfillState.seen[sender] = seen;
    uploads = uploads.filter(function (upload) {
      if (seen.has(upload.id)) return false;
      seen.add(upload.id);
      // A file in an old category still needs to be organized into the correct folder.
      return !placed || !placed[upload.category.key].has(upload.id);
    });
  }
  if (uploads.length === 0) return 0;

  var folders = getOrCreateSenderFolders(organizedRoot, rowData.senderName, folderCache, source);
  var count = 0;
  uploads.forEach(function (upload) {
    if (placeFileInSenderFolder(upload.id, folders[upload.category.key], source)) count++;
  });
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
    Object.create(null),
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

  var backfillState = {
    placed: indexOrganizedFiles(organizedRoot, source),
    seen: Object.create(null),
  };
  var folderCache = Object.create(null);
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
        backfillState,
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
  var defaultName = opts.category.label + " (" + shortId + ").jpg";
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

function getPhotoFileId(file) {
  if (
    typeof file.getTargetId === "function" &&
    file.getMimeType() === "application/vnd.google-apps.shortcut"
  ) {
    try {
      var targetId = file.getTargetId();
      if (targetId) return targetId;
    } catch (err) {
      // Keep the shortcut ID when its target is inaccessible.
    }
  }
  return file.getId();
}

/** Index the four upload folders and organized sender folders without per-ID lookups. */
function scanDriveFoldersFast(source) {
  var fileIndex = Object.create(null);
  var folderSenders = Object.create(null);
  var sourceCategoryById = Object.create(null);
  var startTime = Date.now();
  var MAX_SCAN_MS = 45000;

  function recordIndexedFile(file) {
    var fid = getPhotoFileId(file);
    if (!fileIndex[fid]) {
      var created = file.getDateCreated();
      fileIndex[fid] = {
        name: file.getName(),
        uploadedAt: created ? created.toISOString() : null,
      };
    }
    return fid;
  }

  function indexSourceFolder(folder, category) {
    var files = folder.getFiles();
    while (files.hasNext() && Date.now() - startTime <= MAX_SCAN_MS) {
      var file = files.next();
      if (file.isTrashed()) continue;
      var mime = String(file.getMimeType() || "").toLowerCase();
      if (
        mime.indexOf("image/") !== 0 &&
        !/\.(jpe?g|png|webp|heic|gif|bmp|tiff?)$/i.test(file.getName())
      ) continue;
      sourceCategoryById[recordIndexedFile(file)] = category;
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
        sourceCategoryById[recordIndexedFile(rf)] = source.categories[0];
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
      var category = source.categories.find(function (item) {
        return item.sourceFolder === subName;
      });
      if (!category && source.INCLUDE_OTHER_UPLOADS) {
        category = matchPhotoCategory(subName, source) || source.categories[0];
      }
      if (category) indexSourceFolder(sub, category);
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
        if (!folderSenders[sNorm]) folderSenders[sNorm] = { senderName: sName, uploads: [] };
        var uploads = folderSenders[sNorm].uploads;

        for (var c = 0; c < source.categories.length; c++) {
          var organizedCategory = source.categories[c];
          var categoryFolders = senderFolder.getFoldersByName(organizedCategory.organizedSubfolder);
          while (categoryFolders.hasNext() && Date.now() - startTime <= MAX_SCAN_MS) {
            var categoryFolder = categoryFolders.next();
            if (categoryFolder.isTrashed()) continue;
            var files = categoryFolder.getFiles();
            while (files.hasNext() && Date.now() - startTime <= MAX_SCAN_MS) {
              var file = files.next();
              if (!file.isTrashed()) {
                uploads.push({ id: recordIndexedFile(file), category: organizedCategory });
              }
            }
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
    sourceCategoryById: sourceCategoryById,
  };
}

function collectDeduplicatedInspectors(combined) {
  var list = [];
  var byKey = Object.create(null);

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
  var categories = source.categories.map(function (category) {
    return { key: category.key, label: category.label };
  });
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
    var sendersByNorm = Object.create(null);
    var seenFileIdsGlobal = new Set();
    var FALLBACK_OLDER_BUCKET_NAME = "Older / Unassigned Drive Photos";

    function addPhoto(senderName, upload, rowData) {
      var displayName = senderName === FALLBACK_OLDER_BUCKET_NAME
        ? senderName
        : sanitizeFolderName(senderName);
      var norm = normalizeName(displayName);
      var bucket = sendersByNorm[norm];
      if (!bucket) {
        bucket = {
          senderName: displayName,
          normalizedName: norm,
          photosByCategory: categoryRecord(source, function () { return []; }),
          seen: new Set(),
        };
        sendersByNorm[norm] = bucket;
      }
      var id = upload.id;
      if (bucket.seen.has(id)) return false;
      bucket.seen.add(id);
      seenFileIdsGlobal.add(id);
      var meta = driveScan.fileIndex[id] || {};
      bucket.photosByCategory[upload.category.key].push(buildPhotoObject(id, {
        category: upload.category,
        name: meta.name,
        uploadedAt: (rowData && rowData.timestampIso) || meta.uploadedAt,
        inspectorName: rowData && rowData.inspectorName,
        inspectorEmail: rowData && rowData.inspectorEmail,
      }));
      return true;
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

          if (rowData.uploads.length === 0) continue;
          stats.rowsWithPhotos += 1;
          rowData.uploads.forEach(function (upload) {
            if (addPhoto(rowData.senderName, upload, rowData)) stats.sheetPhotosFound += 1;
          });
        }
      }
    } catch (sheetErr) {
      stats.sheetError = String(sheetErr);
    }

    // Prefer the Sheet. A known upload folder can also classify a legacy shortcut.
    for (var senderKey in driveScan.folderSenders) {
      var folderSender = driveScan.folderSenders[senderKey];
      folderSender.uploads.forEach(function (upload) {
        if (seenFileIdsGlobal.has(upload.id)) return;
        var category = upload.category.key === "geotagged"
          ? driveScan.sourceCategoryById[upload.id] || upload.category
          : upload.category;
        if (addPhoto(folderSender.senderName, { id: upload.id, category: category })) {
          stats.organizedOnlyPhotosFound += 1;
        }
      });
    }
    for (var fileId in driveScan.sourceCategoryById) {
      if (seenFileIdsGlobal.has(fileId)) continue;
      addPhoto(FALLBACK_OLDER_BUCKET_NAME, { id: fileId, category: driveScan.sourceCategoryById[fileId] });
      stats.sourceFolderOnlyPhotosFound += 1;
    }

    function newestFirst(a, b) {
      return (b.uploadedAt || "").localeCompare(a.uploadedAt || "");
    }

    var senders = [];
    for (var normKey in sendersByNorm) {
      var bucket = sendersByNorm[normKey];
      var legacyFieldPhotos = [];
      source.categories.forEach(function (category) {
        var photos = bucket.photosByCategory[category.key];
        photos.sort(newestFirst);
        if (category.key !== "screenshots") legacyFieldPhotos = legacyFieldPhotos.concat(photos);
      });
      legacyFieldPhotos.sort(newestFirst);
      var screenshots = bucket.photosByCategory.screenshots;
      var totalPhotos = bucket.seen.size;
      stats.totalPhotosReturned += totalPhotos;
      senders.push({
        senderName: bucket.senderName,
        normalizedName: bucket.normalizedName,
        totalPhotos: totalPhotos,
        inspectors: collectDeduplicatedInspectors(legacyFieldPhotos.concat(screenshots)),
        photosByCategory: bucket.photosByCategory,
        geotaggedPhotos: legacyFieldPhotos,
        googleEarthScreenshots: screenshots,
      });
    }

    senders.sort(function (a, b) {
      return a.senderName.localeCompare(b.senderName);
    });

    var payload = {
      source: sourceKey,
      sourceLabel: source.LABEL,
      categories: categories,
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
        categories: categories,
        error:
          err && err.message ? err.message : "Failed to read Drive photos.",
        updatedAt: new Date().toISOString(),
        stats: stats,
        senders: [],
      }),
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
