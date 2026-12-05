// POST /api/admin/update-news — 编辑已发布的新闻（理事用）
// Body (JSON): { id, title, summary?, body?, body_html?, status? }
//   status 可选 'draft'（下架，不对外显示）或 'published'（重新上架）；
//   不传 status 则保持原状态。body_html=1 时正文按 HTML 清洗后存。
// 需要请求头 X-Admin-Token。
// 注意：下面 sanitizeHtml 与 publish-news.js、sync-wechat.js 里的同名函数
// 保持一致，改一处要同步改另外两处。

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

  const id = Number(body.id);
  const title = String(body.title || '').trim();
  const summary = String(body.summary || '').trim();
  const rawBody = String(body.body || '');
  const isHtml = body.body_html === 1 || body.body_html === true;
  const status = body.status === 'draft' ? 'draft' : body.status === 'published' ? 'published' : null;
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少新闻编号' }, 400);
  if (!title || title.length > 200) return json({ ok: false, error: '请填写标题' }, 400);

  const cleanBody = isHtml ? sanitizeHtml(rawBody) : rawBody.trim();
  try {
    const result = await env.DB.prepare(
      `UPDATE news SET title = ?, summary = ?, body = ?, body_html = ?,
       ${status ? 'status = ?, ' : ''}updated_at = datetime('now') WHERE id = ?`
    ).bind(
      title, summary || null, cleanBody || null, isHtml ? 1 : 0,
      ...(status ? [status] : []), id
    ).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该新闻不存在' }, 404);
    }
    return json({ ok: true, message: '已保存' });
  } catch {
    return json({ ok: false, error: '保存失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
