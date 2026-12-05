// POST /api/admin/review-member — 审核入会申请（理事用）
// Body (JSON): { member_id, action: 'approve' | 'reject', reviewed_by }
// 需要请求头 X-Admin-Token。approve 后该会员按本人选择的公开范围
// 出现在名录中；reject 后不公开。多人共同审核：谁点的，记谁的名字。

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

  const member_id = Number(body.member_id);
  const reviewed_by = String(body.reviewed_by || '').trim();
  const action = body.action === 'approve' ? 'approved' : body.action === 'reject' ? 'rejected' : null;
  if (!Number.isInteger(member_id) || member_id <= 0) return json({ ok: false, error: '缺少会员编号' }, 400);
  if (!action) return json({ ok: false, error: "action 只能是 approve 或 reject" }, 400);
  if (!reviewed_by) return json({ ok: false, error: '请填写审核人姓名' }, 400);

  try {
    const result = await env.DB.prepare(
      `UPDATE members SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'),
       updated_at = datetime('now') WHERE id = ? AND status = 'pending'`
    ).bind(action, reviewed_by, member_id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该申请不存在或已审核过' }, 404);
    }
    return json({ ok: true, message: action === 'approved' ? '已通过' : '已拒绝' });
  } catch (e) {
    return json({ ok: false, error: '审核失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
