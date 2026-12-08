// GET /api/admin/pending — 待审核入会申请列表（理事用）
// 需要请求头 X-Admin-Token，与 Dashboard 里设的 ADMIN_TOKEN 一致。
// 理事们共用这个密钥；谁审核的，写进 members.reviewed_by 留痕。
// 二期再改成每人独立账号登录。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function checkAdmin(env, request) {
  if (!env.ADMIN_TOKEN) return '未配置 ADMIN_TOKEN，请先在 Dashboard > Pages > Settings > Variables and Secrets 里设置。';
  const token = request.headers.get('X-Admin-Token') || '';
  if (token !== env.ADMIN_TOKEN) return '管理员密钥不正确';
  return null;
}

export async function onRequestGet(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, wechat, email, visibility, note, created_at
       FROM members WHERE status = 'pending' AND deleted_at IS NULL ORDER BY created_at ASC LIMIT 200`
    ).all();
    return json({ ok: true, members: results || [] });
  } catch (e) {
    return json({ ok: false, error: '加载失败，请稍后再试', members: [] }, 500);
  }
}
