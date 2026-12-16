/* laaa.au shared helpers — loaded by every page (plain script in <head>). */

/* 双主题：A 兰大典藏（默认）/ C 黄河华章。偏好存 localStorage。
   这段在 <head> 里先跑，页面画出来之前就把主题定好，不闪。 */
try {
  if (window.localStorage.getItem('laaa_theme') === 'c') document.documentElement.setAttribute('data-theme', 'c');
} catch (e) { /* 隐私模式写不进时忽略 */ }
document.addEventListener('DOMContentLoaded', function () {
  var bar = document.querySelector('.topbar');
  if (!bar || document.querySelector('.theme-toggle')) return;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'theme-toggle';
  var setLabel = function () {
    btn.textContent = document.documentElement.getAttribute('data-theme') === 'c' ? '风格：兰大典藏' : '风格：黄河华章';
  };
  btn.addEventListener('click', function () {
    var next = document.documentElement.getAttribute('data-theme') === 'c' ? 'a' : 'c';
    if (next === 'c') document.documentElement.setAttribute('data-theme', 'c');
    else document.documentElement.removeAttribute('data-theme');
    try { window.localStorage.setItem('laaa_theme', next); } catch (e) { /* 忽略 */ }
    setLabel();
  });
  setLabel();
  bar.appendChild(btn);
});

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
const newsCard = (n, summaryOnly) => '<article class="card" id="news-' + n.id + '"><h3>' + (n.pinned ? '<span class="tag">置顶</span> ' : '') + (summaryOnly ? '<a href="news.html#news-' + n.id + '">' + esc(n.title) + '</a>' : esc(n.title)) + '</h3>'
  + '<p class="meta">' + fmtDay(n.published_at) + (n.created_by ? ' · ' + esc(n.created_by) : '') + '</p>'
  + (n.summary ? '<p>' + esc(n.summary) + '</p>' : '')
  + (!summaryOnly && n.body ? (n.body_html ? '<div class="article-body">' + n.body + '</div>' : '<p>' + esc(n.body) + '</p>') : '')
  + (!summaryOnly && n.wechat_url ? '<p><a href="' + esc(n.wechat_url) + '" target="_blank" rel="noopener noreferrer">在微信公众号阅读原文 →</a></p>' : '')
  + (summaryOnly ? '<p class="more"><a href="news.html#news-' + n.id + '">阅读全文 →</a></p>' : '') + '</article>';
const memberRow = (m) => '<div class="member"><b>' + esc(m.name) + '</b> <span class="meta">' + esc(m.graduation_year) + ' 级</span><br>'
  + (m.faculty ? '<span class="tag">' + esc(m.faculty) + '</span>' : '')
  + (m.city ? '<span class="tag">' + esc(m.city) + '</span>' : '') + '</div>';

/* 校友名字备注：正文里出现已注册校友的名字时，在后面补“（年份-院系）”。
   只用公开名录（/api/directory）的数据：只有公开了院系的会员（name_faculty_city）
   才有院系可注；只公开姓名+年份的会员不注；不公开的会员不出现。
   名录页本身已显示年份院系，不重复标注；每名字每页只注第一次。
   新闻正文是 JS 加载的，1.2 秒后再扫一遍。 */
var alumSeen = {};
function annotateAlumni(map, scope) {
  var names = Object.keys(map);
  if (!names.length) return;
  var walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode: function (node) {
      var p = node.parentElement;
      if (!p) return NodeFilter.FILTER_REJECT;
      var tag = p.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT' || tag === 'OPTION') return NodeFilter.FILTER_REJECT;
      if (p.closest('#admin, .admin, #email-admin-bar, .photo-grid, .lightbox')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  var nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  nodes.forEach(function (origNode) {
    var node = origNode;
    names.forEach(function (name) {
      if (alumSeen[name]) return;
      var text = node.nodeValue;
      var idx = text.indexOf(name);
      if (idx === -1) return;
      var after = text.slice(idx + name.length);
      if (after.charAt(0) === '（' || after.charAt(0) === '(') { alumSeen[name] = true; return; }
      alumSeen[name] = true;
      var rest = node.splitText(idx + name.length);
      var span = document.createElement('span');
      span.className = 'alum-note';
      span.textContent = '（' + map[name] + '）';
      node.parentNode.insertBefore(span, rest);
      node = rest;
    });
  });
}
document.addEventListener('DOMContentLoaded', function () {
  if (document.querySelector('#directory-list')) return;
  var scope = document.querySelector('main');
  if (!scope) return;
  fetch('/api/directory').then(function (r) { return r.json(); }).then(function (d) {
    if (!d.ok || !d.members || !d.members.length) return;
    var map = {};
    d.members.forEach(function (m) {
      if (m.name && m.graduation_year && m.faculty) map[m.name] = m.graduation_year + '-' + m.faculty;
    });
    annotateAlumni(map, scope);
    setTimeout(function () { annotateAlumni(map, scope); }, 1200);
  }).catch(function () { /* 取不到名录时不标注 */ });
});

/* 关于页照片墙：点小图看大图（灯箱），点空白处 / × / Esc 关闭，← → 切换。 */
document.addEventListener('DOMContentLoaded', function () {
  var imgs = document.querySelectorAll('.photo-grid img');
  if (!imgs.length) return;
  var box = document.createElement('div');
  box.className = 'lightbox';
  box.innerHTML = '<button class="lb-close" aria-label="关闭">×</button><button class="lb-prev" aria-label="上一张">‹</button><img alt=""><button class="lb-next" aria-label="下一张">›</button><p class="lb-cap"></p>';
  document.body.appendChild(box);
  var lbImg = box.querySelector('img');
  var lbCap = box.querySelector('.lb-cap');
  var idx = 0;
  var show = function (i) {
    idx = (i + imgs.length) % imgs.length;
    lbImg.src = imgs[idx].src;
    lbImg.alt = imgs[idx].alt || '';
    var fig = imgs[idx].closest('figure');
    var cap = fig ? fig.querySelector('figcaption') : null;
    lbCap.textContent = cap ? cap.textContent : '';
    box.classList.add('open');
    document.body.style.overflow = 'hidden';
  };
  var close = function () { box.classList.remove('open'); document.body.style.overflow = ''; };
  imgs.forEach(function (im, i) { im.addEventListener('click', function () { show(i); }); });
  box.querySelector('.lb-close').addEventListener('click', close);
  box.querySelector('.lb-prev').addEventListener('click', function (e) { e.stopPropagation(); show(idx - 1); });
  box.querySelector('.lb-next').addEventListener('click', function (e) { e.stopPropagation(); show(idx + 1); });
  box.addEventListener('click', function (e) { if (e.target === box || e.target === lbImg) close(); });
  document.addEventListener('keydown', function (e) {
    if (!box.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(idx - 1);
    if (e.key === 'ArrowRight') show(idx + 1);
  });
});
