// POST /api/admin/pin-news — 新闻置顶/取消置顶（理事用）
// Body (JSON): { id, pinned: true|false }
// 需要请求头 X-Admin-Token。pinned 列不存在时自动加（懒迁移，
// 同样的 ensurePinned 在 api/news.js 与 admin/news.js 各有一份）。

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

async function ensurePinned(env) {
  const { results } = await env.DB.prepare('PRAGMA table_info(news)').all();
  if (!(results || []).some((c) => c.name === 'pinned')) {
    await env.DB.prepare('ALTER TABLE news ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0').run();
  }
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body;
  try { body = await context.request.json(); } catch { return json({ ok: false, error: '请求体不是有效的 JSON' }, 400); }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: '缺少编号' }, 400);
  const pinned = body.pinned ? 1 : 0;

  try {
    await ensurePinned(env);
    const result = await env.DB.prepare(
      `UPDATE news SET pinned = ?, updated_at = datetime('now')
       WHERE id = ? AND deleted_at IS NULL`
    ).bind(pinned, id).run();
    if (!result.success || result.meta.changes === 0) {
      return json({ ok: false, error: '该新闻不存在或已删除' }, 404);
    }
    return json({ ok: true, message: pinned ? '已置顶，新闻列表最前面显示' : '已取消置顶' });
  } catch {
    return json({ ok: false, error: '操作失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
