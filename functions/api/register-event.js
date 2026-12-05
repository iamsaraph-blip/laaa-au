// POST /api/register-event — 活动报名提交
// Body (JSON): { event_id, name, email, wechat?, guests?, note? }
// 只允许报已发布（published）的活动；报名截止后拒绝；
// 有人数上限且已满时拒绝。本网站不收费，不做支付。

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

  const event_id = Number(body.event_id);
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim().toLowerCase();
  const wechat = String(body.wechat || '').trim();
  const note = String(body.note || '').trim();
  const guests = Number(body.guests || 0);

  if (!Number.isInteger(event_id) || event_id <= 0) return json({ ok: false, error: '请选择活动' }, 400);
  if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ ok: false, error: '请填写有效的邮箱' }, 400);
  if (!Number.isInteger(guests) || guests < 0 || guests > 10) return json({ ok: false, error: '随行人数请填 0–10' }, 400);

  try {
    const event = await env.DB.prepare(
      'SELECT id, capacity, registration_deadline FROM events WHERE id = ? AND status = ?'
    ).bind(event_id, 'published').first();
    if (!event) return json({ ok: false, error: '该活动不存在或未开放报名' }, 404);

    if (event.registration_deadline && new Date(event.registration_deadline).getTime() < Date.now()) {
      return json({ ok: false, error: '该活动报名已截止' }, 400);
    }

    if (event.capacity != null) {
      const count = await env.DB.prepare(
        'SELECT COUNT(*) AS n, COALESCE(SUM(guests), 0) AS g FROM event_registrations WHERE event_id = ?'
      ).bind(event_id).first();
      const total = (count?.n || 0) + (count?.g || 0);
      if (total + 1 + guests > event.capacity) {
        return json({ ok: false, error: '该活动名额已满' }, 400);
      }
    }

    const result = await env.DB.prepare(
      `INSERT INTO event_registrations (event_id, name, email, wechat, guests, note)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(event_id, name, email, wechat || null, guests, note || null).run();

    if (!result.success) return json({ ok: false, error: '报名失败，请稍后再试' }, 500);
    return json({ ok: true, message: '报名成功。如活动有变动，理事会通过你留下的邮箱联系你。' });
  } catch (e) {
    return json({ ok: false, error: '报名失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json({ ok: false, error: '仅支持 POST' }, 405);
  }
  return onRequestPost(context);
}
