const ADMIN_AUTHOR = '請填入你的全名';
const ADMIN_FRONTEND_VERSION = 'v2';
document.querySelectorAll('[data-author]').forEach(el => el.textContent = ADMIN_AUTHOR);
document.querySelectorAll('[data-frontend-version]').forEach(el => el.textContent = ADMIN_FRONTEND_VERSION);
const loginPanel = document.querySelector('#admin-login-panel');
const dashboard = document.querySelector('#admin-dashboard');
const errorBox = document.querySelector('#admin-error');
const loginError = document.querySelector('#login-error');
let roster = [];
let lastStats = null;
let lastInfo = null;
const passwordKey = 'campusRunAdminPassword';

function formatDate(value) { const date = new Date(value); return Number.isNaN(date.getTime()) ? String(value || '—') : new Intl.DateTimeFormat('zh-TW', { dateStyle:'short', timeStyle:'short', timeZone:'Asia/Taipei' }).format(date); }
function setApiVersion(version) { document.querySelector('[data-api-version]').textContent = version ? `v${version}` : '—'; }
function showError(message) { errorBox.hidden = false; errorBox.textContent = message; }
async function loadRoster(password) {
  errorBox.hidden = true;
  try {
    const data = await Api.call('adminList', { password });
    roster = data.rows || []; lastStats = data.stats; lastInfo = data.info;
    loginPanel.hidden = true; dashboard.hidden = false;
    document.querySelector('#admin-event-name').textContent = data.info.eventName || '報名名單';
    document.querySelector('#stat-confirmed').textContent = data.stats.confirmed;
    document.querySelector('#stat-waitlist').textContent = data.stats.waitlisted;
    document.querySelector('#stat-cancelled').textContent = data.stats.cancelled;
    document.querySelector('#open-label').textContent = data.info.open ? '開放中' : '已關閉';
    document.querySelector('#toggle-open').textContent = data.info.open ? '關閉報名' : '開放報名';
    document.querySelector('#toggle-open').dataset.open = String(data.info.open);
    setApiVersion(data.info.apiVersion);
    renderShirtStats(data.stats.shirts || {}); renderRoster();
  } catch (error) {
    if (error.code === 'UNAUTHORIZED' || error.code === 'ADMIN_NOT_CONFIGURED') { sessionStorage.removeItem(passwordKey); loginPanel.hidden = false; dashboard.hidden = true; loginError.textContent = error.message; }
    else showError(error.message);
    throw error;
  }
}
function renderShirtStats(shirts) {
  document.querySelector('#shirt-stats').replaceChildren(...['S','M','L','XL'].map(size => {
    const card = document.createElement('article'); card.className = 'shirt-stat';
    const label = document.createElement('span'); label.textContent = `${size} 號`;
    const number = document.createElement('strong'); number.textContent = String(shirts[size] || 0);
    const suffix = document.createElement('small'); suffix.textContent = '位正取跑者';
    card.append(label, number, suffix); return card;
  }));
}
function renderRoster() {
  const query = document.querySelector('#search-input').value.trim().toLowerCase();
  const filtered = roster.filter(row => Object.values(row).join(' ').toLowerCase().includes(query));
  const body = document.querySelector('#roster-body'); body.replaceChildren();
  filtered.forEach(row => {
    const tr = document.createElement('tr');
    const cells = [formatDate(row.createdAt), row.status, row.name, row.email, String(row.phone || '').replace(/^'/,''), row.group, row.shirtSize, row.bibNumber, row.lookupCode];
    cells.forEach((value, index) => { const td = document.createElement('td'); td.textContent = value || '—'; if (index === 1) td.className = `status-cell status-${row.status === '正取' ? 'confirmed' : row.status === '候補' ? 'waitlist' : 'cancelled'}`; tr.appendChild(td); });
    body.appendChild(tr);
  });
  document.querySelector('#roster-empty').hidden = filtered.length > 0;
}
document.querySelector('#admin-login-form').addEventListener('submit', async event => {
  event.preventDefault(); const password = new FormData(event.currentTarget).get('password');
  const button = event.currentTarget.querySelector('button'); button.disabled = true; button.textContent = '驗證中…'; loginError.textContent = '';
  try { await loadRoster(password); sessionStorage.setItem(passwordKey, password); }
  catch (_) { /* loadRoster has displayed the reason */ }
  finally { button.disabled = false; button.textContent = '登入並載入名單 ↗'; }
});
document.querySelector('#logout-button').addEventListener('click', () => { sessionStorage.removeItem(passwordKey); dashboard.hidden = true; loginPanel.hidden = false; document.querySelector('#admin-login-form').reset(); });
document.querySelector('#search-input').addEventListener('input', renderRoster);
document.querySelector('#toggle-open').addEventListener('click', async event => {
  const button = event.currentTarget; const open = button.dataset.open !== 'true'; button.disabled = true;
  try { await Api.call('adminSet', { password:sessionStorage.getItem(passwordKey), open }); await loadRoster(sessionStorage.getItem(passwordKey)); }
  catch (_) { /* Error is shown in the dashboard or login form. */ }
  finally { button.disabled = false; }
});
function csvCell(value) { return `"${String(value ?? '').replace(/"/g, '""')}"`; }
document.querySelector('#export-csv').addEventListener('click', () => {
  const headers = ['時間','查詢碼','狀態','姓名','Email','電話','組別','T恤尺寸','號碼布號碼','更新時間'];
  const rows = roster.map(r => [formatDate(r.createdAt),r.lookupCode,r.status,r.name,r.email,String(r.phone || '').replace(/^'/,''),r.group,r.shirtSize,r.bibNumber,formatDate(r.updatedAt)]);
  const csv = '\ufeff' + [headers, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n');
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'})); link.download = 'campus-run-registrations.csv'; link.click(); URL.revokeObjectURL(link.href);
});
const savedPassword = sessionStorage.getItem(passwordKey);
if (savedPassword) loadRoster(savedPassword).catch(() => {});
else Api.call('info').then(info => setApiVersion(info.apiVersion)).catch(() => {});

