// POST /api/admin/wechat-token — 接收并保存微信 access_token（供同步用）
// 由固定 IP 服务器上的 token 刷新脚本（scripts/wechat-token-refresh.mjs）调用。
// 微信拿 token 的接口查服务器 IP 白名单，Cloudflare 出口 IP 不固定，
// 所以这一步必须在白名单里的固定 IP 机器上做；这个接口只是把拿到的 token
// 存进 D1，供 /api/admin/sync-wechat 使用。
// Body (JSON): { access_token, expires_in }（expires_in 单位：秒，一般 7200）
// 需要请求头 X-Admin-Token。token 只存 D1，不写进代码、不进 git。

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

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch {
    return json({ ok: false, error: '请求体不是有效的 JSON' }, 400);
  }
  const token = String(body.access_token || '').trim();
  const expiresIn = Number(body.expires_in);
  if (!token || token.length < 10) return json({ ok: false, error: 'access_token 无效' }, 400);
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) return json({ ok: false, error: 'expires_in 无效' }, 400);

  // 留 5 分钟余量，避免用一个快过期的 token 去同步
  const expiresAt = new Date(Date.now() + Math.max(expiresIn - 300, 60) * 1000).toISOString();
  try {
    await env.DB.prepare(
      `INSERT INTO wechat_sync_state (key, value, updated_at) VALUES ('access_token', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).bind(token).run();
    await env.DB.prepare(
      `INSERT INTO wechat_sync_state (key, value, updated_at) VALUES ('token_expires_at', ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
    ).bind(expiresAt).run();
    return json({ ok: true, message: '微信 access_token 已保存', expires_at: expiresAt });
  } catch {
    return json({ ok: false, error: '保存失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json({ ok: false, error: '仅支持 POST' }, 405);
  }
  return onRequestPost(context);
}
