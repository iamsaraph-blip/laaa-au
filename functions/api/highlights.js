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
      `SELECT *
       FROM highlights
       WHERE status = 'published' AND deleted_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT 100`
    ).all();
    const highlights = (results || []).map((h) => {
      let keys = [];
      try { keys = JSON.parse(h.image_keys || '[]'); } catch { keys = []; }
      if (!keys.length && h.image_key) keys = [h.image_key];
      const { image_keys, ...rest } = h;
      return { ...rest, image_urls: keys.map((k) => '/media/' + k) };
    });
    return json({ ok: true, highlights });
  } catch {
    return json({ ok: true, highlights: [] });
  }
}
