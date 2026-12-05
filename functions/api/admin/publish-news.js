// POST /api/admin/publish-news — 发布新闻（理事用）
// Body (JSON): { title, summary?, body?, body_html?, created_by }
//   body_html=1 表示 body 是编辑器产出的 HTML（入库前先过白名单清洗）；
//   不传或 0 表示纯文本，按老样子存。
// 需要请求头 X-Admin-Token。发布后立即出现在网站新闻列表中。
// 注意：下面 sanitizeHtml 与 functions/api/admin/sync-wechat.js、
// update-news.js 里的同名函数保持一致，改一处要同步改另外两处。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function checkAdmin(env, request) {
  if (!env.ADMIN_TOKEN) return '未配置 ADMIN_TOKEN，请先在 Dashboard 里设置。';
  if ((request.headers.get('X-Admin-Token') || '') !== env.ADMIN_TOKEN) return '管理员密钥不正确';
  return null;
}

const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h1', 'h2', 'h3', 'h4',
  'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'span', 'section', 'div',
]);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|form|video|audio|link|meta|title|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>|<(script|style|iframe|object|embed|form|video|audio|link|meta|title|noscript)\b[^>]*\/?>/gi;

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function sanitizeHtml(html) {
  let out = String(html || '');
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(DROP_WITH_CONTENT, '');
  out = out.replace(/<img\b([^>]*)>/gi, (m, attrs) => {
    const ds = attrs.match(/data-src\s*=\s*"([^"]+)"/i);
    const s = attrs.match(/\ssrc\s*=\s*"([^"]+)"/i);
    const real = (ds && ds[1]) || (s && s[1]) || '';
    const alt = attrs.match(/\salt\s*=\s*"([^"]*)"/i);
    if (!/^https:\/\//i.test(real) && !real.startsWith('/media/')) return '';
    return '<img src="' + escAttr(real) + '"' + (alt ? ' alt="' + escAttr(alt[1]) + '"' : '') + '>';
  });
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, tag, attrs) => {
    const t = tag.toLowerCase();
    const closing = m.startsWith('</');
    if (!ALLOWED_TAGS.has(t)) return '';
    if (closing) return '</' + t + '>';
    if (t === 'a') {
      const href = attrs.match(/href\s*=\s*"([^"]+)"/i);
      if (!href || !/^https?:\/\//i.test(href[1])) return '<a>';
      return '<a href="' + escAttr(href[1]) + '" target="_blank" rel="noopener noreferrer">';
    }
    if (t === 'img') return m;
    if (t === 'br') return '<br>';
    return '<' + t + '>';
  });
  if (out.length > 500000) out = out.slice(0, 500000);
  return out;
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }

  const title = String(body.title || '').trim();
  const summary = String(body.summary || '').trim();
  const rawBody = String(body.body || '');
  const created_by = String(body.created_by || '').trim();
  const isHtml = body.body_html === 1 || body.body_html === true;
  if (!title || title.length > 200) return json({ ok: false, error: '请填写标题' }, 400);
  if (!created_by) return json({ ok: false, error: '请填写发布人姓名' }, 400);

  const cleanBody = isHtml ? sanitizeHtml(rawBody) : rawBody.trim();
  try {
    const result = await env.DB.prepare(
      `INSERT INTO news (title, summary, body, body_html, status, published_at, created_by)
       VALUES (?, ?, ?, ?, 'published', datetime('now'), ?)`
    ).bind(title, summary || null, cleanBody || null, isHtml ? 1 : 0, created_by).run();
    if (!result.success) return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
    return json({ ok: true, message: '新闻已发布', id: result.meta.last_row_id });
  } catch {
    return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
