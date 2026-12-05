/* laaa.au shared helpers — loaded by every page (plain script in <head>). */
const fmtDate = (s) => {
  if (!s) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Australia/Melbourne', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(s));
  } catch { return s; }
};
const fmtDay = (s) => {
  if (!s) return '';
  try {
    return new Intl.DateTimeFormat('zh-CN', { timeZone: 'Australia/Melbourne', year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(s));
  } catch { return s; }
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const showMsg = (el, ok, text) => { el.textContent = text; el.className = 'msg ' + (ok ? 'ok' : 'err'); };

/* 理事登录状态：用户名密码登录成功后，后端返回 ADMIN_TOKEN，前端存在
   浏览器里，之后调管理接口还是带 X-Admin-Token，其他接口不用改。
   勾“记住我”存在 localStorage（关浏览器还在），不勾存在 sessionStorage
   （关标签页就没了）。退出登录或清浏览器数据都会清除。 */
const ADMIN_TOKEN_KEY = 'laaa_admin_token';
const ADMIN_NAME_KEY = 'laaa_admin_name';
const storeAdminSession = (token, name, remember) => {
  const store = remember ? window.localStorage : window.sessionStorage;
  const other = remember ? window.sessionStorage : window.localStorage;
  try { other.removeItem(ADMIN_TOKEN_KEY); other.removeItem(ADMIN_NAME_KEY); } catch { /* 忽略 */ }
  try { store.setItem(ADMIN_TOKEN_KEY, token); store.setItem(ADMIN_NAME_KEY, name); } catch { /* 隐私模式写不进时忽略 */ }
};
const readAdminSession = () => {
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      const token = store.getItem(ADMIN_TOKEN_KEY);
      if (token) return { token, name: store.getItem(ADMIN_NAME_KEY) || '' };
    } catch { /* 忽略 */ }
  }
  return null;
};
const clearAdminSession = () => {
  for (const store of [window.sessionStorage, window.localStorage]) {
    try { store.removeItem(ADMIN_TOKEN_KEY); store.removeItem(ADMIN_NAME_KEY); } catch { /* 忽略 */ }
  }
};
/* One news card. summaryOnly=true renders title/date/summary only (home page).
   body_html=1 means body is server-sanitized HTML from a WeChat sync
   (see functions/api/admin/sync-wechat.js); otherwise body is plain text. */
const newsCard = (n, summaryOnly) => '<article class="card"><h3>' + esc(n.title) + '</h3>'
  + '<p class="meta">' + fmtDay(n.published_at) + (n.created_by ? ' · ' + esc(n.created_by) : '') + '</p>'
  + (n.summary ? '<p>' + esc(n.summary) + '</p>' : '')
  + (!summaryOnly && n.body ? (n.body_html ? '<div class="article-body">' + n.body + '</div>' : '<p>' + esc(n.body) + '</p>') : '')
  + (!summaryOnly && n.wechat_url ? '<p><a href="' + esc(n.wechat_url) + '" target="_blank" rel="noopener noreferrer">在微信公众号阅读原文 →</a></p>' : '') + '</article>';
const eventCard = (e) => {
  const total = (e.registered_count || 0) + (e.guest_count || 0);
  return '<article class="card"><h3>' + esc(e.title) + '</h3>'
    + '<p class="meta">' + fmtDate(e.event_date) + (e.location ? ' · ' + esc(e.location) : '') + '</p>'
    + (e.description ? '<p>' + esc(e.description) + '</p>' : '')
    + '<p><span class="tag green">已报名 ' + total + ' 人</span>'
    + (e.capacity ? '<span class="tag">上限 ' + e.capacity + ' 人</span>' : '<span class="tag">人数不限</span>')
    + (e.registration_deadline ? '<span class="tag">报名截止 ' + fmtDate(e.registration_deadline) + '</span>' : '') + '</p></article>';
};
const memberRow = (m) => '<div class="member"><b>' + esc(m.name) + '</b> <span class="meta">' + esc(m.graduation_year) + ' 届毕业</span><br>'
  + (m.faculty ? '<span class="tag">' + esc(m.faculty) + '</span>' : '')
  + (m.city ? '<span class="tag">' + esc(m.city) + '</span>' : '') + '</div>';
