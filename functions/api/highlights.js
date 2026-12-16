// GET /api/highlights — 校友华彩已发布投稿列表（公开）
// 表还没建（没人投稿过）时返回空数组。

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
      `SELECT id, name, graduation_year, faculty, title, body, image_key, created_at
       FROM highlights
       WHERE status = 'published' AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT 100`
    ).all();
    const highlights = (results || []).map((h) => ({
      ...h,
      image_url: h.image_key ? '/media/' + h.image_key : null,
    }));
    return json({ ok: true, highlights });
  } catch {
    return json({ ok: true, highlights: [] });
  }
}
