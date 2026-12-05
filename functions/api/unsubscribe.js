// GET /api/unsubscribe?token=xxx — 退订群发邮件（收件人点邮件底部的退订链接）
// 根据 members.unsubscribe_token 找到会员，把 email_opt_in 置 0，
// 以后群发不再发给该会员。token 本身保留，方便以后理事核查。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestGet(context) {
  const { env } = context;
  const url = new URL(context.request.url);
  const token = (url.searchParams.get('token') || '').trim();
  if (!token) return json({ ok: false, error: '退订链接无效：缺少 token。请使用邮件底部的退订链接，或联系理事会。' }, 400);

  try {
    const result = await env.DB.prepare(
      `UPDATE members SET email_opt_in = 0, updated_at = datetime('now')
       WHERE unsubscribe_token = ? AND email_opt_in = 1`
    ).bind(token).run();
    if (!result.success) return json({ ok: false, error: '退订失败，请稍后再试' }, 500);
    if (result.meta.changes === 0) {
      // token 不存在，或该会员已经退订过
      const exists = await env.DB.prepare(
        `SELECT id FROM members WHERE unsubscribe_token = ? LIMIT 1`
      ).bind(token).first();
      if (!exists) return json({ ok: false, error: '退订链接无效：找不到对应的会员。请使用邮件底部的退订链接，或联系理事会。' }, 404);
      return json({ ok: true, message: '你已经退订过了，以后不会再收到校友会的群发邮件。' });
    }
    return json({ ok: true, message: '已退订，以后不会再收到校友会的群发邮件。想重新订阅请联系理事会。' });
  } catch (e) {
    if (String(e && e.message || '').includes('no such column')) {
      return json({ ok: false, error: '数据库还没升级，退订暂不可用，请联系理事会。' }, 500);
    }
    return json({ ok: false, error: '退订失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return json({ ok: false, error: '仅支持 GET' }, 405);
  }
  return onRequestGet(context);
}
