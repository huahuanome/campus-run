const API_VERSION = 1;
const FIELDS = ['createdAt', 'code', 'status', 'name', 'email', 'phone', 'group', 'size', 'bib', 'consent'];
const GROUPS = ['3K', '5K', '10K'];
const SIZES = ['S', 'M', 'L', 'XL'];
const ACCEPTED = '正取';
const WAITING = '候補';
const CANCELLED = '已取消';

function setup() {
  return withLock_(function () {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book) throw new Error('請從作業試算表的「擴充功能」開啟 Apps Script，再執行 setup。');
    const reg = ensureSheet_(book, 'registrations', FIELDS);
    const settings = ensureSheet_(book, 'settings', ['key', 'value']);
    const defaults = {capacity: 5, deadline: '2027-02-28T23:59:00+08:00', open: true};
    const keys = settings.getDataRange().getValues().slice(1).map(row => row[0]);
    Object.keys(defaults).forEach(key => {
      if (!keys.includes(key)) settings.appendRow([key, defaults[key]]);
    });
    [reg, settings].forEach(sheet => sheet.setFrozenRows(1));
    PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', book.getId());
  });
}

function ensureSheet_(book, name, headers) {
  const sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (!sheet.getLastRow()) sheet.appendRow(headers);
  const actual = sheet.getRange(1, 1, 1, headers.length).getValues()[0];
  if (!headers.every((key, i) => actual[i] === key)) throw new Error(name + ' 標題與程式不一致。');
  return sheet;
}

function doGet() { return response_(() => dispatch_({action: 'info'})); }
function doPost(e) {
  return response_(() => {
    let request;
    try { request = JSON.parse(e.postData.contents); }
    catch (_) { fail_('INVALID', 'request'); }
    if (!request || typeof request !== 'object' || Array.isArray(request)) fail_('INVALID', 'request');
    return dispatch_(request);
  });
}

function fail_(code, field) {
  const error = new Error(code);
  error.apiCode = code;
  error.field = field;
  throw error;
}

function response_(work) {
  let result;
  try { result = Object.assign({ok: true}, work()); }
  catch (error) {
    if (!error.apiCode) console.error(error.stack || error.message);
    result = {ok: false, error: error.apiCode || 'SERVER'};
    if (error.field) result.field = error.field;
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}

function withLock_(work) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('BUSY');
  try { const result = work(); SpreadsheetApp.flush(); return result; }
  finally { lock.releaseLock(); }
}

function dispatch_(request) {
  const action = request.action;
  if (!['info', 'register', 'lookup', 'cancel', 'adminList', 'adminSet'].includes(action)) fail_('INVALID', 'action');
  if (action === 'adminList' || action === 'adminSet') {
    const password = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
    if (!password) fail_('ADMIN_CONFIG');
    if (request.password !== password) fail_('UNAUTHORIZED');
  }
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) fail_('SETUP');
  const book = SpreadsheetApp.openById(id);
  const run = () => {
    const sheet = book.getSheetByName('registrations');
    const settingsSheet = book.getSheetByName('settings');
    if (!sheet || !settingsSheet) fail_('SETUP');
    const settings = loadSettings_(settingsSheet);
    const rows = loadRows_(sheet);
    switch (action) {
      case 'info': return info_(settings, rows);
      case 'register': return register_(request, sheet, settings, rows);
      case 'lookup': return receipt_(find_(request, rows), rows);
      case 'cancel': return cancel_(request, sheet, rows);
      case 'adminList': return Object.assign(info_(settings, rows), {
        rows: rows, cancelled: rows.filter(r => r.status === CANCELLED).length,
        shirts: Object.fromEntries(SIZES.map(size => [size,
          rows.filter(r => r.status === ACCEPTED && r.size === size).length]))
      });
      case 'adminSet':
        if (typeof request.open !== 'boolean') fail_('INVALID', 'open');
        settingsSheet.getRange(settings.openRow, 2).setValue(request.open);
        settings.enabled = request.open;
        return info_(settings, rows);
    }
  };
  return ['register', 'cancel', 'adminSet'].includes(action) ? withLock_(run) : run();
}

function loadSettings_(sheet) {
  const data = sheet.getDataRange().getValues().slice(1);
  const values = Object.fromEntries(data);
  const capacity = Number(values.capacity);
  const deadline = new Date(values.deadline);
  const flag = String(values.open).toLowerCase();
  if (String(values.capacity).trim() === '' || !Number.isSafeInteger(capacity) || capacity < 0 ||
      !values.deadline || !Number.isFinite(deadline.getTime()) || !['true', 'false'].includes(flag)) fail_('SETUP');
  return {capacity, deadline, enabled: flag === 'true', openRow: data.findIndex(row => row[0] === 'open') + 2};
}

function loadRows_(sheet) {
  return sheet.getDataRange().getValues().slice(1).map(values =>
    Object.fromEntries(FIELDS.map((key, i) => [key, key === 'createdAt' ? new Date(values[i]).toISOString() : values[i]]))
  );
}

function info_(settings, rows) {
  const expired = Date.now() >= settings.deadline.getTime();
  return {event: '校園路跑', apiVersion: API_VERSION, capacity: settings.capacity,
    accepted: rows.filter(r => r.status === ACCEPTED).length, waiting: rows.filter(r => r.status === WAITING).length,
    enabled: settings.enabled, expired, open: settings.enabled && !expired, deadline: settings.deadline.toISOString()};
}

function string_(value) { return typeof value === 'string' ? value.trim() : ''; }
function email_(input) {
  const email = string_(input).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || /[\x00-\x1F\x7F]/.test(email)) fail_('INVALID', 'email');
  return email;
}

function validate_(p) {
  const name = string_(p.name);
  if (!name || Array.from(name).length > 40 || /[\x00-\x1F\x7F]/.test(name)) fail_('INVALID', 'name');
  const email = email_(p.email);
  const phone = string_(p.phone);
  if (!/^09\d{8}$/.test(phone)) fail_('INVALID', 'phone');
  if (!GROUPS.includes(p.group)) fail_('INVALID', 'group');
  if (!SIZES.includes(p.size)) fail_('INVALID', 'size');
  if (p.consent !== true) fail_('INVALID', 'consent');
  return {name, email, phone, group: p.group, size: p.size, consent: true};
}

function queue_(rows) {
  return rows.filter(r => r.status === WAITING).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

function receipt_(row, rows) {
  const chars = Array.from(String(row.name));
  const maskedName = chars.length === 1 ? 'Ｏ' : chars[0] + 'Ｏ' + (chars.length > 2 ? chars[chars.length - 1] : '');
  return {code: row.code, status: row.status, maskedName, bib: row.bib, group: row.group, size: row.size,
    position: row.status === WAITING ? queue_(rows).findIndex(r => r.code === row.code) + 1 : null};
}

function register_(request, sheet, settings, rows) {
  const person = validate_(request);
  const info = info_(settings, rows);
  if (!info.open) fail_('CLOSED');
  if (rows.some(r => r.status !== CANCELLED && r.email === person.email)) fail_('DUPLICATE', 'email');
  const last = rows.filter(r => r.group === person.group)
    .reduce((max, r) => Math.max(max, Number(String(r.bib).split('-')[1])), 0);
  if (!Number.isInteger(last)) fail_('SETUP');
  if (last >= 999) fail_('BIB_FULL', 'group');
  // Historical rows include cancellations, so their bibs stay retired.
  let code;
  do { code = Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase(); }
  while (rows.some(r => r.code === code));
  const row = Object.assign({}, person, {createdAt: new Date().toISOString(), code,
    bib: person.group + '-' + String(last + 1).padStart(3, '0'), status: info.accepted < info.capacity ? ACCEPTED : WAITING});
  // Explicit text input preserves phone zeros, all-digit codes and literal user input.
  const textFields = ['phone', 'code', 'name', 'email'];
  sheet.appendRow(FIELDS.map(key => textFields.includes(key) ? "'" + row[key] : row[key]));
  return receipt_(row, rows.concat(row));
}

function find_(request, rows) {
  const code = string_(request.code).toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) fail_('INVALID', 'code');
  const email = email_(request.email);
  const row = rows.find(r => r.code === code && r.email === email);
  if (!row) fail_('NOT_FOUND');
  return row;
}

function cancel_(request, sheet, rows) {
  const row = find_(request, rows);
  if (row.status === CANCELLED) return {status: CANCELLED, promoted: false};
  const next = row.status === ACCEPTED ? queue_(rows)[0] : null;
  row.status = CANCELLED;
  if (next) next.status = ACCEPTED;
  // One range write commits the cancellation and promotion together.
  sheet.getRange(2, FIELDS.indexOf('status') + 1, rows.length, 1).setValues(rows.map(r => [r.status]));
  return {status: CANCELLED, promoted: Boolean(next)};
}
