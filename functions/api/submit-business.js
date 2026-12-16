// POST /api/submit-business — 校友企业名录登记（公开表单）
// multipart/form-data：member_name, business_name, category?, city?,
//   description?, contact?, website?,
//   image?（可多张，最多 9 张，每张 ≤5MB，字段名都叫 image）
// 登记进待审核，理事在管理区通过后才出现在企业名录页。
// businesses 表不存在时自动建；image_keys 列（JSON 数组）不存在时自动加。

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

const MAX_IMAGES = 9;

async function ensureTable(env) {
  await env.DB.prepare(
    `CREATE TABLE IF NOT EXISTS businesses (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       member_name TEXT NOT NULL,
       business_name TEXT NOT NULL,
       category TEXT,
       city TEXT,
       description TEXT,
       contact TEXT,
       website TEXT,
       image_keys TEXT,
       status TEXT NOT NULL DEFAULT 'pending'
         CHECK (status IN ('pending', 'published', 'rejected')),
       created_at TEXT NOT NULL DEFAULT (datetime('now')),
       updated_at TEXT NOT NULL DEFAULT (datetime('now')),
       deleted_at TEXT
     )`
  ).run();
  const { results } = await env.DB.prepare('PRAGMA table_info(businesses)').all();
  if (!(results || []).some((c) => c.name === 'image_keys')) {
    await env.DB.prepare('ALTER TABLE businesses ADD COLUMN image_keys TEXT').run();
  }
}

export async function onRequestPost(context) {
  const { env } = context;
  let form;
  try { form = await context.request.formData(); } catch {
    return json({ ok: false, error: '请用表单提交' }, 400);
  }
  const memberName = String(form.get('member_name') || '').trim();
  const businessName = String(form.get('business_name') || '').trim();
  const category = String(form.get('category') || '').trim();
  const city = String(form.get('city') || '').trim();
  const description = String(form.get('description') || '').trim();
  const contact = String(form.get('contact') || '').trim();
  let website = String(form.get('website') || '').trim();
  if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;

  if (!memberName || memberName.length > 50) return json({ ok: false, error: '请填写校友姓名' }, 400);
  if (!businessName || businessName.length > 100) return json({ ok: false, error: '请填写企业名称' }, 400);
  if (description.length > 500) return json({ ok: false, error: '简介请控制在 500 字以内' }, 400);
  if (website.length > 300) return json({ ok: false, error: '网址太长' }, 400);

  const files = form.getAll('image').filter((f) => f && typeof f !== 'string' && f.size > 0);
  if (files.length > MAX_IMAGES) {
    return json({ ok: false, error: '图片最多 ' + MAX_IMAGES + ' 张' }, 400);
  }
  const imageKeys = [];
  if (files.length) {
    if (!env.MEDIA_BUCKET) {
      return json({ ok: false, error: '图片存储还没配置，请先不带图片登记，或联系理事会。' }, 503);
    }
    for (const file of files) {
      if (!ALLOWED_TYPES[file.type]) {
        return json({ ok: false, error: '图片只支持 JPG / PNG / WebP / GIF' }, 400);
      }
      if (file.size > 5 * 1024 * 1024) {
        return json({ ok: false, error: '每张图片不能超过 5 MB，请先压缩一下' }, 400);
      }
    }
    const ym = new Date().toISOString().slice(0, 7);
    for (const file of files) {
      const rand = [...crypto.getRandomValues(new Uint8Array(8))]
        .map((b) => b.toString(16).padStart(2, '0')).join('');
      const key = 'businesses/' + ym + '/' + Date.now().toString(36) + '-' + rand + '.' + ALLOWED_TYPES[file.type];
      try {
        await env.MEDIA_BUCKET.put(key, file.stream(), {
          httpMetadata: { contentType: file.type },
        });
        imageKeys.push(key);
      } catch {
        return json({ ok: false, error: '图片上传失败，请稍后再试' }, 500);
      }
    }
  }

  try {
    await ensureTable(env);
    await env.DB.prepare(
      `INSERT INTO businesses (member_name, business_name, category, city, description, contact, website, image_keys)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(memberName, businessName, category || null, city || null,
      description || null, contact || null, website || null,
      imageKeys.length ? JSON.stringify(imageKeys) : null).run();
    return json({ ok: true, message: '登记已收到，理事审核通过后会出现在企业名录页。' });
  } catch {
    return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
