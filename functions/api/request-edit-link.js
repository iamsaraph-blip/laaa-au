// POST /api/request-edit-link — 会员自助修改资料：发修改链接到会员邮箱
// Body (JSON): { email}
// 只给已审核通过的会员发；无论邮箱是否存在都返回同样的提示，防枚举。
// 链接带 HMAC 签名 token（30 分钟有效），签名密钥用 ADMIN_TOKEN，
// 验证在 member-self.js。注意：token 生成/验证逻辑两处各一份，改时同步。

function json(data, status = 200) {
return new Response(JSON.stringify(data), {
status,
headers: { 'Content-Type': 'application/json; charset=utf-8'},
});
}

const b64url = (bytes) => btoa(String.fromCharCode(...bytes))
.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function signToken(env, memberId) {
const payload = b64url(new TextEncoder().encode(
JSON.stringify({ mid: memberId, exp: Date.now() + 30 * 60 * 1000})));
const key = await crypto.subtle.importKey(
'raw', new TextEncoder().encode(env.ADMIN_TOKEN),
{ name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
return payload + '.' + b64url(new Uint8Array(sig));
}

// 邮件外壳与 apply.js / review-member.js / send-email.js 同一套，改样式同步。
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

export async function onRequestPost(context) {
const { env} = context;
let body;
try { body = await context.request.json();} catch { return json({ ok: false, error: '请求体不是有效的 JSON'}, 400);}
const email = String(body.email || '').trim().toLowerCase();
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
return json({ ok: false, error: '请填写有效的邮箱'}, 400);
}
const okMsg = { ok: true, message: '如果该邮箱已注册为会员，修改链接已发送到该邮箱，请查收（30 分钟内有效）。'};
if (!env.ADMIN_TOKEN ||!env.RESEND_API_KEY) return json(okMsg);

try {
const member = await env.DB.prepare(
`SELECT id, name FROM members
WHERE email =? AND status = 'approved' AND deleted_at IS NULL`
).bind(email).first();
if (!member) return json(okMsg);

const token = await signToken(env, member.id);
const link = 'https://laaa.au/profile.html?token=' + encodeURIComponent(token);
const from = (env.EMAIL_FROM || '').trim() || '兰州大学澳大利亚校友会 <info@laaa.au>';
const html = emailShell(
'<p style="margin:0 0 12px;">' + member.name + ' 校友，您好！</p>'
+ '<p style="margin:0 0 12px;">您申请了修改校友会会员资料。点下面的链接即可修改（30 分钟内有效）：</p>'
+ '<p style="margin:0 0 16px;"><a href="' + link + '" style="color:#16365c;">修改我的资料</a></p>'
+ '<p style="margin:0;">如果不是您本人操作，请忽略这封邮件，您的资料不会被改动。</p>'
+ '<p style="margin:16px 0 0;">兰州大学澳大利亚校友会理事会<br><a href="https://laaa.au" style="color:#16365c;">laaa.au</a></p>');
const text = member.name + ' 校友，您好！\n\n您申请了修改校友会会员资料。打开下面的链接即可修改（30 分钟内有效）：\n'
+ link + '\n\n如果不是您本人操作，请忽略这封邮件，您的资料不会被改动。\n\n兰州大学澳大利亚校友会理事会\nhttps://laaa.au';
await fetch('https://api.resend.com/emails', {
method: 'POST',
headers: {
Authorization: 'Bearer ' + env.RESEND_API_KEY,
'Content-Type': 'application/json',
},
body: JSON.stringify({
from, to: [email],
subject: '修改会员资料链接',
html, text,
}),
});
} catch { /* 发送失败也返回同样的提示，不泄露邮箱是否存在 */}
return json(okMsg);
}

export async function onRequest(context) {
if (context.request.method!== 'POST') return json({ ok: false, error: '仅支持 POST'}, 405);
return onRequestPost(context);
}
