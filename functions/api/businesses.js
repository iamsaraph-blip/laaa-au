// GET /api/businesses — 校友企业名录已发布列表（公开）
// 表还没建（没人登记过）时返回空数组。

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
       FROM businesses
       WHERE status = 'published' AND deleted_at IS NULL
       ORDER BY business_name ASC
       LIMIT 200`
    ).all();
    const businesses = (results || []).map((b) => {
      let keys = [];
      try { keys = JSON.parse(b.image_keys || '[]'); } catch { keys = []; }
      const { image_keys, ...rest } = b;
      return { ...rest, image_urls: keys.map((k) => '/media/' + k) };
    });
    return json({ ok: true, businesses });
  } catch {
    return json({ ok: true, businesses: [] });
  }
}
