// GET /api/admin/businesses — 校友企业登记列表（理事用，含待审核/已发布/已拒绝）
// 需要请求头 X-Admin-Token。表还没建时返回空数组。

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
    const { results } = await env.DB.prepare(
      `SELECT *
       FROM businesses WHERE deleted_at IS NULL
       ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, created_at DESC, id DESC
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

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
