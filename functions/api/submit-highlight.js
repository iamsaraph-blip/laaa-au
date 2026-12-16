// POST /api/submit-highlight — 校友华彩投稿（公开表单）
// multipart/form-data：name, graduation_year?, faculty?, title, body, image?（一张图，≤5MB）
// 投稿进待审核，理事在管理区通过后才出现在校友华彩页。
// highlights 表不存在时自动建（懒迁移）。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

const ALLOWED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

async function ensureTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS highlights (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       name TEXT NOT NULL,
       graduation_year INTEGER,
       faculty TEXT,
       title TEXT NOT NULL,
       body TEXT NOT NULL,
       image_key TEXT,
       status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending', 'published', 'rejected')),
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now')),
       deleted_at TEXT
     )`
  ).run();
}

export async function onRequestPost(context) {
  const { env } = context;
  let form;
  try { form = await context.request.formData(); } catch {
    return json({ ok: false, error: '请用表单提交' }, 400);
  }
  const name = String(form.get('name') || '').trim();
  const faculty = String(form.get('faculty') || '').trim();
  const title = String(form.get('title') || '').trim();
  const body = String(form.get('body') || '').trim();
  const yearRaw = Number(form.get('graduation_year'));
  const graduationYear = Number.isInteger(yearRaw) && yearRaw >= 1949 && yearRaw <= 2030
    ? yearRaw : null;

  if (!name || name.length > 50) return json({ ok: false, error: '请填写姓名' }, 400);
  if (!title || title.length > 100) return json({ ok: false, error: '请填写标题（100 字以内）' }, 400);
  if (!body || body.length > 5000) return json({ ok: false, error: '请填写正文（5000 字以内）' }, 400);

  let imageKey = null;
  const file = form.get('image');
  if (file && typeof file !== 'string' && file.size > 0) {
    if (!ALLOWED_TYPES[file.type]) {
      return json({ ok: false, error: '配图只支持 JPG / PNG / WebP / GIF' }, 400);
    }
    if (file.size > 5 * 1024 * 1024) {
      return json({ ok: false, error: '配图不能超过 5 MB，请先压缩一下' }, 400);
    }
    if (!env.MEDIA_BUCKET) {
      return json({ ok: false, error: '图片存储还没配置，请先不带配图投稿，或联系理事会。' }, 503);
    }
    const ext = ALLOWED_TYPES[file.type];
    const ym = new Date().toISOString().slice(0, 7);
    const rand = [...crypto.getRandomValues(new Uint8Array(8))]
      .map((b) => b.toString(16).padStart(2, '0')).join('');
    imageKey = 'highlights/' + ym + '/' + Date.now().toString(36) + '-' + rand + '.' + ext;
    try {
      await env.MEDIA_BUCKET.put(imageKey, file.stream(), {
        httpMetadata: { contentType: file.type },
      });
    } catch {
      return json({ ok: false, error: '配图上传失败，请稍后再试' }, 500);
    }
  }

  try {
    await ensureTable(env);
    await env.DB.prepare(
      `INSERT INTO highlights (name, graduation_year, faculty, title, body, image_key)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(name, graduationYear, faculty || null, title, body, imageKey).run();
    return json({ ok: true, message: '投稿已收到，理事审核通过后会出现在校友华彩页。' });
  } catch {
    return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
