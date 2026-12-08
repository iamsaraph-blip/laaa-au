// GET /api/directory — 公开会员名录
// 只返回同时满足以下两条的会员：
//   status = 'approved'（理事已通过） 且 visibility != 'private'（本人同意公开）
// 微信、邮箱绝不返回。name_year 只返回姓名 + 入学年份；
// name_faculty_city 再多返回院系 + 城市。
// 没有符合条件的会员时返回空数组，前端显示空状态。

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export async function onRequestGet(context) {
  const { env } = context;
  try {
    const { results } = await env.DB.prepare(
      `SELECT id, name, graduation_year, faculty, city, visibility
       FROM members
       WHERE status = 'approved' AND visibility != 'private' AND deleted_at IS NULL
       ORDER BY graduation_year DESC, name ASC
       LIMIT 500`
    ).all();

    const members = (results || []).map((m) => {
      if (m.visibility === 'name_year') {
        return { id: m.id, name: m.name, graduation_year: m.graduation_year };
      }
      return {
        id: m.id,
        name: m.name,
        graduation_year: m.graduation_year,
        faculty: m.faculty,
        city: m.city,
      };
    });
    return json({ ok: true, members });
  } catch (e) {
    return json({ ok: false, error: '名录加载失败，请稍后再试', members: [] }, 500);
  }
}
