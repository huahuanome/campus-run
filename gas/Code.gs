const API_VERSION = 1;
const EVENT_NAME = '校慶校園路跑';
const REG_SHEET = 'registrations';
const SETTINGS_SHEET = 'settings';
const REG_HEADERS = ['時間', '查詢碼', '狀態', '姓名', 'Email', '電話', '組別', 'T恤尺寸', '號碼布號碼', '更新時間'];
const DEFAULT_SETTINGS = {
  eventName: EVENT_NAME,
  capacity: 5,
  deadline: '2027-02-28T23:59:00+08:00',
  open: true
};
const STATUS = { confirmed: '正取', waitlist: '候補', cancelled: '已取消' };

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('請從作業試算表的「擴充功能 → Apps Script」開啟此專案。');
  const props = PropertiesService.getScriptProperties();
  props.setProperty('SPREADSHEET_ID', ss.getId());
  let regs = ss.getSheetByName(REG_SHEET);
  if (!regs) regs = ss.insertSheet(REG_SHEET);
  if (regs.getLastRow() === 0) regs.appendRow(REG_HEADERS);
  regs.setFrozenRows(1);
  let settings = ss.getSheetByName(SETTINGS_SHEET);
  if (!settings) settings = ss.insertSheet(SETTINGS_SHEET);
  if (settings.getLastRow() === 0) settings.appendRow(['key', 'value']);
  const existing = readSettings_(settings);
  Object.keys(DEFAULT_SETTINGS).forEach(function(key) {
    if (!(key in existing)) settings.appendRow([key, DEFAULT_SETTINGS[key]]);
  });
  settings.setFrozenRows(1);
  return { ok: true, spreadsheetId: ss.getId(), sheets: [REG_SHEET, SETTINGS_SHEET] };
}

function doGet() {
  try { return json_(info_()); }
  catch (err) { console.error(err); return json_({ ok: false, error: 'SERVER' }); }
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const input = JSON.parse(raw);
    const action = String(input.action || '');
    let result;
    switch (action) {
      case 'info': result = info_(); break;
      case 'register': result = withLock_(function() { return register_(input); }); break;
      case 'lookup': result = lookup_(input); break;
      case 'cancel': result = withLock_(function() { return cancel_(input); }); break;
      case 'adminList': result = adminList_(input); break;
      case 'adminSet': result = withLock_(function() { return adminSet_(input); }); break;
      default: result = fail_('INVALID', 'action');
    }
    return json_(result);
  } catch (err) {
    console.error(err && err.stack ? err.stack : err);
    if (err && err.code === 'INVALID') return json_(fail_('INVALID', err.field));
    return json_({ ok: false, error: 'SERVER' });
  }
}

function info_() {
  const data = readData_();
  const settings = data.settings;
  const active = data.rows.filter(function(r) { return r.status === STATUS.confirmed || r.status === STATUS.waitlist; });
  const confirmed = active.filter(function(r) { return r.status === STATUS.confirmed; }).length;
  const waitlisted = active.filter(function(r) { return r.status === STATUS.waitlist; }).length;
  const deadline = String(settings.deadline || '');
  const isOpen = settings.open === true || String(settings.open).toLowerCase() === 'true';
  const beforeDeadline = !deadline || Date.now() <= new Date(deadline).getTime();
  return { ok: true, eventName: String(settings.eventName || EVENT_NAME), capacity: Number(settings.capacity) || 5,
    confirmed, waitlisted, deadline, open: isOpen && beforeDeadline, manuallyOpen: isOpen,
    apiVersion: API_VERSION, groups: ['3K', '5K', '10K'], shirtSizes: ['S', 'M', 'L', 'XL'] };
}

function register_(input) {
  validateRegistration_(input);
  const data = readData_();
  const info = info_();
  if (!info.open) return fail_('CLOSED');
  const email = clean_(input.email).toLowerCase();
  if (data.rows.some(function(r) { return String(r.email).toLowerCase() === email && r.status !== STATUS.cancelled; })) return fail_('DUPLICATE');
  const group = clean_(input.group);
  const next = data.rows.reduce(function(max, r) {
    if (r.group !== group) return max;
    const match = String(r.bibNumber || '').match(new RegExp('^' + group + '-(\\d{3})$'));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0) + 1;
  if (next > 999) return fail_('BIB_EXHAUSTED');
  const bibNumber = group + '-' + String(next).padStart(3, '0');
  const confirmedCount = data.rows.filter(function(r) { return r.status === STATUS.confirmed; }).length;
  const status = confirmedCount < (Number(data.settings.capacity) || 5) ? STATUS.confirmed : STATUS.waitlist;
  const code = uniqueCode_(data.rows);
  const now = new Date();
  const row = [now, code, status, clean_(input.name), email, "'" + clean_(input.phone), group, clean_(input.shirtSize), bibNumber, now];
  data.regSheet.appendRow(row);
  const waitlistPosition = status === STATUS.waitlist ? data.rows.filter(function(r) { return r.status === STATUS.waitlist; }).length + 1 : null;
  return { ok: true, lookupCode: code, status: status, waitlistPosition: waitlistPosition, bibNumber: bibNumber, group: group, shirtSize: clean_(input.shirtSize) };
}

function lookup_(input) {
  const found = findRegistration_(input);
  if (!found) return fail_('NOT_FOUND');
  const row = found.row;
  return { ok: true, status: row.status, name: maskName_(row.name), group: row.group, shirtSize: row.shirtSize,
    bibNumber: row.bibNumber, waitlistPosition: waitlistPosition_(found.data.rows, row) };
}

function cancel_(input) {
  const found = findRegistration_(input);
  if (!found) return fail_('NOT_FOUND');
  const row = found.row;
  if (row.status === STATUS.cancelled) return fail_('ALREADY_CANCELLED');
  const sheet = found.data.regSheet;
  sheet.getRange(row.rowNumber, 3).setValue(STATUS.cancelled);
  sheet.getRange(row.rowNumber, 10).setValue(new Date());
  let promoted = null;
  if (row.status === STATUS.confirmed) {
    const next = found.data.rows.filter(function(r) { return r.status === STATUS.waitlist; })
      .sort(function(a, b) { return a.rowNumber - b.rowNumber; })[0];
    if (next) {
      sheet.getRange(next.rowNumber, 3).setValue(STATUS.confirmed);
      sheet.getRange(next.rowNumber, 10).setValue(new Date());
      promoted = { bibNumber: next.bibNumber, name: maskName_(next.name) };
    }
  }
  return { ok: true, cancelled: true, promoted: promoted };
}

function adminList_(input) {
  const auth = authorizeAdmin_(input.password);
  if (!auth.ok) return auth;
  const data = readData_();
  const stats = { confirmed: 0, waitlisted: 0, cancelled: 0, shirts: { S: 0, M: 0, L: 0, XL: 0 } };
  data.rows.forEach(function(r) {
    if (r.status === STATUS.confirmed) { stats.confirmed++; if (stats.shirts[r.shirtSize] !== undefined) stats.shirts[r.shirtSize]++; }
    else if (r.status === STATUS.waitlist) stats.waitlisted++;
    else if (r.status === STATUS.cancelled) stats.cancelled++;
  });
  return { ok: true, rows: data.rows.map(function(r) { return { createdAt: r.createdAt, lookupCode: r.lookupCode,
    status: r.status, name: r.name, email: r.email, phone: r.phone, group: r.group, shirtSize: r.shirtSize,
    bibNumber: r.bibNumber, updatedAt: r.updatedAt }; }), stats: stats, info: info_() };
}

function adminSet_(input) {
  const auth = authorizeAdmin_(input.password);
  if (!auth.ok) return auth;
  if (typeof input.open !== 'boolean') return fail_('INVALID', 'open');
  const sheet = getSpreadsheet_().getSheetByName(SETTINGS_SHEET);
  setSetting_(sheet, 'open', input.open);
  return { ok: true, open: input.open };
}

function validateRegistration_(input) {
  const required = ['name', 'email', 'phone', 'group', 'shirtSize'];
  for (let i = 0; i < required.length; i++) if (!clean_(input[required[i]])) throw fieldError_(required[i]);
  if (clean_(input.name).length > 80) throw fieldError_('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean_(input.email)) || clean_(input.email).length > 120) throw fieldError_('email');
  if (!/^09\d{8}$/.test(clean_(input.phone))) throw fieldError_('phone');
  if (['3K', '5K', '10K'].indexOf(clean_(input.group)) < 0) throw fieldError_('group');
  if (['S', 'M', 'L', 'XL'].indexOf(clean_(input.shirtSize)) < 0) throw fieldError_('shirtSize');
  if (input.consent !== true) throw fieldError_('consent');
}

function fieldError_(field) { const e = new Error('INVALID:' + field); e.code = 'INVALID'; e.field = field; return e; }
function findRegistration_(input) {
  const code = clean_(input.lookupCode).toUpperCase();
  const email = clean_(input.email).toLowerCase();
  if (!/^[A-Z0-9]{8}$/.test(code) || !email) return null;
  const data = readData_();
  const row = data.rows.find(function(r) { return r.lookupCode === code && String(r.email).toLowerCase() === email; });
  return row ? { data: data, row: row } : null;
}
function waitlistPosition_(rows, target) {
  if (target.status !== STATUS.waitlist) return null;
  return rows.filter(function(r) { return r.status === STATUS.waitlist && r.rowNumber <= target.rowNumber; }).length;
}
function authorizeAdmin_(password) {
  const expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) return fail_('ADMIN_NOT_CONFIGURED');
  if (String(password || '') !== expected) return fail_('UNAUTHORIZED');
  return { ok: true };
}
function readData_() {
  const ss = getSpreadsheet_();
  const regSheet = ss.getSheetByName(REG_SHEET);
  const settingsSheet = ss.getSheetByName(SETTINGS_SHEET);
  if (!regSheet || !settingsSheet) throw new Error('請先執行 setup()');
  const values = regSheet.getDataRange().getValues();
  const rows = values.slice(1).filter(function(r) { return r[1]; }).map(function(r, i) {
    return { rowNumber: i + 2, createdAt: r[0], lookupCode: String(r[1]), status: String(r[2]), name: String(r[3]),
      email: String(r[4]), phone: String(r[5]).replace(/^'/, ''), group: String(r[6]), shirtSize: String(r[7]),
      bibNumber: String(r[8]), updatedAt: r[9] };
  });
  return { regSheet: regSheet, rows: rows, settings: readSettings_(settingsSheet) };
}
function readSettings_(sheet) {
  const result = {};
  if (!sheet || sheet.getLastRow() < 2) return result;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().forEach(function(r) {
    if (r[0] !== '') result[String(r[0])] = r[1];
  });
  return result;
}
function setSetting_(sheet, key, value) {
  const last = sheet.getLastRow();
  if (last >= 2) {
    const keys = sheet.getRange(2, 1, last - 1, 1).getValues();
    for (let i = 0; i < keys.length; i++) if (String(keys[i][0]) === key) { sheet.getRange(i + 2, 2).setValue(value); return; }
  }
  sheet.appendRow([key, value]);
}
function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('請先執行 setup()');
  return SpreadsheetApp.openById(id);
}
function uniqueCode_(rows) {
  const existing = rows.map(function(r) { return r.lookupCode; });
  let code;
  do { code = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); } while (existing.indexOf(code) >= 0);
  return code;
}
function withLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try { return callback(); } finally { lock.releaseLock(); }
}
function maskName_(name) {
  const chars = Array.from(String(name || ''));
  if (chars.length <= 1) return 'Ｏ';
  return chars[0] + 'Ｏ'.repeat(Math.max(1, chars.length - 2)) + chars[chars.length - 1];
}
function clean_(value) { return String(value == null ? '' : value).trim(); }
function fail_(error, field) { const result = { ok: false, error: error }; if (field) result.field = field; return result; }
function json_(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); }

