// GET /api/admin/trash — 回收站列表（理事用）
// 返回已删除（deleted_at 非空）的会员和新闻，按删除时间倒序。
// 会员含全部信息（编辑恢复用），新闻含正文（编辑恢复用）。
// 需要请求头 X-Admin-Token。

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

export async function onRequestGet(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);
  try {
    const members = await env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, wechat, email,
              visibility, status, note, reviewed_by, reviewed_at,
              email_opt_in, created_at, updated_at, deleted_at
       FROM members WHERE deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id DESC LIMIT 500`
    ).all();
    const news = await env.DB.prepare(
      `SELECT id, title, summary, body, body_html, status, published_at,
              created_by, wechat_article_id, wechat_url, created_at, deleted_at
       FROM news WHERE deleted_at IS NOT NULL
       ORDER BY deleted_at DESC, id DESC LIMIT 200`
    ).all();
    return json({ ok: true, members: members.results || [], news: news.results || [] });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试', members: [], news: [] }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
