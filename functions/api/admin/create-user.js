// POST /api/admin/create-user — 创建 / 重置理事登录账号（用 ADMIN_TOKEN 鉴权）
// Body (JSON): { username, password, display_name }
//   用户名 3–32 位（字母数字 _ -），密码至少 8 位，姓名用于审核/发布留痕。
//   同名账号已存在时，覆盖密码和姓名（也就是重置密码的办法）。
//   密码用 PBKDF2（10 万次，SHA-256，加盐）存进 admin_users 表。
// 需要请求头 X-Admin-Token。
// 注意：下面 hashPassword 与 login.js 里的 verifyPassword 用同一套格式，
// 改一处要同步改另一处。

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

const PBKDF2_ITERATIONS = 100000;

function b64encode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' }, key, 256
  );
  return 'pbkdf2$' + PBKDF2_ITERATIONS + '$' + b64encode(salt) + '$' + b64encode(new Uint8Array(bits));
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  const display_name = String(body.display_name || '').trim();
  if (!/^[a-z0-9_-]{3,32}$/.test(username)) {
    return json({ ok: false, error: '用户名 3–32 位，只能用小写字母、数字、_ 和 -' }, 400);
  }
  if (password.length < 8) return json({ ok: false, error: '密码至少 8 位' }, 400);
  if (!display_name || display_name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);

  try {
    const hash = await hashPassword(password);
    await env.DB.prepare(
      `INSERT INTO admin_users (username, display_name, password_hash, failed_attempts, locked_until)
       VALUES (?, ?, ?, 0, NULL)
       ON CONFLICT(username) DO UPDATE SET
         display_name = excluded.display_name,
         password_hash = excluded.password_hash,
         failed_attempts = 0,
         locked_until = NULL,
         updated_at = datetime('now')`
    ).bind(username, display_name, hash).run();
    return json({ ok: true, message: '账号已保存，现在可以用用户名和密码登录了' });
  } catch {
    return json({ ok: false, error: '保存失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
