// POST /api/admin/send-email — 理事群发邮件（Resend 免费版）
// 需要请求头 X-Admin-Token。
// Body (JSON) 群发：{ subject, body, city?, graduation_year?, created_by, campaign_id? }
// Body (JSON) 测试：{ test_mode: true, test_email, subject, body, created_by }
// 每人单独发一封（不用 CC/BCC），正文底部带退订链接。
//
// 免费额度：Resend 免费版每天 100 封、每月 3000 封。先查当天/当月已发数，
// 超过就停下并返回还剩多少人没发，前端第二天再来继续发同一批。
// 每次调用最多发 20 封：Workers 免费版每次调用最多 50 个子请求，
// 一次发太多会撞上限；前端收到未完成的结果后会自动接着调，直到发完。
// 发送记录写进 email_campaigns / email_sends，失败的单封记下来继续发下一封，
// 只有 API Key 错误（401/403）或被限流（429）时才整批停下。

const DAILY_LIMIT = 100;
const MONTHLY_LIMIT = 3000;
const BATCH_SIZE = 20;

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

function newToken() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// 邮件外壳：与注册确认/欢迎/拒绝邮件同一套藏青+鎏金模板。
// 注意：emailShell 在 apply.js、admin/review-member.js、admin/send-email.js
// 各有一份，改样式时三处同步改。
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

// 群发正文：理事写纯文本，发送时套进上面的模板（换行分段），底部带退订链接。
function buildBodies(bodyText, token) {
  const paras = String(bodyText).split(/\n+/).filter((p) => p.trim() !== '');
  const htmlParas = paras.map((p) => '<p style="margin:0 0 12px;">' + escHtml(p) + '</p>').join('\n');
  const footerHtml = '<hr style="border:none;border-top:1px solid #e5dcc4;margin:18px 0 12px;">'
    + '<p style="color:#64748b;font-size:13px;margin:0;">兰州大学澳大利亚校友会（laaa.au）<br>'
    + '这封邮件只发给同意接收校友会邮件的会员。<br>'
    + '如果你不想再收到此类邮件，请<a href="https://laaa.au/unsubscribe.html?token=' + encodeURIComponent(token) + '" style="color:#16365c;">点此退订</a>。</p>';
  const footerText = '\n\n——\n兰州大学澳大利亚校友会（laaa.au）\n这封邮件只发给同意接收校友会邮件的会员。\n'
    + '退订：如果你不想再收到此类邮件，请访问：https://laaa.au/unsubscribe.html?token=' + token;
  return {
    html: emailShell(htmlParas + footerHtml),
    text: String(bodyText).trim() + footerText,
  };
}

async function sendViaResend(env, to, subject, html, text) {
  const from = (env.EMAIL_FROM || '').trim() || '兰州大学澳大利亚校友会 <info@laaa.au>';
  let r;
  try {
    r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + env.RESEND_API_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from, to: [to], subject, html, text }),
    });
  } catch (e) {
    return { ok: false, fatal: false, error: '网络错误：' + (e && e.message ? e.message : '无法连接 Resend') };
  }
  let d = null;
  try { d = await r.json(); } catch { /* 非 JSON 响应 */ }
  // Resend 成功时返回 HTTP 200 + { id }（id 在顶层，不在 data 里）
  if (r.ok) return { ok: true, id: (d && (d.id || (d.data && d.data.id))) || null };
  const errMsg = (d && d.error && d.error.message) || (d && d.message) || ('Resend 返回 HTTP ' + r.status);
  if (r.status === 401 || r.status === 403) {
    return { ok: false, fatal: true, error: 'Resend API Key 不正确或无权限（HTTP ' + r.status + '）：请检查 Cloudflare 里设的 RESEND_API_KEY。' };
  }
  if (r.status === 429) {
    return { ok: false, fatal: true, error: 'Resend 限流（HTTP 429）：请稍等一会儿再继续发。' };
  }
  return { ok: false, fatal: false, error: errMsg };
}

async function countSent(env) {
  const todayRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM email_sends WHERE status = 'sent' AND date(sent_at) = date('now')`
  ).first();
  const monthRow = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM email_sends WHERE status = 'sent' AND date(sent_at) >= date('now', 'start of month')`
  ).first();
  return {
    sentToday: (todayRow && todayRow.n) || 0,
    sentThisMonth: (monthRow && monthRow.n) || 0,
  };
}

async function campaignCounts(env, campaignId) {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM email_sends WHERE campaign_id = ? AND status = 'sent') AS sent,
       (SELECT COUNT(*) FROM email_sends WHERE campaign_id = ? AND status = 'failed') AS failed`
  ).bind(campaignId, campaignId).first();
  return { sent: (row && row.sent) || 0, failed: (row && row.failed) || 0 };
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }

  const subject = String(body.subject || '').trim();
  const bodyText = String(body.body || '').trim();
  const created_by = String(body.created_by || '').trim();
  if (!subject || subject.length > 200) return json({ ok: false, error: '请填写主题（200 字以内）' }, 400);
  if (!bodyText || bodyText.length > 10000) return json({ ok: false, error: '请填写正文（10000 字以内）' }, 400);
  if (!created_by) return json({ ok: false, error: '请填写发送人姓名' }, 400);
  if (!env.RESEND_API_KEY) {
    return json({ ok: false, error: '未配置 RESEND_API_KEY：请先在 Cloudflare Dashboard > Pages > Settings > Variables and Secrets 里设置 RESEND_API_KEY（Secret 类型），然后 Redeploy。设置方法见 README 第十四节。' }, 500);
  }

  // ---------- 测试模式：只发一封给指定邮箱 ----------
  if (body.test_mode) {
    const testEmail = String(body.test_email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) return json({ ok: false, error: '请填写有效的测试收件邮箱' }, 400);
    let counts;
    try { counts = await countSent(env); } catch (e) {
      if (String(e && e.message || '').includes('no such column')) {
        return json({ ok: false, error: '数据库还没升级：请先在 D1 Console 里执行 schema.sql（建 email_sends 表），再发测试邮件。' }, 500);
      }
      return json({ ok: false, error: '查询发送记录失败，请稍后再试' }, 500);
    }
    if (counts.sentToday >= DAILY_LIMIT) {
      return json({ ok: false, error: '今天额度已用完（每天 100 封），测试邮件也发不出，请明天再试。' }, 429);
    }
    const testHtml = emailShell(
      bodyText.split(/\n+/).filter((p) => p.trim() !== '').map((p) => '<p style="margin:0 0 12px;">' + escHtml(p) + '</p>').join('\n')
      + '<hr style="border:none;border-top:1px solid #e5dcc4;margin:18px 0 12px;">'
      + '<p style="color:#64748b;font-size:13px;margin:0;">这是测试邮件。正式邮件底部会带退订链接。</p>');
    const res = await sendViaResend(env, testEmail, '[测试] ' + subject, testHtml, bodyText + '\n\n——\n这是测试邮件。正式邮件底部会带退订链接。');
    try {
      await env.DB.prepare(
        `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
         VALUES (NULL, NULL, ?, ?, ?, ?, datetime('now'))`
      ).bind(testEmail, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error).run();
    } catch { /* 测试记录写不进不影响发送结果 */ }
    if (!res.ok) return json({ ok: false, error: '测试邮件发送失败：' + res.error }, 500);
    return json({ ok: true, message: '测试邮件已发给 ' + testEmail + '，请查收（包括垃圾邮件文件夹）。今天还剩 ' + (DAILY_LIMIT - counts.sentToday - 1) + ' 封额度。' });
  }

  // ---------- 正式群发 ----------
  const city = String(body.city || '').trim();
  const graduation_year = Number(body.graduation_year);
  const hasYear = Number.isInteger(graduation_year) && graduation_year >= 1949 && graduation_year <= 2030;

  let where = `status = 'approved' AND email_opt_in = 1 AND deleted_at IS NULL`;
  const binds = [];
  if (city) { where += ` AND city = ?`; binds.push(city); }
  if (hasYear) { where += ` AND graduation_year = ?`; binds.push(graduation_year); }

  try {
    const counts = await countSent(env);
    const remainingToday = Math.max(0, DAILY_LIMIT - counts.sentToday);
    const remainingMonth = Math.max(0, MONTHLY_LIMIT - counts.sentThisMonth);
    if (remainingToday <= 0) {
      return json({ ok: false, error: '今天额度已用完（每天 100 封），请明天再来发。' }, 429);
    }
    if (remainingMonth <= 0) {
      return json({ ok: false, error: '本月额度已用完（每月 3000 封），请下个月再发，或升级 Resend Pro。' }, 429);
    }

    let campaignId = Number(body.campaign_id);
    let campaign = null;
    if (Number.isInteger(campaignId) && campaignId > 0) {
      campaign = await env.DB.prepare(
        `SELECT id, total_recipients, status FROM email_campaigns WHERE id = ?`
      ).bind(campaignId).first();
      if (!campaign) return json({ ok: false, error: '找不到这批群发记录（campaign_id 无效）' }, 404);
      if (campaign.status === 'sent') {
        const cc = await campaignCounts(env, campaignId);
        return json({ ok: true, done: true, campaign_id: campaignId, total_recipients: campaign.total_recipients, sent_count: cc.sent, failed_count: cc.failed, remaining_in_campaign: 0, remaining_today: remainingToday, message: '这批已全部发完。' });
      }
    } else {
      const totalRow = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM members WHERE ${where}`
      ).bind(...binds).first();
      const total = (totalRow && totalRow.n) || 0;
      if (total === 0) {
        return json({ ok: true, done: true, campaign_id: null, total_recipients: 0, sent_count: 0, failed_count: 0, remaining_in_campaign: 0, remaining_today: remainingToday, message: '没有符合条件的收件人（已审核、同意接收邮件）。' });
      }
      const ins = await env.DB.prepare(
        `INSERT INTO email_campaigns (subject, body, created_by, total_recipients, sent_count, failed_count, status)
         VALUES (?, ?, ?, ?, 0, 0, 'sending')`
      ).bind(subject, bodyText, created_by, total).run();
      if (!ins.success) return json({ ok: false, error: '创建群发记录失败，请稍后再试' }, 500);
      campaignId = ins.meta.last_row_id;
      campaign = { id: campaignId, total_recipients: total, status: 'sending' };
    }

    // 取下一批还没发过的收件人（已发过的用 email_sends 排除，不会重复发）
    const batchLimit = Math.min(BATCH_SIZE, remainingToday, remainingMonth);
    const recipients = await env.DB.prepare(
      `SELECT id, name, email, unsubscribe_token FROM members WHERE ${where}
       AND NOT EXISTS (SELECT 1 FROM email_sends s WHERE s.campaign_id = ? AND s.member_id = members.id)
       ORDER BY id ASC LIMIT ?`
    ).bind(...binds, campaignId, batchLimit).all();

    const list = (recipients && recipients.results) || [];
    if (list.length === 0) {
      const cc = await campaignCounts(env, campaignId);
      const done = cc.sent + cc.failed >= campaign.total_recipients;
      await env.DB.prepare(
        `UPDATE email_campaigns SET sent_count = ?, failed_count = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
      ).bind(cc.sent, cc.failed, done ? 'sent' : 'partial', campaignId).run();
      return json({ ok: true, done, campaign_id: campaignId, total_recipients: campaign.total_recipients, sent_count: cc.sent, failed_count: cc.failed, remaining_in_campaign: campaign.total_recipients - cc.sent - cc.failed, remaining_today: remainingToday, message: done ? '发送完成。' : '本批已无待发收件人。' });
    }

    // 逐封发送（顺序发，Resend 限速友好），结果先攒起来再一次批量写入
    const sendRows = [];
    const tokenUpdates = [];
    let fatalError = null;
    for (const m of list) {
      let token = m.unsubscribe_token;
      if (!token) {
        token = newToken();
        tokenUpdates.push(env.DB.prepare(
          `UPDATE members SET unsubscribe_token = ?, updated_at = datetime('now') WHERE id = ?`
        ).bind(token, m.id));
      }
      const { html, text } = buildBodies(bodyText, token);
      const res = await sendViaResend(env, m.email, subject, html, text);
      if (!res.ok && res.fatal) { fatalError = res.error; break; }
      sendRows.push(env.DB.prepare(
        `INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`
      ).bind(campaignId, m.id, m.email, res.ok ? 'sent' : 'failed', res.id || null, res.ok ? null : res.error));
    }
    // token 更新和发送记录一起批量写（省 D1 查询次数）
    const stmts = [...tokenUpdates, ...sendRows];
    if (stmts.length > 0) {
      try { await env.DB.batch(stmts); } catch (e) {
        return json({ ok: false, error: '发送记录写入失败，请稍后再试（邮件可能已发出一部分，重新发送时不会重复发给已记录的人）。' }, 500);
      }
    }
    if (fatalError) {
      const cc = await campaignCounts(env, campaignId);
      await env.DB.prepare(
        `UPDATE email_campaigns SET sent_count = ?, failed_count = ?, status = 'partial', updated_at = datetime('now') WHERE id = ?`
      ).bind(cc.sent, cc.failed, campaignId).run();
      return json({ ok: false, error: fatalError + '已发 ' + cc.sent + '/' + campaign.total_recipients + ' 封，剩下的请解决后明天再来继续发。', campaign_id: campaignId, sent_count: cc.sent }, 500);
    }

    const cc = await campaignCounts(env, campaignId);
    const remainingInCampaign = campaign.total_recipients - cc.sent - cc.failed;
    const done = remainingInCampaign <= 0;
    await env.DB.prepare(
      `UPDATE email_campaigns SET sent_count = ?, failed_count = ?, status = ?, updated_at = datetime('now') WHERE id = ?`
    ).bind(cc.sent, cc.failed, done ? 'sent' : 'sending', campaignId).run();
    const countsAfter = await countSent(env);
    return json({
      ok: true,
      done,
      campaign_id: campaignId,
      total_recipients: campaign.total_recipients,
      sent_count: cc.sent,
      failed_count: cc.failed,
      remaining_in_campaign: remainingInCampaign,
      remaining_today: Math.max(0, DAILY_LIMIT - countsAfter.sentToday),
      message: done ? '发送完成。' : '本批已发，继续发送下一批。',
    });
  } catch (e) {
    if (String(e && e.message || '').includes('no such column')) {
      return json({ ok: false, error: '数据库还没升级：请先在 D1 Console 里执行 schema.sql（建 email_campaigns / email_sends 表、给 members 加 email_opt_in 列），再群发。' }, 500);
    }
    return json({ ok: false, error: '发送失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json({ ok: false, error: '仅支持 POST' }, 405);
  }
  return onRequestPost(context);
}
