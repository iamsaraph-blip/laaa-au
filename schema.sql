-- ============================================================
-- 兰州大学澳洲校友会 laaa.au — D1 建表脚本
-- 数据库名：laaa-db
-- 执行方式（Cloudflare Dashboard 或 Wrangler）：
--   npx wrangler d1 execute laaa-db --file=./schema.sql --remote
--   或在 Dashboard > Workers & Pages > D1 > laaa-db > Console 里粘贴执行
-- 时区：Australia/Melbourne（时间统一存 UTC，展示时转 AEDT/AEST）
-- ============================================================

-- 会员：由校友本人通过网站入会申请表自助注册录入
-- 注意：没有现有名单导入，不要往这里手工编造会员
CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                    -- 姓名
  graduation_year INTEGER NOT NULL,      -- 毕业年份，例如 2005
  faculty TEXT NOT NULL,                 -- 院系，例如 管理学院 / 文学院
  city TEXT NOT NULL,                    -- 所在城市，例如 Melbourne / Sydney
  wechat TEXT,                           -- 微信号（仅理事可见，不公开）
  email TEXT NOT NULL,                   -- 邮箱（仅理事可见，不公开；用于联系）
  visibility TEXT NOT NULL DEFAULT 'name_year'
    CHECK (visibility IN ('name_year', 'name_faculty_city', 'private')),
  -- 公开范围：
  --   name_year          = 仅公开姓名 + 毕业年份
  --   name_faculty_city  = 公开姓名 + 院系 + 城市 + 毕业年份
  --   private            = 不公开，仅理事可见
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  -- 审核状态：pending 待审核 / approved 已通过 / rejected 未通过
  note TEXT,                             -- 申请备注（校友留言 / 理事备注）
  reviewed_by TEXT,                      -- 审核人（理事姓名或管理员账号）
  reviewed_at TEXT,                      -- 审核时间（UTC，ISO 8601）
  email_opt_in INTEGER NOT NULL DEFAULT 1,
  -- 是否同意接收校友会群发邮件：1 同意 / 0 已退订（退订后不再群发）
  unsubscribe_token TEXT,                -- 退订用随机 token，申请时生成；老会员首次发信时生成
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 活动
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,                   -- 活动标题
  description TEXT,                      -- 活动介绍
  event_date TEXT NOT NULL,              -- 活动日期时间（UTC，ISO 8601；展示转 Melbourne 时间）
  location TEXT,                         -- 地点，例如 Melbourne CBD（待理事发布时填写）
  capacity INTEGER,                      -- 人数上限，NULL = 不限
  registration_deadline TEXT,            -- 报名截止（UTC，ISO 8601）
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published', 'cancelled')),
  -- 草稿 draft 不对外显示；只有 published 才出现在网站上
  created_by TEXT,                       -- 发布人（理事姓名或管理员账号）
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 活动报名
CREATE TABLE IF NOT EXISTS event_registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id INTEGER NOT NULL REFERENCES events(id),
  name TEXT NOT NULL,                    -- 报名人姓名
  email TEXT NOT NULL,                   -- 报名人邮箱
  wechat TEXT,                           -- 报名人微信（可选）
  guests INTEGER NOT NULL DEFAULT 0,     -- 随行人数（0 = 仅本人）
  note TEXT,                             -- 备注，例如 饮食要求
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 新闻动态
CREATE TABLE IF NOT EXISTS news (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,                   -- 标题
  summary TEXT,                          -- 摘要
  body TEXT,                             -- 正文（纯文本或 Markdown，展示时按纯文本处理；
                                          -- 微信同步来的正文是已清洗的 HTML，body_html=1 时按 HTML 渲染）
  body_html INTEGER NOT NULL DEFAULT 0,  -- 1 = body 是已清洗的 HTML（微信同步），0 = 纯文本（手工发布）
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'published')),
  -- 只有 published 才出现在网站上
  published_at TEXT,                     -- 发布时间（UTC，ISO 8601）
  created_by TEXT,                       -- 发布人（理事姓名或管理员账号；微信同步时为文章作者）
  wechat_article_id TEXT,                -- 微信文章去重键：freepublish 的 article_id + 下标
  wechat_url TEXT,                       -- 微信原文链接（mp.weixin.qq.com/s/...）
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 微信同步状态（键值表：access_token、token_expires_at、上次同步时间/结果）
-- access_token 由固定 IP 服务器上的刷新脚本写入（见 /api/admin/wechat-token），
-- 有效期 2 小时；同步接口从这里读 token，不直接调微信拿 token。
CREATE TABLE IF NOT EXISTS wechat_sync_state (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 管理员（理事）
-- 一期 MVP：管理员登录先用共享密钥 ADMIN_TOKEN（见 wrangler.toml / README），
-- 本表记录“谁是理事、谁做了哪次审核/发布”，便于多人共同审核时留痕。
-- 二期再做每人独立账号 + 登录。
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                    -- 理事姓名
  email TEXT NOT NULL UNIQUE,            -- 理事邮箱
  role TEXT NOT NULL DEFAULT 'council',  -- council 理事 / super 超级管理员
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);


-- 群发邮件活动（一次群发 = 一条记录）
CREATE TABLE IF NOT EXISTS email_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,                 -- 邮件主题
  body TEXT NOT NULL,                    -- 邮件正文（纯文本，展示时换行转段落）
  created_by TEXT,                       -- 发送人（理事姓名）
  total_recipients INTEGER NOT NULL DEFAULT 0,  -- 筛选出的收件人数
  sent_count INTEGER NOT NULL DEFAULT 0,        -- 已成功发出数
  failed_count INTEGER NOT NULL DEFAULT 0,      -- 失败数
  status TEXT NOT NULL DEFAULT 'sending'
    CHECK (status IN ('sending', 'sent', 'partial', 'failed')),
  -- sending 进行中 / sent 全部发完 / partial 因免费额度停下、还有人没发 / failed 未发出
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 群发邮件逐封发送记录（每人一封，不用 CC/BCC）
CREATE TABLE IF NOT EXISTS email_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER,                   -- 所属群发活动；测试邮件为 NULL
  member_id INTEGER,                     -- 收件会员 id；测试邮件为 NULL
  email TEXT NOT NULL,                   -- 收件邮箱
  status TEXT NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'failed')),
  resend_id TEXT,                        -- Resend 返回的邮件 id，用于查投递状态
  error TEXT,                            -- 失败原因（Resend 返回的错误信息）
  sent_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 索引：D1 按扫描行数计费，读 500 万行/天。没有索引的查询
-- 在大表上很容易把额度烧掉，所以下面这些索引是必需的，
-- 不是可选项。
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_members_status_visibility
  ON members(status, visibility);
CREATE INDEX IF NOT EXISTS idx_members_graduation_year
  ON members(graduation_year);
CREATE INDEX IF NOT EXISTS idx_members_city
  ON members(city);
CREATE INDEX IF NOT EXISTS idx_members_email
  ON members(email);
CREATE INDEX IF NOT EXISTS idx_events_status_date
  ON events(status, event_date);
CREATE INDEX IF NOT EXISTS idx_registrations_event
  ON event_registrations(event_id);
CREATE INDEX IF NOT EXISTS idx_registrations_email
  ON event_registrations(email);
CREATE INDEX IF NOT EXISTS idx_news_status_published
  ON news(status, published_at);
CREATE INDEX IF NOT EXISTS idx_sends_campaign
  ON email_sends(campaign_id);
CREATE INDEX IF NOT EXISTS idx_sends_email_sent
  ON email_sends(email, sent_at);
CREATE INDEX IF NOT EXISTS idx_sends_sent_at
  ON email_sends(sent_at);
CREATE INDEX IF NOT EXISTS idx_members_unsubscribe_token
  ON members(unsubscribe_token);
CREATE UNIQUE INDEX IF NOT EXISTS idx_news_wechat_article
  ON news(wechat_article_id);

-- ============================================================
-- D1 免费额度（Cloudflare Workers Free，2026 年核对）
--   读：每天 500 万行
--   写：每天 10 万行
--   存储：账户共 5 GB，单个库最多 500 MB
--   每天额度 UTC 0 点重置；超限后查询直接报错，不降速
-- 照片、文件不要存 D1：单行最大 2 MB，放 R2。
-- 校友会几百到几千人、一天几百次访问，这个额度远远够用。
-- 若将来超出，升级 Workers Paid（每月 5 美元起）即可，不用换库。
-- ============================================================

-- ============================================================
-- 微信同步迁移（2026-12-05）
-- 已有数据库在 D1 Console 里单独跑一次；新库不用跑（上面建表已包含）。
-- ============================================================
-- ALTER TABLE news ADD COLUMN body_html INTEGER NOT NULL DEFAULT 0;
-- ALTER TABLE news ADD COLUMN wechat_article_id TEXT;
-- ALTER TABLE news ADD COLUMN wechat_url TEXT;
-- CREATE TABLE IF NOT EXISTS wechat_sync_state (
--   key TEXT PRIMARY KEY,
--   value TEXT,
--   updated_at TEXT NOT NULL DEFAULT (datetime('now'))
-- );
-- CREATE UNIQUE INDEX IF NOT EXISTS idx_news_wechat_article ON news(wechat_article_id);

-- ============================================================
-- 已有数据库迁移（2026-12-05，群发邮件功能）
-- 只对 2026-12-05 之前建好的老库跑一次；新库不用跑，
-- 因为上面 CREATE TABLE members 里已经包含这两列。
-- 说明：SQLite 没有 ADD COLUMN IF NOT EXISTS，所以这两行在
-- 文件里是注释形式，不会随整文件一起执行——整文件重跑
-- 不会报错。已有数据库（2026-12-05 之前建好的老库）请把
-- 下面两行复制到 D1 Console 单独执行一次；新库不用执行，
-- 因为上面 CREATE TABLE members 里已经包含这两列。
-- ============================================================
-- ALTER TABLE members ADD COLUMN email_opt_in INTEGER NOT NULL DEFAULT 1;
-- ALTER TABLE members ADD COLUMN unsubscribe_token TEXT;

-- ============================================================
-- 文章/会员管理迁移（2026-12-05）
-- 已有数据库在 D1 Console 里单独跑一次；新库不用跑（下面建表已包含）。
-- 作用：理事在管理区删掉一篇微信同步来的文章后，记下它的
-- wechat_article_id，下次同步时不再把它拉回来。
-- ============================================================
-- CREATE TABLE IF NOT EXISTS wechat_deleted_ids (
--   wechat_article_id TEXT PRIMARY KEY,
--   deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
-- );
CREATE TABLE IF NOT EXISTS wechat_deleted_ids (
  wechat_article_id TEXT PRIMARY KEY,
  deleted_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ============================================================
-- 理事登录迁移（2026-12-05）
-- 已有数据库在 D1 Console 里单独跑一次；新库不用跑（下面建表已包含）。
-- admin_users：理事登录账号，密码用 PBKDF2 加盐哈希存，
-- 格式 pbkdf2$迭代次数$盐(base64)$哈希(base64)，明文密码不落地。
-- ============================================================
-- CREATE TABLE IF NOT EXISTS admin_users (
--   username TEXT PRIMARY KEY,
--   display_name TEXT NOT NULL,
--   password_hash TEXT NOT NULL,
--   failed_attempts INTEGER NOT NULL DEFAULT 0,
--   locked_until TEXT,
--   created_at TEXT NOT NULL DEFAULT (datetime('now')),
--   updated_at TEXT NOT NULL DEFAULT (datetime('now'))
-- );
CREATE TABLE IF NOT EXISTS admin_users (
  username TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
