// POST /api/apply — 入会申请提交（校友自助注册）
// Body (JSON): { name, graduation_year, faculty, city, wechat?, email, visibility, note?, email_opt_in? }
// email_opt_in: 1 同意接收校友会群发邮件（默认 1）/ 0 不同意；同时生成 unsubscribe_token。
// visibility: 固定为 'name_faculty_city'（公开范围选择已取消，校友会需要知道年份和院系）
// 成功后写入 members，status = 'pending'，等待理事审核；不直接公开。
// 不收费，不做支付。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 用 Resend 发一封邮件（send-email.js 和 cron/pending-reminder.js 里也各有一份，保持一致）。
// 返回 { ok, id } 或 { ok: false, error }；调用方只尽力发，不因此报错。
async function sendViaResend(env, to, subject, html, text) {
  const from = (env.EMAIL_FROM || '').trim() || '兰州大学澳大利亚校友会 <info@laaa.au>';
  let r;
  try {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
  } catch (e) {
    return { ok: false, error: '网络错误：' + (e && e.message ? e.message : '无法连接 Resend') };
  }
  let d = null;
  try { d = await r.json(); } catch { /* 非 JSON 响应 */ }
  // Resend 成功时返回 HTTP 200 + { id }（id 在顶层，不在 data 里）
  if (r.ok) return { ok: true, id: (d && (d.id || (d.data && d.data.id))) || null };
  return { ok: false, error: (d && d.error && d.error.message) || (d && d.message) || ('Resend 返回 HTTP ' + r.status) };
}

// 有新的入会申请时，立即给管理员发提醒邮件（收件人见 ADMIN_NOTIFY_EMAIL，默认 luzh.au@gmail.com）。
// 没配 RESEND_API_KEY 或发送失败都不影响申请本身（申请已入库）。
async function notifyNewApplication(env, m) {
  if (!env.RESEND_API_KEY) { console.log('notifyNewApplication: 未配置 RESEND_API_KEY，跳过提醒邮件'); return; }
  const to = (env.ADMIN_NOTIFY_EMAIL || '').trim() || 'luzh.au@gmail.com';
  const subject = '【校友会】新的入会申请：' + m.name + '（' + m.graduation_year + '级，' + m.faculty + '）';
  const lines = [
    '有新的入会申请，请到管理区审核：',
    '',
    '姓名：' + m.name,
    '入学年份：' + m.graduation_year,
    '院系：' + m.faculty,
    '所在城市：' + m.city,
    '微信：' + (m.wechat || '未填'),
    '邮箱：' + m.email,
  ];
  if (m.note) lines.push('备注：' + m.note);
  const text = lines.join('\n') + '\n\n管理区：https://laaa.au/admin.html';
  const html = '<div style="font-family:sans-serif;line-height:1.7;color:#16233a">'
    + lines.filter((l) => l !== '').map((l) => '<p>' + escHtml(l) + '</p>').join('\n')
    + '<p><a href="https://laaa.au/admin.html">去管理区审核</a></p></div>';
  const res = await sendViaResend(env, to, subject, html, text);
  try {
    await env.DB.prepare(
      `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
       VALUES (NULL, ?, ?, ?, ?, ?, datetime('now'))`
    ).bind(m.id || null, to, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error).run();
  } catch { /* 提醒记录写不进不影响申请 */ }
  if (!res.ok) console.log('notifyNewApplication: 提醒邮件发送失败：' + res.error);
}

// 邮件外壳：藏青页眉 + 鎏金线 + 米白底，与网站风格一致（内联样式，邮件客户端通用）。
// 审核通过邮件在 admin/review-member.js 里有一份同样的外壳，改样式时两处同步改。
function emailShell(bodyHtml) {
  return '<div style="background:#faf6ee;padding:24px 12px;font-family:-apple-system,\'PingFang SC\',\'Microsoft YaHei\',sans-serif;">'
    + '<div style="max-width:600px;margin:0 auto;background:#fffdf6;border:1px solid #e5dcc4;border-radius:10px;overflow:hidden;">'
    + '<div style="background:#16365c;color:#faf6ee;padding:18px 24px;">'
    + '<div style="font-family:\'Noto Serif SC\',\'Songti SC\',serif;font-size:18px;letter-spacing:1px;">兰州大学澳大利亚校友会</div>'
    + '<div style="font-size:11px;color:#c8a24a;letter-spacing:2px;margin-top:4px;">LANZHOU UNIVERSITY ALUMNI ASSOCIATION IN AUSTRALIA</div>'
    + '</div><div style="height:3px;background:#c8a24a;"></div>'
    + '<div style="padding:22px 24px;color:#2b2b2b;font-size:15px;line-height:1.85;">' + bodyHtml + '</div>'
    + '</div></div>';
}

// 注册确认邮件：申请提交成功后发给申请人本人（模板文案经 Zhang 2026-12-08 确认）。
function registrationEmail(m) {
  const subject = '【兰州大学澳大利亚校友会】已收到您的入会申请';
  const text = [
    m.name + ' 校友，您好！',
    '',
    '感谢您申请加入兰州大学澳大利亚校友会。我们已收到您的入会申请，信息如下：',
    '',
    '姓名：' + m.name,
    '入学年份：' + m.graduation_year + ' 级',
    '院系：' + m.faculty,
    '所在城市：' + m.city,
    '',
    '理事会审核通过后，您将正式成为校友会会员，姓名、入学年份、院系和所在城市会公布在网站会员名录中。审核结果会通过本邮箱通知您，请留意查收（也请检查垃圾邮件箱）。',
    '',
    '校友会目前不收会费，接受捐赠，活动费用 AA。',
    '',
    '如信息有误或有任何问题，请回复本邮件，或联系 info@laaa.au。',
    '',
    '兰州大学澳大利亚校友会理事会',
    'https://laaa.au',
  ].join('\n');
  const p = (s) => '<p style="margin:0 0 12px;">' + s + '</p>';
  const html = emailShell(
    p(escHtml(m.name) + ' 校友，您好！')
    + p('感谢您申请加入兰州大学澳大利亚校友会。我们已收到您的入会申请，信息如下：')
    + '<div style="background:#faf6ee;border:1px solid #e5dcc4;border-radius:8px;padding:12px 16px;margin:0 0 14px;">'
    + '姓名：' + escHtml(m.name) + '<br>入学年份：' + escHtml(m.graduation_year) + ' 级<br>院系：' + escHtml(m.faculty) + '<br>所在城市：' + escHtml(m.city)
    + '</div>'
    + p('理事会审核通过后，您将正式成为校友会会员，姓名、入学年份、院系和所在城市会公布在网站会员名录中。审核结果会通过本邮箱通知您，请留意查收（也请检查垃圾邮件箱）。')
    + p('校友会目前不收会费，接受捐赠，活动费用 AA。')
    + '<p style="margin:0 0 16px;">如信息有误或有任何问题，请回复本邮件，或联系 <a href="mailto:info@laaa.au" style="color:#16365c;">info@laaa.au</a>。</p>'
    + '<p style="margin:0;">兰州大学澳大利亚校友会理事会<br><a href="https://laaa.au" style="color:#16365c;">laaa.au</a></p>'
  );
  return { subject, html, text };
}

// 给申请人发注册确认邮件。只尽力发：失败不影响申请本身，记录记进 email_sends。
async function sendConfirmation(env, m) {
  if (!env.RESEND_API_KEY) { console.log('sendConfirmation: 未配置 RESEND_API_KEY，跳过确认邮件'); return; }
  const t = registrationEmail(m);
  const res = await sendViaResend(env, m.email, t.subject, t.html, t.text);
  try {
    await env.DB.prepare(
      `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
       VALUES (NULL, ?, ?, ?, ?, ?, datetime('now'))`
    ).bind(m.id || null, m.email, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error).run();
  } catch { /* 记录写不进不影响申请 */ }
  if (!res.ok) console.log('sendConfirmation: 确认邮件发送失败：' + res.error);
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
  // 公开范围选择已取消：新注册一律公开姓名 + 入学年份 + 院系 + 城市
  const visibility = 'name_faculty_city';

  if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
  if (!Number.isInteger(graduation_year) || graduation_year < 1949 || graduation_year > 2030) {
    return json({ ok: false, error: '请填写有效的入学年份（1949–2030）' }, 400);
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
    const member = { id: result.meta.last_row_id, name, graduation_year, faculty, city, wechat, email, note };
    await notifyNewApplication(env, member);
    await sendConfirmation(env, member);
    return json({ ok: true, message: '申请已提交，等待理事审核。审核通过后，会出现在会员名录中。' });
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
        const member = { id: retry.meta.last_row_id, name, graduation_year, faculty, city, wechat, email, note };
        await notifyNewApplication(env, member);
        await sendConfirmation(env, member);
        return json({ ok: true, message: '申请已提交，等待理事审核。审核通过后，会出现在会员名录中。' });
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
