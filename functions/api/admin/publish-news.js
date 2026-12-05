// POST /api/admin/publish-news — 发布新闻（理事用）
// Body (JSON): { title, summary?, body?, created_by }
// 需要请求头 X-Admin-Token。发布后立即出现在网站新闻列表中。
// 草稿功能二期再加；一期发布即公开，发布前请确认内容无误。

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

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }

  const title = String(body.title || '').trim();
  const summary = String(body.summary || '').trim();
  const newsBody = String(body.body || '').trim();
  const created_by = String(body.created_by || '').trim();
  if (!title || title.length > 200) return json({ ok: false, error: '请填写标题' }, 400);
  if (!created_by) return json({ ok: false, error: '请填写发布人姓名' }, 400);

  try {
    const result = await env.DB.prepare(
      `INSERT INTO news (title, summary, body, status, published_at, created_by)
       VALUES (?, ?, ?, 'published', datetime('now'), ?)`
    ).bind(title, summary || null, newsBody || null, created_by).run();
    if (!result.success) return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
    return json({ ok: true, message: '新闻已发布' });
  } catch (e) {
    return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
