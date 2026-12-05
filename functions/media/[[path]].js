// GET /media/* — 对外提供 R2 里的图片（文章配图）
// 文章里的图片地址是 /media/news/<key>，存在 R2（绑定名 MEDIA_BUCKET，
// 桶 laaa-media），这里读出来返回。桶本身不用开公开访问，
// 图片只通过这个接口出去，还能顺手加缓存头。
// 路径里只允许 news/ 开头的图片文件，防止读到桶里别的东西。

export async function onRequestGet(context) {
  const { env, params } = context;
  const parts = params.path || [];
  const key = parts.join('/');

  if (!env.MEDIA_BUCKET) {
    return new Response('图片存储未绑定', { status: 503 });
  }
  if (!/^news\/[0-9-]+\/[A-Za-z0-9._-]+\.(jpg|png|webp|gif)$/i.test(key)) {
    return new Response('Not found', { status: 404 });
  }
  const obj = await env.MEDIA_BUCKET.get(key);
  if (!obj) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('Cache-Control', 'public, max-age=86400');
  return new Response(obj.body, { headers });
}

export async function onRequest(context) {
  if (context.request.method !== 'GET') {
    return new Response('仅支持 GET', { status: 405 });
  }
  return onRequestGet(context);
}
