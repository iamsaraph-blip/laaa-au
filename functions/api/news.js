// GET /api/news — 新闻列表（只返回已发布的）
// 没有已发布新闻时返回空数组，前端显示空状态，不要编造新闻。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestGet(context) {
  const { env } = context;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, title, summary, body, published_at, created_by
       FROM news
       WHERE status = 'published'
       ORDER BY published_at DESC, id DESC
       LIMIT 50`
    ).all();
    return json({ ok: true, news: results || [] });
  } catch (e) {
    // TEMP DIAGNOSTIC ONLY - redeploy trigger 15:30 — added 2026-12-05 to find why /api/news is 500.
    // Remove after diagnosis: return only the generic message again.
    return json({ ok: false, error: '新闻加载失败，请稍后再试', news: [], diag: String(e && e.message || e), hasDB: !!env.DB }, 500);
  }
}
