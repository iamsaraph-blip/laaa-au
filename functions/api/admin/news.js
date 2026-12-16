// GET /api/admin/news — 全部新闻列表（理事管理文章用，含草稿/已下架）
// 返回全部新闻（不只是已发布的），按创建时间倒序，最多 200 条。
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

async function ensurePinned(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(news)').all();
  if (!(results || []).some((c) => c.name === 'pinned')) {
    await env.DB.prepare('ALTER TABLE news ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0').run();
  }
}

export async function onRequestGet(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);
  try {
    await ensurePinned(env);
    const { results } = await env.DB.prepare(
      `SELECT id, title, summary, body, body_html, status, published_at, created_by, wechat_article_id, wechat_url, pinned
       FROM news WHERE deleted_at IS NULL ORDER BY created_at DESC, id DESC LIMIT 200`
    ).all();
    return json({ ok: true, news: results || [] });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试', news: [] }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
