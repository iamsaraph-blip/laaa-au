// POST /api/submit-business — 校友企业名录登记（公开表单）
// Body (JSON): { member_name, business_name, category?, city?, description?,
//   contact?, website? }
// 登记进待审核，理事在管理区通过后才出现在企业名录页。
// businesses 表不存在时自动建（懒迁移）。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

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
  let body;
  try { body = await context.request.json(); } catch {
    return json({ ok: false, error: '请求体不是有效的 JSON' }, 400);
  }
  const memberName = String(body.member_name || '').trim();
  const businessName = String(body.business_name || '').trim();
  const category = String(body.category || '').trim();
  const city = String(body.city || '').trim();
  const description = String(body.description || '').trim();
  const contact = String(body.contact || '').trim();
  let website = String(body.website || '').trim();
  if (website && !/^https?:\/\//i.test(website)) website = 'https://' + website;

  if (!memberName || memberName.length > 50) return json({ ok: false, error: '请填写校友姓名' }, 400);
  if (!businessName || businessName.length > 100) return json({ ok: false, error: '请填写企业名称' }, 400);
  if (description.length > 500) return json({ ok: false, error: '简介请控制在 500 字以内' }, 400);
  if (website.length > 300) return json({ ok: false, error: '网址太长' }, 400);

  try {
    await ensureTable(env);
    await env.DB.prepare(
      `INSERT INTO businesses (member_name, business_name, category, city, description, contact, website)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(memberName, businessName, category || null, city || null,
      description || null, contact || null, website || null).run();
    return json({ ok: true, message: '登记已收到，理事审核通过后会出现在企业名录页。' });
  } catch {
    return json({ ok: false, error: '提交失败，请稍后再试' }, 500);
  }
}

export async function onRequest(context) {
  if (context.request.method !== 'POST') return json({ ok: false, error: '仅支持 POST' }, 405);
  return onRequestPost(context);
}
