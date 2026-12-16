// POST /api/admin/trash-action — 回收站操作：恢复 / 彻底删除（理事用）
// Body (JSON): { type: 'member'|'news'|'highlight'|'business', id,
//   action: 'restore' | 'purge' }
// 需要请求头 X-Admin-Token。只对回收站里的行（deleted_at 非空）有效。
// 恢复新闻时，如果是微信同步来的文章，会把它的 wechat_article_id
// 从 wechat_deleted_ids 里移除，之后同步可正常更新它；
// 彻底删除新闻时则确保该 id 留在 wechat_deleted_ids 里，不会被同步拉回来。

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
  const type = { member: 'members', news: 'news', highlight: 'highlights', business: 'businesses' }[body.type] || null;
  const id = Number(body.id);
  const action = body.action === 'restore' ? 'restore' : body.action === 'purge' ? 'purge' : null;
  if (!type) return json({ ok: false, error: 'type 只能是 member / news / highlight / business' }, 400);
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少编号' }, 400);
  if (!action) return json({ ok: false, error: 'action 只能是 restore 或 purge' }, 400);

  try {
    if (type === 'news') {
      const row = await env.DB.prepare(
        'SELECT wechat_article_id FROM news WHERE id = ? AND deleted_at IS NOT NULL'
      ).bind(id).first();
      if (!row) return json({ ok: false, error: '该新闻不在回收站里' }, 404);
      if (row.wechat_article_id) {
        if (action === 'restore') {
          await env.DB.prepare(
            'DELETE FROM wechat_deleted_ids WHERE wechat_article_id = ?'
          ).bind(row.wechat_article_id).run();
        } else {
          await env.DB.prepare(
            'INSERT OR IGNORE INTO wechat_deleted_ids (wechat_article_id) VALUES (?)'
          ).bind(row.wechat_article_id).run();
        }
      }
    }
    const sql = action === 'restore'
      ? `UPDATE ${type} SET deleted_at = NULL, updated_at = datetime('now') WHERE id = ? AND deleted_at IS NOT NULL`
      : `DELETE FROM ${type} WHERE id = ? AND deleted_at IS NOT NULL`;
    const result = await env.DB.prepare(sql).bind(id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该记录不在回收站里' }, 404);
    }
    return json({ ok: true, message: action === 'restore' ? '已恢复' : '已彻底删除' });
  } catch {
    return json({ ok: false, error: '操作失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
