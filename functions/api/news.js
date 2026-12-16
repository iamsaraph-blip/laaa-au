// GET /api/news — 新闻列表（只返回已发布的，置顶的排最前）
// 没有已发布新闻时返回空数组，前端显示空状态，不要编造新闻。
// pinned 列不存在时自动加（懒迁移；ensurePinned 在 admin/news.js、
// admin/pin-news.js 各有一份，改时同步）。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function ensurePinned(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(news)').all();
  if (!(results || []).some((c) => c.name === 'pinned')) {
    await env.DB.prepare('ALTER TABLE news ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0').run();
  }
}

export async function onRequestGet(context) {
  const { env } = context;
  try {
    await ensurePinned(env);
    const { results } = await env.DB.prepare(
      `SELECT id, title, summary, body, body_html, wechat_url, published_at, created_by, pinned
       FROM news
       WHERE status = 'published' AND deleted_at IS NULL
       ORDER BY pinned DESC, published_at DESC, id DESC
       LIMIT 50`
    ).all();
    return json({ ok: true, news: results || [] });
  } catch (e) {
    return json({ ok: false, error: '新闻加载失败，请稍后再试', news: [] }, 500);
  }
}
