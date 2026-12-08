// GET /api/admin/members — 全部会员列表（理事管理会员用）
// 返回全部会员（含待审核、已通过、已拒绝），按申请时间倒序，最多 500 条。
// 含邮箱、微信等全部信息，仅理事可见，绝不对外公开。
// 不返回 unsubscribe_token（退订密钥不需要展示）。
// 筛选参数（可多条件组合，全部是“并且”关系）：
//   ?status=pending|approved|rejected 按审核状态筛选；不传则全部。
//   ?name= 姓名模糊匹配（包含即可）；?city= 城市精确匹配（下拉选择）；
//   ?faculty= 院系/专业模糊匹配；?grad_year=2025 入学年份精确匹配（4 位数字）。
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
    const name = (url.searchParams.get('name') || '').trim();
    const city = (url.searchParams.get('city') || '').trim();
    const faculty = (url.searchParams.get('faculty') || '').trim();
    const gradYearRaw = (url.searchParams.get('grad_year') || '').trim();
    const gradYear = /^\d{4}$/.test(gradYearRaw) ? Number(gradYearRaw) : null;
    // 多条件组合检索：每个填了的条件都是 AND；模糊匹配转义 % _ \，防通配符注入
    const like = (s) => '%' + s.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
    const conds = ['deleted_at IS NULL'];
    const params = [];
    if (['pending', 'approved', 'rejected'].includes(status)) { conds.push('status = ?'); params.push(status); }
    if (name) { conds.push("name LIKE ? ESCAPE '\\'"); params.push(like(name)); }
    if (city) { conds.push('city = ?'); params.push(city); }
    if (faculty) { conds.push("faculty LIKE ? ESCAPE '\\'"); params.push(like(faculty)); }
    if (gradYear !== null) { conds.push('graduation_year = ?'); params.push(gradYear); }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const stmt = env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, wechat, email,
              visibility, status, note, reviewed_by, reviewed_at,
              email_opt_in, created_at, updated_at
       FROM members ${where} ORDER BY created_at DESC, id DESC LIMIT 500`
    );
    const { results } = await (params.length ? stmt.bind(...params) : stmt).all();
    return json({ ok: true, members: results || [] });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试', members: [] }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') return json({ ok: false, error: '仅支持 GET' }, 405);
  return onRequestGet(context);
}
