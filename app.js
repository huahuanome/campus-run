const AUTHOR_NAME = '請填入你的全名';
const FRONTEND_VERSION = 'v2';
document.querySelectorAll('[data-author]').forEach(el => el.textContent = AUTHOR_NAME);
document.querySelectorAll('[data-frontend-version]').forEach(el => el.textContent = FRONTEND_VERSION);

const form = document.querySelector('#registration-form');
const submitButton = document.querySelector('#register-button');
const resultBox = document.querySelector('#registration-result');
const configNotice = document.querySelector('#config-notice');
let currentLookup = null;

const validators = {
  name: v => v.trim().length > 0 && v.trim().length <= 80,
  email: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),
  phone: v => /^09\d{8}$/.test(v.trim()),
  shirtSize: v => ['S','M','L','XL'].includes(v),
  group: v => ['3K','5K','10K'].includes(v),
  consent: v => v === true
};
const fieldLabels = { name:'請填寫姓名。', email:'請填寫有效的 Email。', phone:'電話需為 09 開頭的 10 碼。', shirtSize:'請選擇 T 恤尺寸。', group:'請選擇路跑組別。', consent:'送出前請勾選個資告知同意。' };

function getFormValue() {
  const data = new FormData(form);
  return { name: data.get('name') || '', email: data.get('email') || '', phone: data.get('phone') || '', group: data.get('group') || '', shirtSize: data.get('shirtSize') || '', consent: form.elements.consent.checked };
}
function fieldValue(key, values) { return key === 'consent' ? values.consent : values[key]; }
function showFieldError(key, message) {
  const target = form.querySelector(`[data-error="${key}"]`);
  if (target) target.textContent = message || '';
  const input = form.elements[key];
  if (input && input.length && input[0].type === 'radio') input.forEach(x => x.closest('.choice-card').classList.toggle('choice-invalid', !!message));
  else if (input) input.setAttribute('aria-invalid', message ? 'true' : 'false');
}
function validateOne(key) {
  const values = getFormValue();
  const valid = validators[key](fieldValue(key, values));
  showFieldError(key, valid ? '' : fieldLabels[key]);
  return valid;
}
['name','email','phone','shirtSize'].forEach(key => form.elements[key].addEventListener('input', () => validateOne(key)));
form.querySelectorAll('[name="group"], [name="consent"]').forEach(el => el.addEventListener('change', () => validateOne(el.name)));

async function refreshInfo() {
  try {
    const info = await Api.call('info');
    document.querySelector('#event-name').textContent = info.eventName || '校慶校園路跑';
    document.querySelector('#capacity-count').textContent = info.capacity;
    document.querySelector('#confirmed-count').textContent = info.confirmed;
    document.querySelector('#waitlist-count').textContent = info.waitlisted;
    document.querySelector('#deadline').textContent = formatDate(info.deadline);
    const open = info.open;
    document.querySelector('#event-state').innerHTML = `<span class="status-dot ${open ? 'is-open' : 'is-closed'}"></span>${open ? '報名開放中，名額額滿後將依序候補。' : (info.manuallyOpen ? '報名已截止，仍可查詢與取消。' : '目前暫停報名，仍可查詢與取消。')}`;
    submitButton.disabled = !open;
    submitButton.innerHTML = open ? '送出報名 <span aria-hidden="true">↗</span>' : '目前無法報名';
    document.querySelector('[data-api-version]').textContent = `v${info.apiVersion}`;
  } catch (error) {
    document.querySelector('#event-state').textContent = '尚未連接 Apps Script 後端。';
    configNotice.hidden = false; configNotice.textContent = error.message;
    submitButton.disabled = true;
  }
}
function formatDate(value) {
  if (!value) return '未設定';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat('zh-TW', { dateStyle:'medium', timeStyle:'short', timeZone:'Asia/Taipei' }).format(date);
}
function showResult(data) {
  resultBox.hidden = false;
  resultBox.innerHTML = `<div class="result-kicker">報名完成</div><h3>${escapeHtml(data.status)}${data.waitlistPosition ? ` · 候補第 ${data.waitlistPosition} 位` : ''}</h3><p>你的號碼布</p><strong class="bib-number">${escapeHtml(data.bibNumber)}</strong><p>${escapeHtml(data.group)} 組 · ${escapeHtml(data.shirtSize)} 號 T 恤</p><div class="code-copy-row"><code id="new-code">${escapeHtml(data.lookupCode)}</code><button class="button button-quiet" id="copy-code" type="button">複製查詢碼</button></div><p class="result-footnote">請保留查詢碼，之後可用查詢碼與 Email 查詢或取消。</p>`;
  document.querySelector('#copy-code').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(data.lookupCode); document.querySelector('#copy-code').textContent = '已複製'; }
    catch (_) { const range = document.createRange(); range.selectNodeContents(document.querySelector('#new-code')); window.getSelection().removeAllRanges(); window.getSelection().addRange(range); document.querySelector('#copy-code').textContent = '已選取，請複製'; }
  });
  resultBox.scrollIntoView({ behavior:'smooth', block:'nearest' });
}
function escapeHtml(value) { return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

form.addEventListener('submit', async event => {
  event.preventDefault();
  const valid = Object.keys(validators).map(validateOne).every(Boolean);
  if (!valid || submitButton.disabled) return;
  submitButton.disabled = true; submitButton.textContent = '處理中…';
  try {
    const response = await Api.call('register', getFormValue());
    showResult(response); form.reset();
    Object.keys(validators).forEach(key => showFieldError(key, ''));
    await refreshInfo();
  } catch (error) {
    if (error.field) showFieldError(error.field, fieldLabels[error.field] || error.message);
    else { resultBox.hidden = false; resultBox.textContent = error.message; resultBox.classList.add('result-error'); }
    await refreshInfo();
  } finally { submitButton.disabled = false; await refreshInfo(); }
});

const lookupForm = document.querySelector('#lookup-form');
const lookupResult = document.querySelector('#lookup-result');
const cancelConfirm = document.querySelector('#cancel-confirm');
lookupForm.elements.lookupCode.addEventListener('input', e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8));
lookupForm.addEventListener('submit', async event => {
  event.preventDefault();
  const code = lookupForm.elements.lookupCode.value.trim();
  const email = lookupForm.elements.email.value.trim();
  if (!/^[A-Z0-9]{8}$/.test(code)) { lookupForm.querySelector('[data-error="lookupCode"]').textContent = '請輸入 8 碼英數查詢碼。'; return; }
  lookupForm.querySelector('[data-error="lookupCode"]').textContent = '';
  const button = document.querySelector('#lookup-button'); button.disabled = true; button.textContent = '查詢中…';
  try {
    const data = await Api.call('lookup', { lookupCode:code, email }); currentLookup = { lookupCode:code, email };
    lookupResult.hidden = false;
    lookupResult.innerHTML = `<div class="result-kicker">查詢結果</div><h3>${escapeHtml(data.status)}${data.waitlistPosition ? ` · 候補第 ${data.waitlistPosition} 位` : ''}</h3><p>跑者：${escapeHtml(data.name)}　號碼布：<strong>${escapeHtml(data.bibNumber)}</strong></p>${data.status === '已取消' ? '<p>此筆報名已取消。</p>' : '<button id="show-cancel" class="button button-danger" type="button">取消這筆報名</button>'}`;
    cancelConfirm.hidden = true;
    const cancelButton = document.querySelector('#show-cancel'); if (cancelButton) cancelButton.addEventListener('click', () => { cancelConfirm.hidden = false; });
  } catch (error) { lookupResult.hidden = false; lookupResult.innerHTML = `<p class="error-text">${escapeHtml(error.message)}</p>`; cancelConfirm.hidden = true; }
  finally { button.disabled = false; button.textContent = '查詢報名'; }
});
document.querySelector('#dismiss-cancel').addEventListener('click', () => cancelConfirm.hidden = true);
document.querySelector('#confirm-cancel').addEventListener('click', async event => {
  if (!currentLookup) return;
  const button = event.currentTarget; button.disabled = true; button.textContent = '處理中…';
  try {
    const data = await Api.call('cancel', currentLookup);
    lookupResult.innerHTML = `<div class="result-kicker">已取消</div><h3>報名已取消</h3><p>${data.promoted ? `候補跑者 ${escapeHtml(data.promoted.bibNumber)} 已自動遞補為正取。` : '你的號碼布不會重新分配。'}</p>`;
    cancelConfirm.hidden = true; currentLookup = null; await refreshInfo();
  } catch (error) { lookupResult.innerHTML = `<p class="error-text">${escapeHtml(error.message)}</p>`; }
  finally { button.disabled = false; button.textContent = '確認取消'; }
});

refreshInfo();

