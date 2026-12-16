// /api/member-self — 会员自助查看/修改自己的资料
// GET ?token=xxx：返回本人资料。POST { token, name, graduation_year, faculty,
//   city, wechat, email, visibility, email_opt_in }：保存修改。
// token 是 request-edit-link.js 发的 HMAC 签名链接（30 分钟有效），
// 签名密钥用 ADMIN_TOKEN。只能改自己的资料，不能改审核状态。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function b64urlDecode(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - s.length % 4) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

async function verifyToken(env, token) {
  if (!env.ADMIN_TOKEN || !token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  try {
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(env.ADMIN_TOKEN),
      { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify(
      'HMAC', key, b64urlDecode(sig), new TextEncoder().encode(payload));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(b64urlDecode(payload)));
    if (!data.mid || !data.exp || Date.now() > data.exp) return null;
    return data.mid;
  } catch {
    return null;
  }
}

export async function onRequest(context) {
  const { env, request } = context;
  try {
    if (request.method === 'GET') {
      const token = new URL(request.url).searchParams.get('token') || '';
      const mid = await verifyToken(env, token);
      if (!mid) return json({ ok: false, error: '链接无效或已过期，请重新申请修改链接。' }, 401);
      const m = await env.DB.prepare(
        `SELECT id, name, graduation_year, faculty, city, wechat, email,
                visibility, email_opt_in
         FROM members WHERE id = ? AND status = 'approved' AND deleted_at IS NULL`
      ).bind(mid).first();
      if (!m) return json({ ok: false, error: '找不到会员资料，请联系理事会。' }, 404);
      return json({ ok: true, member: m });
    }

    if (request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }
      const mid = await verifyToken(env, String(body.token || ''));
      if (!mid) return json({ ok: false, error: '链接无效或已过期，请重新申请修改链接。' }, 401);

      const name = String(body.name || '').trim();
      const faculty = String(body.faculty || '').trim();
      const city = String(body.city || '').trim();
      const wechat = String(body.wechat || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const graduationYear = Number(body.graduation_year);
      const visibility = ['name_year', 'name_faculty_city', 'private'].includes(body.visibility)
        ? body.visibility : 'name_faculty_city';
      const emailOptIn = body.email_opt_in ? 1 : 0;

      if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
      if (!Number.isInteger(graduationYear) || graduationYear < 1949 || graduationYear > 2030) {
        return json({ ok: false, error: '请填写有效的入学年份（1949–2030）' }, 400);
      }
      if (!faculty || faculty.length > 100) return json({ ok: false, error: '请填写院系' }, 400);
      if (!city || city.length > 100) return json({ ok: false, error: '请填写所在城市' }, 400);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: '请填写有效的邮箱' }, 400);

      const result = await env.DB.prepare(
        `UPDATE members SET name = ?, graduation_year = ?, faculty = ?, city = ?,
         wechat = ?, email = ?, visibility = ?, email_opt_in = ?,
         updated_at = datetime('now')
         WHERE id = ? AND status = 'approved' AND deleted_at IS NULL`
      ).bind(name, graduationYear, faculty, city, wechat || null, email,
        visibility, emailOptIn, mid).run();
      if (!result.success || result.meta.changes === 0) {
        return json({ ok: false, error: '保存失败，请联系理事会。' }, 404);
      }
      return json({ ok: true, message: '资料已保存' });
    }

    return json({ ok: false, error: '仅支持 GET / POST' }, 405);
  } catch {
    return json({ ok: false, error: '操作失败，请稍后再试' }, 500);
  }
}
