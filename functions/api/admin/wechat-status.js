// GET /api/admin/wechat-status — 微信同步状态（管理区用）
// 返回 token 是否有效、上次同步时间/结果、已同步的微信文章数。
// 需要请求头 X-Admin-Token。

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

export async function onRequestGet(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);
  try {
    const rows = await env.DB.prepare(
      'SELECT key, value FROM wechat_sync_state'
    ).all();
    const state = {};
    for (const r of (rows.results || [])) state[r.key] = r.value;
    const count = await env.DB.prepare(
      'SELECT COUNT(*) AS n FROM news WHERE wechat_article_id IS NOT NULL AND deleted_at IS NULL'
    ).first();
    const latest = await env.DB.prepare(
      'SELECT MAX(published_at) AS t FROM news WHERE wechat_article_id IS NOT NULL AND deleted_at IS NULL'
    ).first();
    const expiresAt = state.token_expires_at || null;
    return json({
      ok: true,
      has_token: !!state.access_token,
      token_expires_at: expiresAt,
      token_valid: !!state.access_token && !!expiresAt && new Date(expiresAt).getTime() > Date.now(),
      last_sync_at: state.last_sync_at || null,
      last_sync_inserted: state.last_sync_inserted ? Number(state.last_sync_inserted) : null,
      last_sync_checked: state.last_sync_checked ? Number(state.last_sync_checked) : null,
      last_sync_error: state.last_sync_error || null,
      wechat_news_count: (count && count.n) || 0,
      latest_wechat_published_at: (latest && latest.t) || null,
    });
  } catch {
    return json({ ok: false, error: '加载失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return json({ ok: false, error: '仅支持 GET' }, 405);
  }
  return onRequestGet(context);
}
