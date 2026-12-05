// POST /api/admin/delete-news — 删除一篇新闻（理事用）
// Body (JSON): { id }
// 需要请求头 X-Admin-Token。
// 如果删的是微信同步来的文章，会把它的 wechat_article_id 记进
// wechat_deleted_ids，下次同步时不再把它拉回来。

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
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少新闻编号' }, 400);

  try {
    const row = await env.DB.prepare(
      'SELECT wechat_article_id FROM news WHERE id = ?'
    ).bind(id).first();
    if (!row) return json({ ok: false, error: '该新闻不存在' }, 404);
    if (row.wechat_article_id) {
      await env.DB.prepare(
        `INSERT OR IGNORE INTO wechat_deleted_ids (wechat_article_id) VALUES (?)`
      ).bind(row.wechat_article_id).run();
    }
    const result = await env.DB.prepare('DELETE FROM news WHERE id = ?').bind(id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该新闻不存在' }, 404);
    }
    return json({ ok: true, message: '已删除' });
  } catch {
    return json({ ok: false, error: '删除失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
