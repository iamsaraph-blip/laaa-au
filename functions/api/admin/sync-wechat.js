// POST /api/admin/sync-wechat — 把微信公众号已发布文章同步到网站新闻栏
// 单向同步：微信 → 网站。网站上发布的新闻不会回推到微信。
//
// 前置条件（缺一不可，否则返回 ok:false 和中文原因，不写库）：
//   1. 公众号是已认证的企业主体号（2025-07 起个人号/未认证号调不了发布接口）。
//   2. 固定 IP 服务器上的 token 刷新脚本（scripts/wechat-token-refresh.mjs）在跑，
//      已把新鲜 access_token 存进 D1（见 /api/admin/wechat-token）。
//      注意：Cloudflare 出口 IP 不固定、加不进微信 IP 白名单，所以拿 token
//      这一步不能在 Cloudflare 上做，只能在白名单里的固定 IP 机器上做；
//      但拿 token 之后调 freepublish/batchget 不查 IP，可以在 Cloudflare 上跑。
//
// Body (JSON, 全部可选): { dry_run?: boolean, max_pages?: number }
//   dry_run=true 只列出能同步的文章，不写库（首次同步前建议先预览）。
// 需要请求头 X-Admin-Token。
//
// 官方接口：POST /cgi-bin/freepublish/batchget?access_token=...
//   body { offset, count: 20, no_content: 0 }，返回 total_count / item_count /
//   item[].{ article_id, update_time, content.news_item[].
//     { title, author, digest, content, content_source_url, url, is_deleted } }
// 注意：该接口只列出走草稿箱「发布」的文章；走「群发」推送的文章可能列不出来，
// 这是微信平台的限制，不是本站的问题。
//
// 正文处理：微信正文是 HTML。入库前先过一遍白名单清洗（见 sanitizeWechatHtml），
// 只保留安全标签和属性，去掉脚本、样式、事件处理和 data-* 属性；图片只留 https 的
// mmbiz.qpic.cn 链接。body_html=1 表示正文是已清洗的 HTML，前端直接渲染；
// 手工发布的新闻 body_html=0，仍按纯文本渲染。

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

async function getState(env, key) {
  const row = await env.DB.prepare(
    'SELECT value FROM wechat_sync_state WHERE key = ?'
  ).bind(key).first();
  return row ? row.value : null;
}

async function setState(env, key, value) {
  await env.DB.prepare(
    `INSERT INTO wechat_sync_state (key, value, updated_at) VALUES (?, ?, datetime('now'))
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
  ).bind(key, value).run();
}

// ---- 微信正文 HTML 白名单清洗（无 DOM 环境，正则实现）----
// 内容来源是我们自己的已认证公众号，且入库前经过这一 pass；前端仅在
// body_html=1 时把清洗后的 HTML 插进页面。不要放宽白名单。
const ALLOWED_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 'h1', 'h2', 'h3', 'h4',
  'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'span', 'section', 'div',
]);
// 会连内容一起删掉的标签
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|form|video|audio|link|meta|title|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>|<(script|style|iframe|object|embed|form|video|audio|link|meta|title|noscript)\b[^>]*\/?>/gi;

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function sanitizeWechatHtml(html) {
  let out = String(html || '');
  out = out.replace(/<!--[\s\S]*?-->/g, '');
  out = out.replace(DROP_WITH_CONTENT, '');
  // 微信图片的真实地址在 data-src 里，src 常常是占位图；先把它换成 src
  out = out.replace(/<img\b([^>]*)>/gi, (m, attrs) => {
    const ds = attrs.match(/data-src\s*=\s*"([^"]+)"/i);
    const s = attrs.match(/\ssrc\s*=\s*"([^"]+)"/i);
    const real = (ds && ds[1]) || (s && s[1]) || '';
    const alt = attrs.match(/\salt\s*=\s*"([^"]*)"/i);
    if (!/^https:\/\//i.test(real)) return '';
    return '<img src="' + escAttr(real) + '"' + (alt ? ' alt="' + escAttr(alt[1]) + '"' : '') + '>';
  });
  out = out.replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g, (m, tag, attrs) => {
    const t = tag.toLowerCase();
    const closing = m.startsWith('</');
    if (!ALLOWED_TAGS.has(t)) return '';
    if (closing) return '</' + t + '>';
    if (t === 'a') {
      const href = attrs.match(/href\s*=\s*"([^"]+)"/i);
      if (!href || !/^https?:\/\//i.test(href[1])) return '<a>';
      return '<a href="' + escAttr(href[1]) + '" target="_blank" rel="noopener noreferrer">';
    }
    if (t === 'img') return m; // 上一步已处理过，只剩干净的 <img src alt>
    if (t === 'br') return '<br>';
    return '<' + t + '>';
  });
  // 截断：D1 单行最大 2 MB，微信长文一般远小于这个值；超了就截断保入库
  if (out.length > 500000) out = out.slice(0, 500000);
  return out;
}

export async function onRequestPost(context) {
  const { env } = context;
  const err = checkAdmin(env, context.request);
  if (err) return json({ ok: false, error: err }, 401);

  let body = {};
  try { body = await context.request.json(); } catch { body = {}; }
  const dryRun = body.dry_run === true;
  const maxPages = Math.min(Math.max(Number(body.max_pages) || 5, 1), 10);

  try {
    const token = await getState(env, 'access_token');
    const expiresAt = await getState(env, 'token_expires_at');
    if (!token || !expiresAt || new Date(expiresAt).getTime() <= Date.now()) {
      return json({
        ok: false, code: 'NO_TOKEN', inserted: 0, skipped: 0, checked: 0,
        error: '微信 access_token 未配置或已过期。请先确认固定 IP 服务器上的 token 刷新脚本在跑（见 README §15），再点同步。',
      }, 503);
    }

    // 已同步过的文章 id（去重用；新闻量小，全量读出来没问题）
    // 包含理事在管理区删掉的微信文章 id，删了的下次同步不再拉回来
    const existing = new Set();
    const rows = await env.DB.prepare(
      'SELECT wechat_article_id FROM news WHERE wechat_article_id IS NOT NULL'
    ).all();
    for (const r of (rows.results || [])) existing.add(r.wechat_article_id);
    try {
      const deleted = await env.DB.prepare(
        'SELECT wechat_article_id FROM wechat_deleted_ids'
      ).all();
      for (const r of (deleted.results || [])) existing.add(r.wechat_article_id);
    } catch { /* 老库还没建 wechat_deleted_ids 表时忽略，迁移后就有 */ }

    let inserted = 0, skipped = 0, checked = 0, totalCount = 0;
    const found = []; // dry-run 时返回的候选文章
    let stop = false;

    for (let page = 0; page < maxPages && !stop; page++) {
      const offset = page * 20;
      const resp = await fetch(
        'https://api.weixin.qq.com/cgi-bin/freepublish/batchget?access_token=' + encodeURIComponent(token),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offset, count: 20, no_content: 0 }),
        }
      );
      const data = await resp.json();
      if (data.errcode && data.errcode !== 0) {
        const msg = '微信接口返回错误 ' + data.errcode + '：' + (data.errmsg || '');
        await setState(env, 'last_sync_error', msg);
        return json({ ok: false, code: 'WECHAT_API_ERROR', inserted, skipped, checked, error: msg }, 502);
      }
      totalCount = data.total_count || 0;
      const items = data.item || [];
      if (items.length === 0) break;

      for (const item of items) {
        const newsItems = (item.content && item.content.news_item) || [];
        for (let i = 0; i < newsItems.length; i++) {
          const a = newsItems[i];
          if (!a || a.is_deleted) continue;
          checked++;
          const wid = item.article_id + ':' + i;
          const already = existing.has(wid);
          const publishedAt = new Date((item.update_time || 0) * 1000).toISOString();
          const record = {
            wechat_article_id: wid,
            title: (a.title || '').trim(),
            author: (a.author || '').trim(),
            digest: (a.digest || '').trim(),
            url: a.url || '',
            published_at: publishedAt,
            already_synced: already,
          };
          if (already) { skipped++; continue; }
          if (dryRun) { found.push(record); continue; }
          const cleanBody = sanitizeWechatHtml(a.content || '');
          // 原文链接（阅读原文）：有就附在正文末尾
          const bodyHtml = cleanBody
            + (a.content_source_url && a.content_source_url !== a.url
              ? '<p><a href="' + escAttr(a.content_source_url) + '" target="_blank" rel="noopener noreferrer">阅读原文 →</a></p>'
              : '');
          try {
            const r = await env.DB.prepare(
              `INSERT INTO news (title, summary, body, body_html, status, published_at, created_by, wechat_article_id, wechat_url)
               VALUES (?, ?, ?, 1, 'published', ?, ?, ?, ?)`
            ).bind(
              record.title, record.digest || null, bodyHtml,
              publishedAt, record.author || null, wid, record.url || null
            ).run();
            if (r.success) { inserted++; existing.add(wid); }
            else skipped++;
          } catch {
            skipped++; // 并发重复等情况：跳过，不断整个同步
          }
        }
      }
      if (items.length < 20) break;
      // 这一页已经碰到同步过的旧文章，且是按时间倒序排列，后面只会更旧
      if (skipped > 0 && inserted === 0 && page > 0) stop = true;
    }

    const now = new Date().toISOString();
    if (!dryRun) {
      await setState(env, 'last_sync_at', now);
      await setState(env, 'last_sync_inserted', String(inserted));
      await setState(env, 'last_sync_checked', String(checked));
      await setState(env, 'last_sync_error', '');
    }
    return json({
      ok: true, dry_run: dryRun, inserted, skipped, checked,
      total_count: totalCount, articles: dryRun ? found : undefined,
      message: dryRun ? '预览完成，未写入数据库' : ('同步完成，新同步 ' + inserted + ' 篇，已有 ' + skipped + ' 篇跳过'),
    });
  } catch (e) {
    return json({ ok: false, error: '同步失败，请稍后再试', detail: String((e && e.message) || e) }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json({ ok: false, error: '仅支持 POST' }, 405);
  }
  return onRequestPost(context);
}
