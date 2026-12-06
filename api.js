/* All Apps Script API traffic belongs in this file. */
const Api = (() => {
  const messages = {
    CLOSED: '目前已截止或暫停報名。', DUPLICATE: '這個 Email 已有有效報名。取消後可以重新報名。',
    INVALID: '請檢查欄位內容。', NOT_FOUND: '查無資料，請確認查詢碼和 Email。',
    UNAUTHORIZED: '管理密碼不正確。', ADMIN_NOT_CONFIGURED: '後端尚未設定管理密碼。',
    ALREADY_CANCELLED: '這筆報名已取消。', BIB_EXHAUSTED: '此組號碼已額滿，請聯絡主辦單位。',
    SERVER: '伺服器發生錯誤，請稍後再試。'
  };
  async function call(action, payload = {}) {
    if (!API_URL || !/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/.test(API_URL)) {
      throw new Error('請先在 config.js 填入 Apps Script 網頁應用程式 /exec 網址。');
    }
    let response;
    try {
      response = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action, ...payload }) });
    } catch (_) { throw new Error('無法連線 Apps Script，請檢查網路和部署網址。'); }
    let data;
    try { data = await response.json(); } catch (_) { throw new Error('後端沒有回傳有效 JSON，請確認部署為「任何人」可存取。'); }
    if (!data.ok) {
      const message = data.error === 'INVALID' && data.field ? `欄位格式不正確：${fieldName(data.field)}。` : (messages[data.error] || `操作失敗（${data.error || 'UNKNOWN'}）。`);
      const error = new Error(message); error.code = data.error; error.field = data.field; throw error;
    }
    return data;
  }
  function fieldName(field) { return ({ name:'姓名', email:'Email', phone:'電話', group:'路跑組別', shirtSize:'T 恤尺寸', consent:'個資告知同意', open:'報名開關' })[field] || field; }
  return { call, fieldName };
})();

