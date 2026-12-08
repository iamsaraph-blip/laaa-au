// POST /api/admin/delete-member — 删除一名会员（理事用）
// Body (JSON): { id }
// 需要请求头 X-Admin-Token。软删除：只打 deleted_at 标记，进回收站，
// 不再出现在名录、待审核和群发名单里；可在回收站编辑、恢复、彻底删除。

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
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少会员编号' }, 400);

  try {
    const result = await env.DB.prepare(
      `UPDATE members SET deleted_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`
    ).bind(id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该会员不存在或已删除' }, 404);
    }
    return json({ ok: true, message: '已移入回收站，可在回收站恢复' });
  } catch {
    return json({ ok: false, error: '删除失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
