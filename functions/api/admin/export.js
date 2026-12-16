// /api/admin/export — 数据备份导出（理事用）
// GET：带 X-Admin-Token，返回 JSON 文件下载（会员 + 新闻，含回收站里的）。
// POST?email=1：带 X-Admin-Token 或 X-Cron-Secret，把备份 JSON 作为附件
// 发到管理员邮箱（ADMIN_NOTIFY_EMAIL，未设时 luzh.au@gmail.com）。
// GitHub Actions 每周自动调一次（.github/workflows/weekly-backup.yml）。
// 不导出 admin_users（里面有密码哈希，不进邮件和备份文件）。

function json(data, status = 200) {
return new Response(JSON.stringify(data), {
status,
headers: { 'Content-Type': 'application/json; charset=utf-8'},
});
}

async function buildBackup(env) {
const members = await env.DB.prepare('SELECT * FROM members ORDER BY id ASC').all();
const news = await env.DB.prepare('SELECT * FROM news ORDER BY id ASC').all();
return {
exported_at: new Date().toISOString(),
site: 'laaa.au',
members: members.results || [],
news: news.results || [],
};
}

function toBase64(str) {
const bytes = new TextEncoder().encode(str);
let bin = '';
for (let i = 0; i < bytes.length; i += 0x8000) {
bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
}
return btoa(bin);
}

export async function onRequest(context) {
const { env, request} = context;
const url = new URL(request.url);
const isAdmin = env.ADMIN_TOKEN && (request.headers.get('X-Admin-Token') || '') === env.ADMIN_TOKEN;
const isCron = env.CRON_SECRET && (request.headers.get('X-Cron-Secret') || '') === env.CRON_SECRET;
if (!isAdmin &&!isCron) return json({ ok: false, error: '管理员密钥不正确'}, 401);

try {
const backup = await buildBackup(env);
const text = JSON.stringify(backup, null, 2);
const filename = 'laaa-backup-' + backup.exported_at.slice(0, 10) + '.json';

if (request.method === 'POST' && url.searchParams.get('email') === '1') {
if (!env.RESEND_API_KEY) return json({ ok: false, error: '未配置 RESEND_API_KEY'}, 500);
const to = (env.ADMIN_NOTIFY_EMAIL || '').trim() || 'luzh.au@gmail.com';
const from = (env.EMAIL_FROM || '').trim() || '兰州大学澳大利亚校友会 <info@laaa.au>';
const r = await fetch('https://api.resend.com/emails', {
method: 'POST',
headers: {
Authorization: 'Bearer ' + env.RESEND_API_KEY,
'Content-Type': 'application/json',
},
body: JSON.stringify({
from,
to: [to],
subject: '网站数据备份 ' + backup.exported_at.slice(0, 10),
text: '附件是 laaa.au 的数据备份（会员 ' + backup.members.length + ' 条、新闻 '
+ backup.news.length + ' 条，含回收站里的记录）。\n'
+ '请妥善保管，不要转发——里面有会员的邮箱和微信。',
attachments: [{ filename, content: toBase64(text)}],
}),
});
let d = null;
try { d = await r.json();} catch { /* 非 JSON 响应 */}
if (!r.ok) {
return json({ ok: false, error: '备份邮件发送失败：' + ((d && d.message) || ('Resend 返回 HTTP ' + r.status))}, 500);
}
return json({ ok: true, message: '备份已发到 ' + to, members: backup.members.length, news: backup.news.length});
}

if (request.method === 'GET' && isAdmin) {
return new Response(text, {
headers: {
'Content-Type': 'application/json; charset=utf-8',
'Content-Disposition': 'attachment; filename="' + filename + '"',
},
});
}
return json({ ok: false, error: '仅支持 GET 下载或 POST?email=1 发邮箱'}, 405);
} catch {
return json({ ok: false, error: '导出失败，请稍后再试'}, 500);
}
}
