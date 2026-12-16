// GET /api/admin/trash — 回收站列表（理事用）
// 返回已删除（deleted_at 非空）的会员、新闻、校友华彩投稿、企业登记，
// 按删除时间倒序。会员含全部信息（编辑恢复用），新闻含正文（编辑恢复用）。
// highlights / businesses 表还没建时对应列表为空。需要 X-Admin-Token。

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
    let highlights = [];
    try {
      const r = await env.DB.prepare(
        `SELECT id, name, title, status, created_at, deleted_at
         FROM highlights WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC, id DESC LIMIT 200`
      ).all();
      highlights = r.results || [];
    } catch { /* 表还没建 */ }
    let businesses = [];
    try {
      const r = await env.DB.prepare(
        `SELECT id, member_name, business_name, status, created_at, deleted_at
         FROM businesses WHERE deleted_at IS NOT NULL
         ORDER BY deleted_at DESC, id DESC LIMIT 200`
      ).all();
      businesses = r.results || [];
    } catch { /* 表还没建 */ }
    return json({
      ok: true,
      members: members.results || [],
      news: news.results || [],
      highlights,
      businesses,
    });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试', members: [], news: [] }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
