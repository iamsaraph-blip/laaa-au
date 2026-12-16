// POST /api/admin/review-member — 审核入会申请（理事用）
// Body (JSON): { member_id, action: 'approve' | 'reject', reviewed_by }
// 需要请求头 X-Admin-Token。approve 后该会员按本人选择的公开范围
// 出现在名录中，并自动给会员发一封欢迎邮件（只尽力发，失败会在返回消息里注明）；
// reject 后不公开，并自动给申请人发一封拒绝通知邮件（同样只尽力发）。
// 多人共同审核：谁点的，记谁的名字。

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

const escHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 用 Resend 发一封邮件（apply.js、cron/pending-reminder.js 和 admin/send-email.js 里也各有一份，保持一致）。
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

// 邮件外壳：藏青页眉 + 鎏金线 + 米白底，与网站风格一致（内联样式，邮件客户端通用）。
// 注册确认邮件在 apply.js 里有一份同样的外壳，改样式时两处同步改。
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

// 审核通过欢迎邮件（模板文案经 Zhang 2026-12-08 确认；微信群一行等二维码有了再加）。
function approvalEmail(m) {
  const subject = '【兰州大学澳大利亚校友会】欢迎加入！您的入会申请已通过';
  const text = [
    m.name + ' 校友，您好！',
    '',
    '好消息：您的入会申请已通过理事会审核，欢迎正式加入兰州大学澳大利亚校友会！',
    '',
    '您的姓名、入学年份（' + m.graduation_year + ' 级）、院系（' + m.faculty + '）和所在城市（' + m.city + '）已公布在网站会员名录中，方便校友们互相联系：https://laaa.au/directory',
    '',
    '校友会 2025 年 8 月在悉尼成立，汇聚在澳的兰大校友。活动通知和校友动态会在网站新闻栏发布，也欢迎关注校友华彩，看看校友们的故事。',
    '',
    '校友会目前不收会费，接受捐赠，活动费用 AA。期待在活动中与您见面！',
    '',
    '如需更新个人信息，可在网站自助修改：https://laaa.au/profile.html （输入注册邮箱，收到链接点开即可改）。',
    '',
    '兰州大学澳大利亚校友会理事会',
    'https://laaa.au',
  ].join('\n');
  const p = (s) => '<p style="margin:0 0 12px;">' + s + '</p>';
  const html = emailShell(
    p(escHtml(m.name) + ' 校友，您好！')
    + p('好消息：您的入会申请已通过理事会审核，<b>欢迎正式加入兰州大学澳大利亚校友会！</b>')
    + p('您的姓名、入学年份（' + escHtml(m.graduation_year) + ' 级）、院系（' + escHtml(m.faculty) + '）和所在城市（' + escHtml(m.city) + '）已公布在<a href="https://laaa.au/directory" style="color:#16365c;">网站会员名录</a>中，方便校友们互相联系。')
    + p('校友会 2025 年 8 月在悉尼成立，汇聚在澳的兰大校友。活动通知和校友动态会在<a href="https://laaa.au/news" style="color:#16365c;">网站新闻栏</a>发布，也欢迎关注<a href="https://laaa.au/highlights" style="color:#16365c;">校友华彩</a>，看看校友们的故事。')
    + p('校友会目前不收会费，接受捐赠，活动费用 AA。期待在活动中与您见面！')
    + '<p style="margin:0 0 16px;">如需更新个人信息，可在网站<a href="https://laaa.au/profile.html" style="color:#16365c;">自助修改</a>（输入注册邮箱，收到链接点开即可改）。</p>'
    + '<p style="margin:0;">兰州大学澳大利亚校友会理事会<br><a href="https://laaa.au" style="color:#16365c;">laaa.au</a></p>'
  );
  return { subject, html, text };
}

// 给新会员发欢迎邮件。只尽力发：返回 { ok, error? }，记录记进 email_sends。
async function sendApprovalEmail(env, m) {
  if (!env.RESEND_API_KEY) return { ok: false, error: '未配置 RESEND_API_KEY' };
  const t = approvalEmail(m);
  const res = await sendViaResend(env, m.email, t.subject, t.html, t.text);
  try {
    await env.DB.prepare(
      `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
       VALUES (NULL, ?, ?, ?, ?, ?, datetime('now'))`
    ).bind(m.id, m.email, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error).run();
  } catch { /* 记录写不进不影响审核结果 */ }
  return res;
}

// 拒绝通知邮件（模板文案经 Zhang 2026-12-08 确认）。
function rejectionEmail(m) {
  const subject = '【兰州大学澳大利亚校友会】关于您的入会申请';
  const text = [
    m.name + ' 校友，您好！',
    '',
    '感谢您申请加入兰州大学澳大利亚校友会。理事会已审核您的申请，很抱歉，这次未能通过。',
    '',
    '如信息有误或不完整，欢迎补充后重新申请；有任何问题请回复本邮件，或联系 info@laaa.au。',
    '',
    '感谢您对校友会的关注。',
    '',
    '兰州大学澳大利亚校友会理事会',
    'https://laaa.au',
  ].join('\n');
  const p = (s) => '<p style="margin:0 0 12px;">' + s + '</p>';
  const html = emailShell(
    p(escHtml(m.name) + ' 校友，您好！')
    + p('感谢您申请加入兰州大学澳大利亚校友会。理事会已审核您的申请，很抱歉，这次未能通过。')
    + '<p style="margin:0 0 16px;">如信息有误或不完整，欢迎补充后重新申请；有任何问题请回复本邮件，或联系 <a href="mailto:info@laaa.au" style="color:#16365c;">info@laaa.au</a>。</p>'
    + p('感谢您对校友会的关注。')
    + '<p style="margin:0;">兰州大学澳大利亚校友会理事会<br><a href="https://laaa.au" style="color:#16365c;">laaa.au</a></p>'
  );
  return { subject, html, text };
}

// 给申请人发拒绝通知邮件。只尽力发：返回 { ok, error? }，记录记进 email_sends。
async function sendRejectionEmail(env, m) {
  if (!env.RESEND_API_KEY) return { ok: false, error: '未配置 RESEND_API_KEY' };
  const t = rejectionEmail(m);
  const res = await sendViaResend(env, m.email, t.subject, t.html, t.text);
  try {
    await env.DB.prepare(
      `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
       VALUES (NULL, ?, ?, ?, ?, ?, datetime('now'))`
    ).bind(m.id, m.email, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error).run();
  } catch { /* 记录写不进不影响审核结果 */ }
  return res;
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }

  const member_id = Number(body.member_id);
  const reviewed_by = String(body.reviewed_by || '').trim();
  const action = body.action === 'approve' ? 'approved' : body.action === 'reject' ? 'rejected' : null;
  if (!Number.isInteger(member_id) || member_id <= 0) return json({ ok: false, error: '缺少会员编号' }, 400);
  if (!action) return json({ ok: false, error: "action 只能是 approve 或 reject" }, 400);
  if (!reviewed_by) return json({ ok: false, error: '请填写审核人姓名' }, 400);

  try {
    const member = await env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, email FROM members WHERE id = ? AND status = 'pending' AND deleted_at IS NULL`
    ).bind(member_id).first();
    if (!member) {
      return json({ ok: false, error: '该申请不存在或已审核过' }, 404);
    }
    const result = await env.DB.prepare(
      `UPDATE members SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'),
       updated_at = datetime('now') WHERE id = ? AND status = 'pending' AND deleted_at IS NULL`
    ).bind(action, reviewed_by, member_id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该申请不存在或已审核过' }, 404);
    }
    if (action === 'approved') {
      const mail = await sendApprovalEmail(env, member);
      return json({
        ok: true,
        message: mail.ok ? '已通过，欢迎邮件已发给会员' : '已通过（欢迎邮件发送失败：' + mail.error + '）',
      });
    }
    const mail = await sendRejectionEmail(env, member);
    return json({
      ok: true,
      message: mail.ok ? '已拒绝，通知邮件已发给申请人' : '已拒绝（通知邮件发送失败：' + mail.error + '）',
    });
  } catch (e) {
    return json({ ok: false, error: '审核失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
