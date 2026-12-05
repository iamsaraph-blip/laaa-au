// GET /api/admin/members — 全部会员列表（理事管理会员用）
// 返回全部会员（含待审核、已通过、已拒绝），按申请时间倒序，最多 500 条。
// 含邮箱、微信等全部信息，仅理事可见，绝不对外公开。
// 不返回 unsubscribe_token（退订密钥不需要展示）。
// ?status=pending|approved|rejected 可按状态筛选；不传则全部。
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
    const url = new URL(context.request.url);
    const status = url.searchParams.get('status');
    const where = ['pending', 'approved', 'rejected'].includes(status)
      ? 'WHERE status = ?' : '';
    const stmt = env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, wechat, email,
              visibility, status, note, reviewed_by, reviewed_at,
              email_opt_in, created_at, updated_at
       FROM members ${where} ORDER BY created_at DESC, id DESC LIMIT 500`
    );
    const { results } = await (where ? stmt.bind(status) : stmt).all();
    return json({ ok: true, members: results || [] });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试', members: [] }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
