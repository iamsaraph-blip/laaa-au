// GET /api/admin/email-recipients — 群发前的预计收件人数（理事用）
// Query: ?city=Melbourne&graduation_year=2005（都可不填 = 全部）
// 需要请求头 X-Admin-Token。只返回人数和剩余额度，不返回邮箱列表。
// 计数口径：status='approved' 且 email_opt_in=1 的会员。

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

const DAILY_LIMIT = 100;
const MONTHLY_LIMIT = 3000;

export async function onRequestGet(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  const url = new URL(context.request.url);
  const city = (url.searchParams.get('city') || '').trim();
  const year = Number(url.searchParams.get('graduation_year') || '');
  const hasYear = Number.isInteger(year) && year >= 1949 && year <= 2030;

  let where = `status = 'approved' AND email_opt_in = 1 AND deleted_at IS NULL`;
  const binds = [];
  if (city) { where += ` AND city = ?`; binds.push(city); }
  if (hasYear) { where += ` AND graduation_year = ?`; binds.push(year); }

  try {
    const countRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM members WHERE ${where}`
    ).bind(...binds).first();
    const todayRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM email_sends WHERE status = 'sent' AND date(sent_at) = date('now')`
    ).first();
    const monthRow = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM email_sends WHERE status = 'sent' AND date(sent_at) >= date('now', 'start of month')`
    ).first();
    const sentToday = (todayRow && todayRow.n) || 0;
    const sentThisMonth = (monthRow && monthRow.n) || 0;
    return json({
      ok: true,
      count: (countRow && countRow.n) || 0,
      sent_today: sentToday,
      remaining_today: Math.max(0, DAILY_LIMIT - sentToday),
      sent_this_month: sentThisMonth,
      remaining_this_month: Math.max(0, MONTHLY_LIMIT - sentThisMonth),
      daily_limit: DAILY_LIMIT,
      monthly_limit: MONTHLY_LIMIT,
    });
  } catch (e) {
    if (String(e && e.message || '').includes('no such column')) {
      return json({ ok: false, error: '数据库还没升级：请先在 D1 Console 里执行 schema.sql 文末的迁移（给 members 加 email_opt_in 列），再回来查人数。' }, 500);
    }
    return json({ ok: false, error: '查询失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return json({ ok: false, error: '仅支持 GET' }, 405);
  }
  return onRequestGet(context);
}
