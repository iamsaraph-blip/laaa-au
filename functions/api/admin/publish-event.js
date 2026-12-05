// POST /api/admin/publish-event — 发布活动（理事用）
// Body (JSON): { title, description?, event_date, location?, capacity?, registration_deadline?, created_by }
// event_date / registration_deadline 用 ISO 8601，例如 2027-02-20T10:00:00+11:00
// （墨尔本时间，前端管理区用 datetime-local 输入，后端按原样存入）。
// 需要请求头 X-Admin-Token。发布后立即出现在网站活动列表中。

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

  const title = String(body.title || '').trim();
  const description = String(body.description || '').trim();
  const event_date = String(body.event_date || '').trim();
  const location = String(body.location || '').trim();
  const registration_deadline = String(body.registration_deadline || '').trim();
  const created_by = String(body.created_by || '').trim();
  const capacity = body.capacity === '' || body.capacity == null ? null : Number(body.capacity);

  if (!title || title.length > 200) return json({ ok: false, error: '请填写活动标题' }, 400);
  if (!event_date || Number.isNaN(Date.parse(event_date))) return json({ ok: false, error: '请填写有效的活动时间' }, 400);
  if (registration_deadline && Number.isNaN(Date.parse(registration_deadline))) return json({ ok: false, error: '报名截止时间格式不对' }, 400);
  if (capacity !== null && (!Number.isInteger(capacity) || capacity <= 0)) return json({ ok: false, error: '人数上限请填正整数，或留空表示不限' }, 400);
  if (!created_by) return json({ ok: false, error: '请填写发布人姓名' }, 400);

  try {
    const result = await env.DB.prepare(
      `INSERT INTO events (title, description, event_date, location, capacity, registration_deadline, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'published', ?)`
    ).bind(title, description || null, event_date, location || null, capacity, registration_deadline || null, created_by).run();
    if (!result.success) return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
    return json({ ok: true, message: '活动已发布' });
  } catch (e) {
    return json({ ok: false, error: '发布失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
