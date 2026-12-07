// POST /api/admin/update-member — 编辑会员资料（理事用）
// Body (JSON): { id, name, graduation_year, faculty, city, wechat?, email,
//   visibility?, status?, note? }
//   visibility: 'name_year' | 'name_faculty_city' | 'private'
//   status: 'pending' | 'approved' | 'rejected'
//   只改传了的字段思路太绕，这里要求必填项一次传全（管理页编辑表单会填好）。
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

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }

  const id = Number(body.id);
  const name = String(body.name || '').trim();
  const faculty = String(body.faculty || '').trim();
  const city = String(body.city || '').trim();
  const wechat = String(body.wechat || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const note = String(body.note || '').trim();
  const graduation_year = Number(body.graduation_year);
  const visibility = ['name_year', 'name_faculty_city', 'private'].includes(body.visibility)
    ? body.visibility : 'name_year';
  const status = ['pending', 'approved', 'rejected'].includes(body.status) ? body.status : null;

  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少会员编号' }, 400);
  if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
  if (!Number.isInteger(graduation_year) || graduation_year < 1949 || graduation_year > 2030) {
    return json({ ok: false, error: '请填写有效的入学年份（1949–2030）' }, 400);
  }
  if (!faculty || faculty.length > 100) return json({ ok: false, error: '请填写院系' }, 400);
  if (!city || city.length > 100) return json({ ok: false, error: '请填写所在城市' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: '请填写有效的邮箱' }, 400);
  if (!status) return json({ ok: false, error: '状态不对' }, 400);

  try {
    const result = await env.DB.prepare(
      `UPDATE members SET name = ?, graduation_year = ?, faculty = ?, city = ?,
       wechat = ?, email = ?, visibility = ?, status = ?, note = ?,
       updated_at = datetime('now') WHERE id = ?`
    ).bind(name, graduation_year, faculty, city, wechat || null, email, visibility, status, note || null, id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该会员不存在' }, 404);
    }
    return json({ ok: true, message: '已保存' });
  } catch {
    return json({ ok: false, error: '保存失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
