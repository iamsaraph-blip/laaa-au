// POST /api/admin/review-highlight — 审核校友华彩投稿（理事用）
// Body (JSON): { id, action: 'publish' | 'reject' | 'delete' }
// delete 是软删除，进回收站。需要请求头 X-Admin-Token。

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
  const action = body.action;
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少编号' }, 400);
  if (!['publish', 'reject', 'delete'].includes(action)) {
    return json({ ok: false, error: 'action 只能是 publish / reject / delete' }, 400);
  }

  const sql = action === 'delete'
    ? `UPDATE highlights SET deleted_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`
    : `UPDATE highlights SET status = ?, updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`;
  try {
    const stmt = env.DB.prepare(sql);
    const result = await (action === 'delete'
      ? stmt.bind(id)
      : stmt.bind(action === 'publish' ? 'published' : 'rejected', id)).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该投稿不存在或已删除' }, 404);
    }
    const message = action === 'publish' ? '已发布到校友华彩页'
      : action === 'reject' ? '已拒绝' : '已移入回收站，可在回收站恢复';
    return json({ ok: true, message });
  } catch {
    return json({ ok: false, error: '操作失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
