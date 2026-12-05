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
