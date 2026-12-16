# 兰州大学澳洲校友会网站 laaa.au — 部署指南（一期 MVP）

中文部署指南。时区：Australia/Melbourne。费用：Cloudflare 免费版，$0。

> **重要说明：Muse 这边的 Cloudflare 连接是只读的，不能直接帮你部署。**
> 下面每一步都需要你本人在 Cloudflare Dashboard 里操作：建项目、建数据库、绑定、加域名、上传文件。
> Muse 只能把文件准备好、把步骤写清楚，不能替你点部署。

## 一、这个文件夹里有什么

| 文件 | 作用 |
|---|---|
| `index.html` + `about.html` + `org.html` + `news.html` + `highlights.html` + `join.html` + `directory.html` + `contact.html` + `admin.html` | 网站前端（分页面）：首页、关于、组织架构、新闻、校友华彩、入会申请、会员名录、联系我们、理事管理区。各页面引用相对路径的 `style.css` / `site.js`，部署时整个文件夹一起上传 |
| `images/founding-group.jpg` + `founding-flag.jpg` + `founding-speech.jpg` + `founding-outdoor.jpg` | 关于页成立仪式照片（4 张，2025-08-15 悉尼成立仪式）：大合影、授旗仪式、致辞现场、仪式后合影。户外合影底部的华为水印条已裁掉，致辞竖图已裁掉上方空墙和下方座椅；单张均在 500KB 以内。图片是二进制文件，不能走 push-files 快照推送，用网页上传进仓库（2026-12-07，提交 e03addd）。 |
| `email.html` | 理事群发邮件页：选收件人、写主题正文、预览、发测试邮件、正式群发 |
| `unsubscribe.html` | 退订页：收件人点邮件底部的退订链接后打开，确认退订 |
| `functions/api/admin/send-email.js` | 群发邮件后端：调 Resend API 逐封发送，记发送记录，管每天/每月额度 |
| `functions/api/admin/email-recipients.js` | 群发前查预计收件人数和剩余额度（不返回邮箱列表） |
| `functions/api/unsubscribe.js` | 退订接口：按 token 把会员的 email_opt_in 置 0 |
| `style.css` | 全站共用样式，改一处全站生效 |
| `site.js` | 全站共用 JS（日期格式化、转义、新闻/会员卡片渲染） |
| `schema.sql` | D1 数据库建表脚本（含会员、新闻、管理员，以及群发邮件的 `email_campaigns` / `email_sends` 表） |
| `functions/api/apply.js` | 入会申请提交 |
| `functions/api/directory.js` | 公开会员名录（仅已审核 + 本人同意公开） |
| `functions/api/news.js` | 新闻列表（仅已发布） |
| `functions/api/admin/pending.js` | 待审核申请列表（理事用） |
| `functions/api/admin/review-member.js` | 审核：通过 / 拒绝会员（理事用） |
| `functions/api/admin/publish-news.js` | 发布新闻（理事用） |
| `wrangler.toml` | Pages + D1 绑定配置（`database_id` 需换成真实值，或在 Dashboard 里绑定） |
| `.gitignore` | 不要提交敏感信息（密钥、本地 Wrangler 状态等） |

没有编造的内容：网站里没有假理事姓名、没有假新闻。
上线初期新闻、名录都是空状态，等理事发布、校友注册审核通过后才会出现。

## 二、准备工作

1. 一个 Cloudflare 账号（免费即可），登录 <https://dash.cloudflare.com>
2. 域名 `laaa.au` 已注册（你已注册好）
3. 本文件夹的全部文件（`*.html`、`style.css`、`site.js`、`schema.sql`、`functions/`、`wrangler.toml`）

## 三、第一步：建 D1 数据库，跑建表脚本

1. 打开 Cloudflare Dashboard，左侧选 **Workers & Pages → D1 SQL Database**（或搜索 D1）。
2. 点 **Create**，数据库名填 `laaa-db`，选离澳洲近的位置（系统默认即可），创建。
3. 点进 `laaa-db`，选 **Console**，把本文件夹 `schema.sql` 的全部内容粘贴进去，点执行。
   - 成功后应有 8 张表：`members`、`news`、`wechat_sync_state`、`admins`、`email_campaigns`、`email_sends`、`wechat_deleted_ids`、`admin_users`。（活动相关的 `events` / `event_registrations` 表已于 2026-12-05 从 schema.sql 移除，活动发布和报名改走微信；线上 D1 里旧表还在，但已无代码调用。）
   - 也可以用命令行：`npx wrangler d1 execute laaa-db --file=./schema.sql --remote`
4. 记下数据库 ID（在 D1 数据库详情页能看到），后面 `wrangler.toml` 里要用；如果全程用 Dashboard 绑定，也可以不填。

**D1 免费额度（已核对 Cloudflare 官方文档）：每天读 500 万行、写 10 万行、单个库最多 500 MB、账户共 5 GB。**
每天额度在 UTC 0 点重置。照片、文件不要存 D1（单行最大 2 MB），以后照片放 R2。
校友会几百到几千人、一天几百次访问，这个额度远远够用。将来如果超出，升级 Workers Paid（每月 5 美元起）即可，不用换库。

## 四、第二步：建 Pages 项目，上传网站

二选一，用哪种都行：

**方法 A：Dashboard 直接上传（最简单，不用命令行）**
1. Dashboard 左侧选 **Workers & Pages → Create → Pages → Upload assets**。
2. 项目名填 `laaa-au`，把本文件夹的全部文件（`*.html`、`style.css`、`site.js`、`functions/` 文件夹、`wrangler.toml` 等）一起上传，点 **Deploy site**。
3. 部署成功后会给你一个 `laaa-au.pages.dev` 的临时地址，先用它测试。

**方法 B：连 Git 仓库（以后改网站更方便）**
1. 把本文件夹推到 GitHub / GitLab 仓库。
2. Dashboard → Workers & Pages → Create → Pages → Connect to Git，选仓库和 `laaa-au` 项目。
3. 构建设置：Framework preset 选 None，Build command 留空，Build output directory 留空（或填 `.`）。
4. 点部署。以后改任意页面或 `style.css` 再推到仓库，网站自动重新部署。

## 五、第三步：绑定 D1、设置管理员密钥

这一步不做，表单提交会失败。

1. 打开 Pages 项目 `laaa-au` → **Settings → Functions → D1 database bindings**，点 **Add binding**：
   - Variable name：`DB`
   - D1 database：选 `laaa-db`
   - 保存后点 **Redeploy**（重新部署一次，绑定才生效）。
2. 同一项目 → **Settings → Variables and Secrets → Add**：
   - 变量名：`ADMIN_TOKEN`
   - 值：一串理事共用的长随机密码（建议用密码管理器生成 32 位以上，例如 `openssl rand -base64 32` 的结果）
   - 类型选 **Secret**（加密保存），保存后同样要点 **Redeploy**。
   - 把这个密钥私下发给各位理事，不要写进网站代码、不要发到公开群里。
   - 如果以后换人或怀疑泄露，在这里改掉再重新部署即可。
3. 如果你在 `wrangler.toml` 里填了 `database_id`，也要换成真实的 D1 ID；只用 Dashboard 绑定时可以不填。

## 六、第四步：把 laaa.au 接到 Cloudflare

1. 在 Cloudflare Dashboard 点 **Add site**（或 **Add a domain**），输入 `laaa.au`，选 **Free** 计划。
2. Cloudflare 会给你两个 nameserver，例如 `xxx.ns.cloudflare.com`，记下来。
3. 去你注册 `laaa.au` 的注册商后台（域名是在哪里注册的，就去哪里），把域名的 nameserver 改成 Cloudflare 给你的那两个，保存。
   - 注意：是改 nameserver，不是改 A 记录。改完后 DNS 由 Cloudflare 接管。
   - 生效一般几分钟到几小时，最长 24 小时。
4. 回到 Cloudflare，确认 `laaa.au` 状态变为 Active。
5. 打开 Pages 项目 `laaa-au` → **Custom domains → Set up a custom domain**，输入 `laaa.au`，保存；再加一个 `www.laaa.au`（可选，同样指向这个项目）。
6. 等几分钟，访问 <https://laaa.au>，应能打开网站首页。

## 七、验证上线（按顺序测一遍）

1. 打开 <https://laaa.au>，首页、关于、组织架构、新闻、校友华彩、入会、名录、联系都能打开，手机上也能正常看。
2. 新闻、名录一开始都是空状态（“暂无新闻 / 暂无公开会员”），这是正常的，说明没有假数据。
3. 在入会申请表里用你自己的信息提交一次（入学年份、院系、城市、邮箱都要填），应提示“申请已提交，等待理事审核”。
4. 打开 <https://laaa.au/admin.html> 理事管理区，输入 ADMIN_TOKEN 和你的姓名，点“查看待审核申请”，应能看到你刚提交的申请，点“通过”。
5. 打开 <https://laaa.au/directory.html>，会员名录里应出现你（显示姓名、入学年份、院系和城市）。
6. 在管理区发布一条测试新闻，确认新闻列表能用；确认无误后可删除测试内容（在 D1 Console 里执行 `DELETE FROM news WHERE id = ?;` 等，或等理事正式发布后覆盖）。
7. 把 ADMIN_TOKEN 发给其他理事，告诉他们管理区在 <https://laaa.au/admin.html>。
8. 群发邮件测试（已按第十四节设好 RESEND_API_KEY 后）：打开 <https://laaa.au/email.html>，填密钥和姓名，查一次预计收件人数，先给自己发一封测试邮件，确认能收到再正式群发。

**理事共同审核流程：** 校友提交申请 → 任何一位理事在管理区看到待审核 → 点通过/拒绝并填自己的姓名留痕 → 通过且本人同意公开的才进名录。新闻同理，任何一位理事都能发布，发布人姓名会显示在内容上。

## 八、日常维护

- **备份：** 定期在 D1 数据库页导出，或用 `npx wrangler d1 export laaa-db --remote --output=backup.sql`。
- **改内容：** 新闻、审核都在网站管理区（`/admin.html`）操作，不用改代码。改页面文字/样式才需要改对应的 `*.html` 或 `style.css` 后重新部署。
- **不要提交到公开仓库的东西：** ADMIN_TOKEN、D1 的真实 ID 以外的密钥、`.dev.vars`、`.wrangler/`（见 `.gitignore`）。
- **出问题时：** 先看 Dashboard → Pages → Deployments 的部署日志和 Functions 日志；表单提交失败多半是 D1 没绑定或没重新部署。

## 九、一期不做的功能（二期）

以下功能一期 MVP 没有，需要时再做，不要以为上线就有：

1. **登录后的完整名录：** 一期名录只显示公开信息，没有登录、没有站内私信。想联系某位校友，先通过理事会转达。
3. **邮件通知：** 已做群发邮件（见第十四节）：理事在管理区给已审核、同意接收的会员群发活动通知和新闻，走 Resend 免费版。审核结果、活动变动的单封自动通知还没做，仍靠理事人工通知。
4. **每人独立管理员账号：** 一期理事共用一个 ADMIN_TOKEN，靠填写姓名留痕；二期再做每人独立登录和权限。
5. **会费 / 收费：** 按你的要求，一期不收费，没有支付功能。
6. **活动照片相册：** 一期没有上传照片功能，照片放 R2 + 相册页是二期。

## 十、常见问题

- **表单提交提示“提交失败”：** 多半是 D1 没绑定或改了设置后没点 Redeploy。按第五步检查绑定和 ADMIN_TOKEN。
- **打开 laaa.au 还是旧页面 / 打不开：** nameserver 刚改完还没生效，等几小时再试；也可以先用 `laaa-au.pages.dev` 那个临时地址测试网站本身是否正常。
- **想换管理员密钥：** 在 Settings → Variables and Secrets 里改 ADMIN_TOKEN，重新部署，旧密钥立即失效。

## 十一、版本管理（推荐用 Git + Pages 自动部署）

**首选：Git 仓库 + Connect to Git**
1. 在 GitHub（或 GitLab）建一个 Private 私有仓库，把本文件夹全部文件推上去。不要用 Public 公开仓库。
2. Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git，选这个仓库，项目名 `laaa-au`。
3. 构建设置：Framework preset 选 None，Build command 留空，Build output directory 留空（或 `.`）。
4. 以后改网站：本地改文件 → `git commit` 写清楚改了什么（例如“首页 hero 文案微调”）→ `git push`，Cloudflare 自动重新部署，不用手动上传。
5. 分支建议：`main` 分支就是正式站 `laaa.au`；想试大改动时新建一个分支（例如 `preview-redesign`），Cloudflare 会自动给这个分支一个预览地址（`xxx.laaa-au.pages.dev`），看好没问题再合并到 `main`。

**没有 Git 时的退路：Dashboard 手动上传**
- 每次改完把整个文件夹重新上传一次，Cloudflare 会生成一个新 Deployment，旧的 Deployment 还在 Deployments 列表里。
- 出问题回滚：Deployments 里找到上一个好的版本 → 点进去 → Redeploy / Rollback，几分钟就回到上一版，不用重新传文件。
- 手动上传没有改动记录，所以本地文件夹要自己做版本：每次大改前把文件夹复制一份，名字带日期，例如 `laaa-website-2026-12-05`，或打个 zip 存好。

**版本管理通用规则**
- 代码和内容分开管：页面/样式/接口是代码，用 Git 管；新闻、会员是数据，存在 D1 里，用下面的备份办法管，不要把数据写进 HTML 里。
- 改数据库结构（`schema.sql`）前，先备份 D1，再改。加字段用 `ALTER TABLE`，不要删表重建。
- 每次部署前记一下改了什么、为什么改，出问题时能快速定位是哪次部署出的事。

## 十二、部署注意事项

1. **先测临时地址，再挂正式域名：** 第一次和每次大改，先用 `laaa-au.pages.dev` 打开，首页、每个页面、手机显示、表单都点一遍，没问题再确认 `laaa.au`。
2. **改了绑定和密钥一定要 Redeploy：** D1 绑定、ADMIN_TOKEN 这些设置改完不会自动生效，必须在 Pages 项目里点 Redeploy 重新部署一次，否则表单会提交失败。
3. **整文件夹一起上传，别漏文件：** `style.css`、`site.js`、`functions/` 漏任何一个，网站就会像之前那样没样式或接口报错。上传前检查文件列表是否齐全。
4. **密钥绝不进仓库、绝不进代码：** ADMIN_TOKEN 只放在 Dashboard → Variables and Secrets（Secret 类型），不要写进 `wrangler.toml`、不要写进 HTML/JS、不要发到公开群。D1 的真实 database_id 可以放 `wrangler.toml`，但 ADMIN_TOKEN 不行。
5. **不要直接在正式站上试：** 试新功能用分支预览地址或 `pages.dev`，确认好再合并到 `main` / 部署到 `laaa.au`。
6. **改 nameserver 后等生效：** 换 nameserver 后 DNS 生效一般几分钟到几小时，最长 24 小时。这期间 `laaa.au` 可能打不开或还是旧页面，先用 `pages.dev` 测试网站本身。
7. **部署后检查清单：** 首页样式正常 → 每个页面能打开 → 提交一次入会申请 → 管理区审核通过 → 名录出现 → 发布一条测试新闻。都通过才算这次部署成功。

## 十三、整站备份建议

整站分三部分备份，缺哪部分都不能完整恢复：

**1. 代码（页面、样式、接口、配置）—— 用 Git**
- 主备份：GitHub / GitLab 私有仓库，每次改动都 commit + push。
- 第二份：本地电脑一份完整文件夹；第三份：定期（例如每月一次，或每次大改后）把文件夹打 zip，存到你的 QNAP NAS 或另一块硬盘上。
- 恢复：从 Git 仓库重新 clone 一份，或解压 zip，就能重新部署。

**2. 数据（D1 数据库：会员、新闻）—— 定期导出**
- 导出命令：`npx wrangler d1 export laaa-db --remote --output=backup-YYYY-MM-DD.sql`
- 频率建议：平时每月一次；办大型活动前、改数据库结构前、换管理员前，各多做一次。
- 导出文件和代码分开存，不要只放同一台电脑，最好也放一份到 NAS。
- D1 自带的 Time Travel 免费版只能回退 7 天，不能当备份用，只能应急。
- 恢复测试：每半年拿一次备份，在 Dashboard 新建一个测试 D1 库（例如 `laaa-db-test`）导入，看能不能正常打开，确认备份不是坏的。

**3. 账号和配置—— 记在密码管理器里**
- Cloudflare 账号、域名注册商账号、GitHub 账号、ADMIN_TOKEN，都存在 Dashlane 里，不要只记在聊天记录或某个文件里。
- DNS 记录：在 Cloudflare → 域名 → DNS 里截图或导出一份，存在 NAS 上。万一域名要迁走，照着这份能重建。
- 部署清单：把这份 README 和每次的部署步骤留好，新理事接手时照着做就行。

**一句话总结：** 代码靠 Git，数据靠定期导出，账号靠密码管理器，三样都有，网站丢了也能在半天内重建。

## 十四、会员邮件群发（Resend 免费版）

群发邮件走 Resend，不走 Cloudflare 自带的发信（Cloudflare 免费发信只允许发给已验证的收件人，不适合群发；以前网上说的 MailChannels 免费也已取消）。

**免费额度：每天最多 100 封、每月最多 3000 封。** 超过当天额度会停下，剩下的第二天再来本页继续发（同一批自动接着发，不会重复）。会员超过 100 人时一次群发要分几天，或升级 Resend Pro（每月 $20、5 万封）。

### 设置步骤（只需做一次）

1. **注册 Resend：** 打开 <https://resend.com> 注册免费账号（不用信用卡）。
2. **添加并验证域名：** Resend 后台 → Domains → Add Domain，输入 `laaa.au`。Resend 会给出几条 DNS 记录（SPF、DKIM、DMARC），去 Cloudflare Dashboard → 域名 `laaa.au` → DNS，把这几条记录加上，等 Resend 显示 Verified（一般几分钟到几小时）。
   - 注意：发件域名必须验证，否则邮件发不出去或进垃圾箱。验证的是发信身份，不影响网站本身的 DNS。
3. **创建 API Key：** Resend 后台 → API Keys → Create API Key，权限选 Sending access，复制下来（只显示一次，丢了要重新建）。
4. **在 Cloudflare 里设置 Secret：** 打开 Pages 项目 `laaa-au` → Settings → Variables and Secrets → Add：
   - 变量名：`RESEND_API_KEY`，值：上一步复制的 Key，类型选 **Secret**。
   - 发件人不用另设，默认是“兰州大学澳大利亚校友会 <info@laaa.au>”；想改发件名或地址，在同一页加一个普通变量 `EMAIL_FROM`（例如 `兰州大学澳洲校友会 <newsletter@laaa.au>`，域名必须是已验证的 `laaa.au`）。
   - API Key 绝不写进代码、绝不提交到 Git、绝不发到公开群。
5. **Redeploy：** 改完 Secret 后在 Pages 项目里点 **Redeploy** 重新部署一次，否则新 Secret 不生效。
6. **跑数据库迁移：** 如果数据库是 2026-12-05 之前建好的老库，在 D1 Console 里执行 `schema.sql` 文末注释里的两行 `ALTER TABLE`（给 members 加 `email_opt_in` / `unsubscribe_token` 列），再执行一遍整文件建 `email_campaigns` / `email_sends` 表。新库直接跑整文件即可，迁移行不用跑。

### 理事使用流程

1. 打开 <https://laaa.au/email.html>，填 ADMIN_TOKEN 和自己的姓名。
2. 选收件人：全部会员，或按城市、入学年份筛选；点“查看预计收件人数”，只显示人数，不显示邮箱列表。
3. 写主题和正文（纯文本，换行自动分段，发送时自动套进藏青+鎏金邮件模板，和注册确认/欢迎邮件同一套），点“预览”看效果。
4. 先填自己的邮箱发一封测试邮件，确认能收到、样式和退订链接都没问题。
5. 点“正式发送”。每人单独收到一封，不会看到别人的邮箱。系统按每天 100 封的额度自动分批，页面会显示“已发 X/Y 封”，没发完会自动接着发；当天额度用完会停下，第二天再来本页继续发同一批。

### 合规要求（澳洲反垃圾邮件法 Spam Act）

- 只发给已审核通过、且在入会时勾选“同意接收校友会邮件”的会员；退订过的（email_opt_in=0）自动排除。
- 每封邮件底部都有发件人说明（兰州大学澳大利亚校友会 laaa.au）和退订链接，收件人点链接后立即退订，不用再联系理事。
- 不要买名单、不要给没入会的人群发；群发内容只发校友会自己的活动和新闻，不要发商业广告。

## 十五、微信公众号同步到新闻栏（单向：微信 → 网站）

公众号上发文章后，网站新闻栏自动出现同一篇文章，不用在网站上再发一遍。同步只拉取、不推送：网站上手工发布的新闻不会发到公众号。

### 前提条件（缺一不可）

1. **公众号已认证（企业主体号）。** 微信从 2025 年 7 月起收回了个人主体账号和未认证企业号的发布接口权限，只有已认证的企业号能调 `freepublish/batchget`。服务号本身是企业主体，还要确认做过微信认证（后台“设置与开发 → 公众号设置”里看认证信息）。
2. **有一台固定 IP 的服务器跑 token 刷新脚本。** 微信拿 access_token 的接口会查服务器 IP 白名单，Cloudflare 出口 IP 是轮换的、加不进白名单，所以拿 token 这一步不能在 Cloudflare 上做。拿 token 之后调发布列表接口不查 IP，同步本身在 Cloudflare 上跑。
   - 固定 IP 的机器可以是家里的 NAS/小主机（Docker 里跑个 Node 容器 + cron），或一台固定 IP 的 VPS。家里宽带 IP 偶尔会变，变了之后 token 会拿不到（报 61004），要去公众号后台把新 IP 加进白名单。
3. **平时发文章走草稿箱“发布”。** `freepublish/batchget` 只列出走草稿箱“发布”的文章；走“群发”推送出去的文章，官方接口可能列不出来，这是微信平台的限制。

### 架构

```
固定 IP 服务器（NAS/VPS），每 60 分钟跑一次
  scripts/wechat-token-refresh.mjs
    → POST https://api.weixin.qq.com/cgi-bin/stable_token 拿 access_token（有效期 2 小时）
    → POST https://laaa.au/api/admin/wechat-token 把 token 存进 D1（wechat_sync_state 表）
Cloudflare Pages Functions
  POST /api/admin/sync-wechat（管理区“立即同步”按钮，或以后接定时触发）
    → 读 D1 里的 token
    → POST https://api.weixin.qq.com/cgi-bin/freepublish/batchget 拉已发布列表
    → 新文章清洗 HTML 后写入 news 表（status='published'，wechat_article_id 去重）
    → 网站新闻栏自动显示
  GET /api/admin/wechat-status（管理区看 token 是否有效、上次同步时间）
```

- 去重：`news.wechat_article_id`（微信 article_id + 下标）有唯一索引，同一篇文章不会重复同步；已删除的文章跳过。
- 正文：微信正文是 HTML，同步时先过白名单清洗（只留段落、标题、列表、加粗、链接、图片等安全标签，去掉脚本、样式、事件处理），`body_html=1` 存进 news 表，前端按 HTML 渲染；手工发布的新闻仍是纯文本。
- 图片：文章里的图片目前直接引用微信 CDN（mmbiz.qpic.cn）的链接，大多数情况能正常显示；如果以后发现图片打不开，再做下载到 R2 替换链接那一步。
- 多图文：一篇发布里有多篇文章时，每篇各同步成一条新闻。

### 设置步骤（只需做一次）

1. **公众号后台拿 AppID / AppSecret：** 公众号管理员登录 mp.weixin.qq.com → 设置与开发 → 基本配置，复制 AppID 和 AppSecret（AppSecret 只有管理员扫码才能查看/重置，运营者看不到）。
   - AppSecret 是密码级密钥：只放服务器环境变量里，不要写进代码、不要进 git、不要发到群里。
2. **加 IP 白名单：** 同一页“IP 白名单”里加上跑 token 刷新脚本那台机器的公网 IP（家里的宽带 IP 或 VPS 的 IP）。
3. **跑 D1 迁移：** 在 D1 Console 里执行 `schema.sql` 文末“微信同步迁移”注释里的语句（给 news 加 `body_html` / `wechat_article_id` / `wechat_url` 三列，建 `wechat_sync_state` 表和唯一索引）。新库直接跑整文件即可。
4. **部署 token 刷新脚本：** 把 `scripts/wechat-token-refresh.mjs` 放到固定 IP 的机器上，设好四个环境变量 `WECHAT_APPID`、`WECHAT_APPSECRET`、`ADMIN_TOKEN`、`SITE_URL=https://laaa.au`，用 cron 每 60 分钟跑一次。先手动跑一次，看日志输出“access_token 已刷新并保存”。
5. **验证：** 打开 <https://laaa.au/admin.html>，填 ADMIN_TOKEN，点“查看同步状态”，应显示 token 有效；点“预览可同步文章”，应列出公众号已发布的文章；确认无误点“立即同步”，再打开 <https://laaa.au/news.html> 看文章是否出现。

### 理事使用流程

- 平时不用管：token 脚本每小时自动刷新，理事在管理区点“立即同步”就能把新文章拉下来；也可以每次发完文章顺手点一次同步。
- 首次同步前建议先点“预览可同步文章”，确认列出的都是想同步的文章（注意：群发推送的文章可能不在列表里）。
- 同步过来的文章和手工发布的新闻一样显示在新闻栏，标题下方有“在微信公众号阅读原文”链接。

### 出问题先看哪里

- 管理区显示“access_token 未配置或已过期”：token 刷新脚本没跑，或跑的机器 IP 变了没加白名单。先去那台机器上看脚本日志，再去公众号后台确认 IP 白名单。
- 同步返回微信接口错误 48001：公众号没有发布接口权限，一般是没认证或认证过期。
- 同步返回 61004：调 token 的机器 IP 不在白名单（这个错只会出现在刷新脚本那边，不会出现在网站同步接口）。
- 预览列表是空的：可能文章都是走“群发”推送的，接口列不出来；改走草稿箱“发布”后再试。

## 十六、图文编辑器与图片上传（R2）

管理区发布新闻用的是内置的 Quill 富文本编辑器（CDN 加载）：标题、加粗、斜体、列表、引用、链接、图片都能在编辑框里直接排版，不用写 HTML。图片点工具栏的图片按钮上传，存在 Cloudflare R2（免费 10 GB，图片走站内地址 `/media/news/<key>`，桶不用开公开访问）。

### 设置步骤（只需做一次）

1. **建 R2 桶：** Cloudflare Dashboard → R2 → Create bucket，名字 `laaa-media`，地区默认即可。不用开公开访问（Public access 不开）。
2. **绑定到 Pages：** Dashboard → Pages → laaa-au → Settings → Functions → R2 bucket bindings → Add binding，变量名 `MEDIA_BUCKET`，选桶 `laaa-media`，保存。
3. **Redeploy：** 绑定后要点一次 Redeploy（Deployments 里对最新部署点 Retry deployment），不然新绑定不生效。
4. **D1 迁移：** 在 D1 Console 执行 `schema.sql` 文末“文章/会员管理迁移”里的语句（建 `wechat_deleted_ids` 表；已有库才需要，新库直接跑整文件）。

### 理事使用流程

- 发布新闻：管理区 → 发布新闻 → 在编辑器里写正文，点图片按钮选本地图片上传，插到文章里；点“发布新闻”即公开。
- 编辑文章：文章管理 → 找到文章 → 编辑，改完点“保存修改”。
- 下架/重新上架：文章管理里点“下架”，文章就不再对外显示（数据还在）；点“重新上架”恢复。
- 删除文章：点“删除”，数据彻底删掉。微信同步来的文章删了后，下次同步不会再把它拉回来。

### 出问题先看哪里

- 图片上传报“图片存储（R2）还没绑定”：R2 绑定没加上，或加了没 Redeploy，按上面 2–3 步做。
- 编辑器没出现、只有个纯文本框：浏览器打不开 Quill 的 CDN（cdn.quilljs.com），刷新再试；纯文本框也能正常发新闻，只是没有排版和插图。
- 图片上传报“只支持 JPG / PNG / WebP / GIF”或“不能超过 5 MB”：换格式或先压缩图片再传。

## 十七、文章管理与会员管理（管理区）

### 文章管理

管理区 → 文章管理 → 加载文章列表。能看到全部新闻（含已下架的、微信同步来的），每篇显示发布时间、状态（已发布/已下架）、来源（微信同步/手工）、发布人。可以编辑、下架/重新上架、删除。删掉的微信文章不会再被同步拉回来。

### 会员管理

管理区 → 会员管理 → 选“全部会员 / 待审核 / 已通过 / 已拒绝”加载列表。能看到每个会员的全部信息：姓名、入学年份、院系、城市、微信、邮箱、公开范围、群发邮件意愿（同意接收/已退订）、申请时间、审核人。可以：

- **编辑资料：** 点“编辑资料”，改姓名、入学年份、院系、城市、微信、邮箱、公开范围、状态、备注，保存即生效。
- **通过/拒绝：** 待审核的会员可直接点“通过”或“拒绝”（需要顶部填好审核人姓名，会记审核记录）。
- **删除：** 点“删除”彻底删掉该会员（名录和群发名单里都不会再有他）。

注意：会员的邮箱、微信只在管理区显示，网站名录上显示姓名、入学年份、院系和城市，不会泄露邮箱和微信。

## 十八、理事登录（用户名 + 密码）

管理区不用每次输管理员密钥了：理事用自己的用户名和密码登录一次，浏览器会记住，之后打开管理区直接就能用（审核、发布时留痕的姓名自动取登录账号的姓名）。

### 原理

登录接口 `POST /api/admin/login` 校验用户名密码，通过后把理事共用的 ADMIN_TOKEN 返回给浏览器，前端存在浏览器里（勾“记住我”存在 localStorage，关浏览器还在；不勾存在 sessionStorage，关标签页就没了）。之后调管理接口还是按老样子带 `X-Admin-Token`，所以其他接口一行代码都不用改；token 刷新脚本、API 直调也都不受影响。

密码存在 D1 的 `admin_users` 表里，用 PBKDF2（10 万次、SHA-256、随机盐）哈希后存，明文密码只在登录请求里出现一次，不落地。连续 5 次输错锁 15 分钟。

### 设置步骤（只需做一次）

1. **D1 迁移：** 在 D1 Console 执行 `schema.sql` 文末“理事登录迁移”里的语句（建 `admin_users` 表）。
2. **建第一个账号：** 打开 <https://laaa.au/admin.html>，在“创建 / 重置理事账号”里填管理员密钥 + 想用的用户名（3–32 位，小写字母、数字、`_`、`-`）+ 姓名 + 密码（至少 8 位），点“保存账号”。
3. **登录：** 在上面“理事登录”里输用户名和密码，勾上“记住我”，点登录。登录成功后管理区的功能卡片才会出现，并自动加载待审核申请。

### 理事使用流程

- 每位理事一个账号：要给其他理事建账号，在“创建 / 重置理事账号”里填管理员密钥 + 他的用户名、姓名、密码，保存就行。
- 密码忘了：同样在这里，用管理员密钥 + 那个用户名 + 新密码保存一次，就是重置密码。
- 换电脑/换浏览器要重新登录一次；点“退出登录”会清除浏览器里存的密钥。
- 群发邮件页（email.html）也会自动用管理区登录时存好的密钥和姓名，不用再输。

### 出问题先看哪里

- 登录报“用户名或密码不正确”：检查用户名是不是小写（登录时会自动转小写），密码有没有输错；连续输错 5 次会锁 15 分钟。
- 建账号报“管理员密钥不正确”：建账号那一步要填的密钥是 Cloudflare 里设的 ADMIN_TOKEN，不是登录密码。
- 登录报“未配置 ADMIN_TOKEN”：Dashboard 里 ADMIN_TOKEN 没设好，先按 §5 检查。

## 十九、待审核入会提醒（新申请即时邮件 + 每天一次）

有人提交入会申请后，理事会收到提醒邮件，才知道要去审核。分两部分：

1. **即时提醒：** 申请提交成功后，`functions/api/apply.js` 立刻用 Resend 给管理员发一封邮件（收件人默认 `luzh.au@gmail.com`，可在 Pages 里设 Secret `ADMIN_NOTIFY_EMAIL` 改收件人），写明申请人的姓名、入学年份、院系、城市、微信、邮箱、备注，并附管理区链接。提醒邮件只尽力发：没配 `RESEND_API_KEY` 或发送失败，都不影响申请本身（申请已入库，管理区照常能看到）。
2. **每天一次：** 只要还有没处理的申请，每天早上发一封汇总提醒，列出全部待审核申请人。`functions/api/cron/pending-reminder.js`（POST，需专用密钥请求头 `X-Cron-Secret`，也接受管理员密钥 `X-Admin-Token`）查 `members` 里 `status='pending'` 的申请：没有就不发邮件；有就发一封。每天的定时调用由 GitHub Actions 跑（`.github/workflows/pending-reminder.yml`，每天 22:00 UTC，即第二天早上 09:00 AEDT 夏令时 / 08:00 AEST 冬令时）。

### 设置步骤（只需做一次）

1. **Resend（两部分共用）：** 按 §14 把 Resend 配好——注册、验证 `laaa.au`、建 API Key、在 Pages Settings 里设 Secret `RESEND_API_KEY`、Redeploy。没配好之前提醒邮件发不出去（申请本身不受影响）。
2. **专用密钥 `CRON_SECRET`（每天一次那部分用）：** 定时任务不用管理员密钥，用一个专用密钥，只能触发提醒邮件。两边设同一个值：Cloudflare Pages → Settings → Variables and Secrets 里加 Secret `CRON_SECRET`（设完 Redeploy）；GitHub 仓库 `iamsaraph-blip/laaa-au` → Settings → Secrets and variables → Actions → New repository secret，Name 填 `CRON_SECRET`，Value 填同一个值。值只存在两边的 Secrets 里，不进代码、不进仓库。

### 测试

- **即时提醒：** 提交一次真实的入会申请，管理员邮箱应立刻收到“新的入会申请”；管理区通过或拒绝掉这条测试申请即可。
- **每天一次：** GitHub 仓库 → Actions → “待审核入会提醒” → Run workflow 手动触发一次；没有待审核申请时会返回“没有待审核的入会申请，不发邮件”，有则发一封汇总提醒。也可以在 Actions 的运行记录里看到每次的返回。

### 出问题先看哪里

- 定时任务在 Actions 里失败、返回 401：`CRON_SECRET` 没设好或两边值不一致（Cloudflare Pages 和 GitHub Secrets 要同一个值），重新设一次，Pages 那边设完记得 Redeploy。
- 返回“未配置 RESEND_API_KEY”：Pages 里 `RESEND_API_KEY` 没设好或没 Redeploy，按 §14 检查。
- 即时提醒没收到：先看管理区里有没有这条申请（有 = 申请成功了，只是邮件没发）；再看 §14 的 Resend 设置；提醒邮件的发送记录记在 `email_sends` 表里（`campaign_id` 为空的那行），能看到是成功还是失败。
- 注意：Resend 发件函数在 `apply.js`、`cron/pending-reminder.js`、`admin/send-email.js`、`admin/review-member.js` 里各有一份（`admin/export.js` 另有一份带附件的），改发件逻辑时同步改。

## 二十、会员邮件（注册确认 + 审核通过欢迎 + 拒绝通知）

申请人自己会收到三封邮件，发件人都是 `info@laaa.au`，样式与网站一致（藏青页眉 + 鎏金线）：

1. **注册确认：** 提交入会申请成功后，`functions/api/apply.js` 立刻给申请人邮箱发一封“已收到您的入会申请”，列出他填的姓名、入学年份、院系、城市，说明审核通过后会公布在名录、结果会邮件通知。
2. **审核通过欢迎：** 理事在管理区点“通过”时，`functions/api/admin/review-member.js` 自动给会员发一封“欢迎加入”，说明名录已公布并附名录/新闻/校友华彩链接。
3. **拒绝通知：** 理事点“拒绝”时，自动给申请人发一封“关于您的入会申请”，说明这次未能通过、欢迎补充信息后重新申请。欢迎/拒绝邮件发没发成功会写在管理区的返回消息里。

三封都是只尽力发：没配 `RESEND_API_KEY` 或发送失败都不影响申请和审核本身。发送记录记在 `email_sends` 表（`campaign_id` 为空，带 `member_id`）。模板文案在两个接口文件里（`registrationEmail` / `approvalEmail` / `rejectionEmail`），邮件外壳 `emailShell` 在 `apply.js`、`admin/review-member.js`、`admin/send-email.js` 三处各有一份，改样式时同步改（群发邮件也套同一模板，理事写纯文本、发送时自动套壳，`email.html` 的预览按模板渲染）。微信群入群方式还没加进欢迎邮件，等二维码有了再补一行。

## 二十一、回收站（软删除）

会员和新闻的删除都是**软删除**：只在行上打 `deleted_at` 标记，不真删。管理区底部的“回收站”卡片能查看已删除的会员和新闻，可以**编辑**（会员用同一套编辑表单；新闻载入上方编辑表单，保存后仍在回收站）、**恢复**（回到原列表，状态不变）、**彻底删除**（真删，找不回来，点之前会确认）。

- 删除后立刻不出现在：公开名录、新闻栏、待审核、会员管理、文章管理、群发收件人、每日待审核提醒——所有查询都排除 `deleted_at` 非空的行。
- 接口：`GET /api/admin/trash`（列表）、`POST /api/admin/trash-action`（`{type:'member'|'news', id, action:'restore'|'purge'}`）。删除仍走原来的 `delete-member` / `delete-news`。
- 微信文章删进回收站时，`wechat_article_id` 记进 `wechat_deleted_ids`，同步不会拉回来；恢复时自动移除该记录；彻底删除时确保记录保留。
- 上线前要在 D1 里跑一次迁移（`schema.sql` 文末有注释版）：

```sql
ALTER TABLE members ADD COLUMN deleted_at TEXT;
ALTER TABLE news ADD COLUMN deleted_at TEXT;
```

## 二十二、低成本改进包（2026-12-16）

- **分享预览：** 8 个公开页面都加了 Open Graph 标签（标题、简介、授旗照片做分享图），链接转发到微信群/社交平台有像样的卡片。
- **联系页：** 公布了联系邮箱 `info@laaa.au`。微信群二维码等理事会提供图片后再放（入会页、欢迎邮件同理）。
- **名录筛选：** 名录页可按关键词（姓名/院系/入学年份）和城市筛选，纯前端过滤公开数据。
- **图片压缩：** 成立仪式照片压到 1280px 宽、约 170K 一张（国内和手机打开更快）。图片文件不能用 push-files 推，换图走 GitHub 网页上传覆盖 `images/` 下同名文件。
- **访问统计：** Cloudflare Web Analytics（免费），在 Dashboard 里给 Pages 项目开启后自动注入统计脚本；国内访客加载不到统计脚本也不影响看页面。
- **数据备份：** `GET /api/admin/export`（管理员密钥）下载 JSON；`POST /api/admin/export?email=1`（管理员密钥或 `X-Cron-Secret`）把备份作为附件发到管理员邮箱。GitHub Actions `weekly-backup.yml` 每周一早上自动发一份。备份含会员邮箱/微信，不要转发；不含 `admin_users`（密码哈希不进备份）。
- **国内访问：** Cloudflare 免费版在大陆无节点，国内访客走香港/日本节点，能打开但较慢；公开页面不加载境外第三方资源。境内加速（China Network）需企业版 + ICP 备案，不做。国内传播主要靠微信公众号。

## 二十三、中等投入包（2026-12-16）

- **会员自助改资料：** `profile.html` 输入注册邮箱 → `POST /api/request-edit-link` 发修改链接（HMAC 签名 token，30 分钟有效，签名密钥用 `ADMIN_TOKEN`，不建表）→ `GET/POST /api/member-self` 查看/保存本人资料（可改公开范围和群发同意，不能改审核状态）。只给已审核会员发，邮箱不存在也返回同样提示防枚举。入口在入会页、名录页和欢迎邮件。token 生成/验证逻辑在 request-edit-link.js 与 member-self.js 各一份，改时同步；邮件外壳又多一份在 request-edit-link.js。
- **校友华彩征稿：** 校友华彩页下方「校友故事」+ 投稿表单（可带一张配图 ≤5MB，存 R2 `highlights/` 前缀）。`POST /api/submit-highlight` 进待审核，`GET /api/highlights` 只出已发布；管理区「校友华彩管理」审核（发布/拒绝/删除进回收站）。`highlights` 表懒迁移（首次投稿自动建）。
- **校友企业名录：** 新页面 `business.html`（导航加「企业名录」），登记表单 + 企业卡片，页面注明校友会不背书。`POST /api/submit-business`、`GET /api/businesses`、管理区「企业名录管理」审核。`businesses` 表懒迁移。
- **回收站** 扩展到投稿和企业登记（`trash.js` / `trash-action.js` 的 type 加 highlight / business）。
- **英文版关于页：** `about-en.html`，关于页底部有 English version 链接；导航仍是中文。
- **sitemap.xml / robots.txt / 404.html：** 方便搜索引擎收录；robots 屏蔽 admin、email、api。
- 章程/财务公开页按 Zhang 2026-12-16 决定暂不做。

## 二十四、多图与新闻置顶（2026-12-16）

- **校友故事多图：** 投稿配图可多选（最多 9 张，每张 ≤5MB），存 R2 `highlights/` 前缀，`highlights.image_keys` 存 JSON 数组（懒迁移加列，`image_key` 保留第一张兼容旧数据）。列表接口返回 `image_urls` 数组，校友华彩页以照片墙显示，管理区审核时看缩略图。审批流程不变（待审核→发布）。
- **企业名录多图：** 登记表单加企业图片（可多选，最多 9 张），`submit-business` 改 multipart，图片存 R2 `businesses/` 前缀，`businesses.image_keys` JSON 数组。企业卡片和管理区审核均显示图片。审批流程不变。
- **新闻置顶：** `news.pinned` 列（懒迁移，ensurePinned 在 api/news.js、admin/news.js、admin/pin-news.js 三处）。管理区文章管理每篇有「置顶/取消置顶」按钮（`POST /api/admin/pin-news`）；公开新闻列表置顶排最前，标题前带「置顶」标签，首页新闻栏同步。
