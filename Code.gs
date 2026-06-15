var SHEET_NAME = 'Sheet1';

function doPost(e) {
  try {
    var contents = e.postData.contents;
    var payload = JSON.parse(contents);
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);

    if (!sheet) {
      sheet = SpreadsheetApp.getActiveSpreadsheet().insertSheet(SHEET_NAME);
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(['Date', 'Time Started', 'Time Ended', 'Work Minutes', 'Break Minutes']);
      sheet.getRange(1, 1, 1, 5).setFontWeight('bold').setBackground('#f1f5f9');
    }

    sheet.appendRow([
      payload.date || '',
      payload.timeStarted || '',
      payload.timeEnded || '',
      Number(payload.totalWorkMinutes) || 0,
      Number(payload.totalBreakMinutes) || 0
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ success: true }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

function doGet(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);

    if (!sheet) {
      return ContentService
        .createTextOutput(JSON.stringify({ success: true, data: [] }))
        .setMimeType(ContentService.MimeType.JSON);
    }

    var allData = sheet.getDataRange().getValues();

    if (allData.length > 1) {
      allData = allData.slice(1);
    } else {
      allData = [];
    }

    var limitParam = e && e.parameter && e.parameter.limit;
    var limit = limitParam ? parseInt(limitParam, 10) : null;

    if (limit && limit > 0 && allData.length > limit) {
      allData = allData.slice(allData.length - limit);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ success: true, data: allData }))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
