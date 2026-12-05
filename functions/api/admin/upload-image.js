// POST /api/admin/upload-image — 上传文章配图（理事用）
// 请求：multipart/form-data，字段名 image，文件一个。
// 需要请求头 X-Admin-Token。
// 图片存进 R2（绑定名 MEDIA_BUCKET，桶 laaa-media），返回站内地址
// /media/news/<key>，由 functions/media/[[path]].js 对外提供访问。
// 限制：只收 jpeg / png / webp / gif，单个文件最大 5 MB。
// R2 绑定要在 Dashboard > Pages > Settings > Functions 里加上，
// 再 Redeploy 一次才生效；没绑会返回明确的错误，不是 500。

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

const ALLOWED_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);
  if (!env.MEDIA_BUCKET) {
    return json({ ok: false, error: '图片存储（R2）还没绑定，请按 README 第十六节在 Dashboard 里绑定 laaa-media 后 Redeploy。' }, 503);
  }

  let form;
  try { form = await context.request.formData(); } catch {
    return json({ ok: false, error: '请用表单上传图片' }, 400);
  }
  const file = form.get('image');
  if (!file || typeof file === 'string' || !ALLOWED_TYPES[file.type]) {
    return json({ ok: false, error: '只支持 JPG / PNG / WebP / GIF 图片' }, 400);
  }
  if (file.size > 5 * 1024 * 1024) {
    return json({ ok: false, error: '图片不能超过 5 MB，请先压缩一下' }, 400);
  }

  const ext = ALLOWED_TYPES[file.type];
  const now = new Date();
  const ym = now.toISOString().slice(0, 7);
  const rand = [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, '0')).join('');
  const key = 'news/' + ym + '/' + Date.now().toString(36) + '-' + rand + '.' + ext;

  try {
    await env.MEDIA_BUCKET.put(key, file.stream(), {
      httpMetadata: { contentType: file.type },
    });
    return json({ ok: true, url: '/media/' + key, key });
  } catch {
    return json({ ok: false, error: '上传失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
