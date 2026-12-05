// POST /api/apply — 入会申请提交（校友自助注册）
// Body (JSON): { name, graduation_year, faculty, city, wechat?, email, visibility, note?, email_opt_in? }
// email_opt_in: 1 同意接收校友会群发邮件（默认 1）/ 0 不同意；同时生成 unsubscribe_token。
// visibility: 'name_year' | 'name_faculty_city' | 'private'
// 成功后写入 members，status = 'pending'，等待理事审核；不直接公开。
// 不收费，不做支付。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestPost(context) {
  const { env } = context;
  let body;
  try {
    body = await context.request.json();
  } catch {
    return json({ ok: false, error: '请求体不是有效的 JSON' }, 400);
  }

  const name = String(body.name || '').trim();
  const faculty = String(body.faculty || '').trim();
  const city = String(body.city || '').trim();
  const wechat = String(body.wechat || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const email_opt_in = body.email_opt_in === 0 || body.email_opt_in === false ? 0 : 1;
  // 退订 token：Web Crypto 的 randomUUID，不可用时退回随机十六进制
  const unsubscribe_token = (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const note = String(body.note || '').trim();
  const graduation_year = Number(body.graduation_year);
  const visibility = ['name_year', 'name_faculty_city', 'private'].includes(body.visibility)
    ? body.visibility
    : 'name_year';

  if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
  if (!Number.isInteger(graduation_year) || graduation_year < 1949 || graduation_year > 2030) {
    return json({ ok: false, error: '请填写有效的毕业年份（1949–2030）' }, 400);
  }
  if (!faculty || faculty.length > 100) return json({ ok: false, error: '请填写院系' }, 400);
  if (!city || city.length > 100) return json({ ok: false, error: '请填写所在城市' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: '请填写有效的邮箱' }, 400);
  if (wechat.length > 100) return json({ ok: false, error: '微信号过长' }, 400);

  try {
    const result = await env.DB.prepare(
      `INSERT INTO members (name, graduation_year, faculty, city, wechat, email, visibility, status, note, email_opt_in, unsubscribe_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`
    ).bind(name, graduation_year, faculty, city, wechat || null, email, visibility, note || null, email_opt_in, unsubscribe_token).run();

    if (!result.success) return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
    return json({ ok: true, message: '申请已提交，等待理事审核。审核通过后，如你选择公开，才会出现在会员名录中。' });
  } catch (e) {
    // 兼容还没跑迁移的老库（没有 email_opt_in 列）：去掉新列再试一次。
    // 已跑迁移的库不会走到这里。
    if (String(e && e.message || '').includes('no such column')) {
      try {
        const retry = await env.DB.prepare(
          `INSERT INTO members (name, graduation_year, faculty, city, wechat, email, visibility, status, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
        ).bind(name, graduation_year, faculty, city, wechat || null, email, visibility, note || null).run();
        if (!retry.success) return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
        return json({ ok: true, message: '申请已提交，等待理事审核。审核通过后，如你选择公开，才会出现在会员名录中。' });
      } catch {
        return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
      }
    }
    return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json({ ok: false, error: '仅支持 POST' }, 405);
  }
  return onRequestPost(context);
}
