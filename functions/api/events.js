// GET /api/events — 活动列表（只返回已发布的，按时间升序）
// 没有已发布活动时返回空数组，前端显示空状态，不要编造活动和日期。
// 报名人数用 event_registrations 汇总返回，前端可显示“已报名 X 人”。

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
      `SELECT e.id, e.title, e.description, e.event_date, e.location, e.capacity,
              e.registration_deadline,
              (SELECT COUNT(*) FROM event_registrations r WHERE r.event_id = e.id) AS registered_count,
              (SELECT COALESCE(SUM(r.guests), 0) FROM event_registrations r WHERE r.event_id = e.id) AS guest_count
       FROM events e
       WHERE e.status = 'published'
       ORDER BY e.event_date ASC
       LIMIT 50`
    ).all();
    return json({ ok: true, events: results || [] });
  } catch (e) {
    return json({ ok: false, error: '活动加载失败，请稍后再试', events: [] }, 500);
  }
}
