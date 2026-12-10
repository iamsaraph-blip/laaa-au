// POST /api/cron/pending-reminder — 每天一次的待审核入会提醒
// 由 GitHub Actions 定时任务调用（.github/workflows/pending-reminder.yml，每天 22:00 UTC）。
// 鉴权二选一：请求头 X-Cron-Secret（专用密钥 CRON_SECRET，GitHub Actions 用这个，
// 权限只限于触发提醒）或 X-Admin-Token（管理员密钥，手动测试时可用）。
// 查 members 里 status='pending' 的申请：没有 → 不发邮件；有 → 给管理员发一封，列出全部待申请人。
// 发件用 Resend（与群发同一个 RESEND_API_KEY），收件人见 ADMIN_NOTIFY_EMAIL，默认 luzh.au@gmail.com。
// 提醒邮件也记进 email_sends（campaign_id 为空），方便在每天 100 封的限额里看到。

function json(data, status = 200) {
return new Response(JSON.stringify(data), {
status,
headers: { 'Content-Type': 'application/json; charset=utf-8'},
});
}

function checkAdmin(env, request) {
const cronSecret = (env.CRON_SECRET || '').trim();
if (cronSecret && (request.headers.get('X-Cron-Secret') || '')=== cronSecret) return null;
if (!env.ADMIN_TOKEN) return '未配置 ADMIN_TOKEN，请先在 Dashboard 里设置。';
if ((request.headers.get('X-Admin-Token') || '')!== env.ADMIN_TOKEN) return '密钥不正确';
return null;
}

const escHtml = (s) => String(s?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

// 用 Resend 发一封邮件（apply.js 和 admin/send-email.js 里也各有一份，保持一致）。
async function sendViaResend(env, to, subject, html, text) {
const from = (env.EMAIL_FROM || '').trim() || '兰州大学澳大利亚校友会 <info@laaa.au>';
let r;
try {
r = await fetch('https://api.resend.com/emails', {
method: 'POST',
headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json'},
body: JSON.stringify({ from, to: [to], subject, html, text}),
});
} catch (e) {
return { ok: false, error: '网络错误：' + (e && e.message? e.message: '无法连接 Resend')};
}
let d = null;
try { d = await r.json();} catch { /* 非 JSON 响应 */}
// Resend 成功时返回 HTTP 200 + { id }（id 在顶层，不在 data 里）
if (r.ok) return { ok: true, id: (d && (d.id || (d.data && d.data.id))) || null };
return { ok: false, error: (d && d.error && d.error.message) || (d && d.message) || ('Resend 返回 HTTP ' + r.status)};
}

export async function onRequestPost(context) {
const { env} = context;
const err = checkAdmin(env, context.request);
if (err) return json({ ok: false, error: err}, 401);
if (!env.RESEND_API_KEY) {
return json({ ok: false, error: '未配置 RESEND_API_KEY：请先在 Cloudflare Dashboard > Pages > Settings > Variables and Secrets 里设置 RESEND_API_KEY（Secret 类型），然后 Redeploy。设置方法见 README 第十四节。'}, 500);
}

let pending;
try {
const { results} = await env.DB.prepare(
`SELECT id, name, graduation_year, faculty, city, created_at FROM members WHERE status = 'pending' AND deleted_at IS NULL ORDER BY created_at ASC`
).all();
pending = results || [];
} catch (e) {
return json({ ok: false, error: '查询待审核申请失败，请稍后再试'}, 500);
}

if (pending.length === 0) {
return json({ ok: true, pending: 0, sent: false, message: '没有待审核的入会申请，不发邮件。'});
}

const to = (env.ADMIN_NOTIFY_EMAIL || '').trim() || 'luzh.au@gmail.com';
const subject = '还有 ' + pending.length + ' 个入会申请待审核';
const lines = pending.map((m) =>
'· ' + m.name + '（' + m.graduation_year + '级，' + m.faculty + '，' + m.city + '），申请于 ' + (m.created_at || '')
);
const text = '以下入会申请还没有处理，请到管理区审核：\n\n' + lines.join('\n') + '\n\n管理区：https://laaa.au/admin.html';
const html = '<div style="font-family:sans-serif;line-height:1.7;color:#16233a">'
+ '<p>以下入会申请还没有处理，请到管理区审核：</p>'
+ lines.map((l) => '<p>' + escHtml(l) + '</p>').join('\n')
+ '<p><a href="https://laaa.au/admin.html">去管理区审核</a></p></div>';

const res = await sendViaResend(env, to, subject, html, text);
try {
await env.DB.prepare(
`INSERT INTO email_sends (campaign_id, member_id, email, status, resend_id, error, sent_at)
VALUES (NULL, NULL,?,?,?,?, datetime('now'))`
).bind(to, res.ok? 'sent': 'failed', res.id || null, res.ok? null: res.error).run();
} catch { /* 提醒记录写不进不影响发送结果 */}
if (!res.ok) return json({ ok: false, error: '提醒邮件发送失败：' + res.error}, 500);
return json({ ok: true, pending: pending.length, sent: true, message: '提醒邮件已发给 ' + to + '，共 ' + pending.length + ' 个待审核申请。'});
}

export async function onRequest(context) {
if (context.request.method!== 'POST') {
return json({ ok: false, error: '仅支持 POST'}, 405);
}
return onRequestPost(context);
}
