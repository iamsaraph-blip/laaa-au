// POST /api/admin/login — 理事用户名密码登录
// Body (JSON): { username, password }
// 校验通过后返回 { ok, token, name }，token 就是理事共用的 ADMIN_TOKEN，
// 前端把它存在浏览器里（localStorage/sessionStorage），之后调其他接口
// 还是按老样子带 X-Admin-Token，所以其他接口一行代码都不用改。
// 密码用 PBKDF2（10 万次，SHA-256，加盐）存进 admin_users 表，明文密码
// 只在请求里出现一次，不落地。连续 5 次输错锁 15 分钟。
// 注意：下面 hash/verify 与 create-user.js 里的同名函数保持一致。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

const PBKDF2_ITERATIONS = 100000;

function b64encode(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}
function b64decode(str) {
  const s = atob(str);
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  return bytes;
}

async function verifyPassword(password, stored) {
  try {
    const parts = String(stored || '').split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
    const iterations = parseInt(parts[1], 10);
    if (!Number.isInteger(iterations) || iterations < 1000) return false;
    const salt = b64decode(parts[2]);
    const expected = b64decode(parts[3]);
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, expected.length * 8
    );
    const actual = new Uint8Array(bits);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch {
    return false;
  }
}

export async function onRequestPost(context) {
  const { env } = context;
  if (!env.ADMIN_TOKEN) {
    return json({ ok: false, error: '未配置 ADMIN_TOKEN，请先在 Dashboard 里设置。' }, 500);
  }

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }
  const username = String(body.username || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!username || !password) return json({ ok: false, error: '请填写用户名和密码' }, 400);

  try {
    const user = await env.DB.prepare(
      'SELECT username, display_name, password_hash, failed_attempts, locked_until FROM admin_users WHERE username = ?'
    ).bind(username).first();

    // 用户名不存在也返回同样的错，不告诉对方是用户名错还是密码错
    if (!user) return json({ ok: false, error: '用户名或密码不正确' }, 401);

    if (user.locked_until && user.locked_until > new Date().toISOString().slice(0, 19).replace('T', ' ')) {
      return json({ ok: false, error: '登录失败次数过多，请 15 分钟后再试' }, 423);
    }

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      const attempts = (user.failed_attempts || 0) + 1;
      await env.DB.prepare(
        `UPDATE admin_users SET failed_attempts = ?,
         locked_until = CASE WHEN ? >= 5 THEN datetime('now', '+15 minutes') ELSE NULL END,
         updated_at = datetime('now') WHERE username = ?`
      ).bind(attempts, attempts, username).run();
      return json({ ok: false, error: '用户名或密码不正确' }, 401);
    }

    await env.DB.prepare(
      `UPDATE admin_users SET failed_attempts = 0, locked_until = NULL,
       updated_at = datetime('now') WHERE username = ?`
    ).bind(username).run();
    return json({ ok: true, token: env.ADMIN_TOKEN, name: user.display_name });
  } catch {
    return json({ ok: false, error: '登录失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
