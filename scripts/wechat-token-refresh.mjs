#!/usr/bin/env node
// 微信 access_token 刷新脚本 — 必须跑在固定 IP 的服务器上
//
// 为什么不能跑在 Cloudflare 上：
//   微信拿 access_token 的接口会查服务器 IP 白名单，Cloudflare Workers 的
//   出口 IP 是轮换的、加不进白名单，调了会报 61004。拿 token 这一步只能在
//   白名单里的固定 IP 机器上做（例如家里的 NAS/小主机，或一台固定 IP 的 VPS）。
//   拿到 token 之后调 freepublish/batchget 不查 IP，同步本身在 Cloudflare 上跑。
//
// 用法：
//   WECHAT_APPID=wx... WECHAT_APPSECRET=... ADMIN_TOKEN=... SITE_URL=https://laaa.au \
//     node scripts/wechat-token-refresh.mjs
//   AppID/AppSecret 在公众号后台「设置与开发 → 基本配置」里看；
//   ADMIN_TOKEN 是网站理事共用的管理密钥（和 admin.html 里填的同一个）。
//   建议 cron 每 60 分钟跑一次（token 有效期 2 小时，留余量）。
//   容器里跑：把上面四个值写进 .env 或 docker-compose 的 environment，
//   再加一条 cron，例如：0 * * * * /usr/local/bin/node /path/to/wechat-token-refresh.mjs >> /var/log/wechat-token.log 2>&1
//   AppSecret 是公众号的密码级密钥：只放服务器环境变量/secret 文件里，
//   不要写进代码、不要进 git、不要发到群里。

const APPID = process.env.WECHAT_APPID || '';
const SECRET = process.env.WECHAT_APPSECRET || '';
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || '';
const SITE_URL = (process.env.SITE_URL || 'https://laaa.au').replace(/\/$/, '');

if (!APPID || !SECRET || !ADMIN_TOKEN) {
  console.error('缺少环境变量：需要 WECHAT_APPID、WECHAT_APPSECRET、ADMIN_TOKEN（SITE_URL 可选，默认 https://laaa.au）');
  process.exit(2);
}

async function main() {
  // 推荐用 stable_token（POST + JSON），比旧的 GET token 接口稳
  const t = await fetch('https://api.weixin.qq.com/cgi-bin/stable_token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ grant_type: 'client_credential', appid: APPID, secret: SECRET }),
  });
  const tok = await t.json();
  if (!tok.access_token) {
    console.error('拿 access_token 失败：', JSON.stringify(tok));
    console.error('常见原因：AppID/AppSecret 错；这台机器的公网 IP 没加进公众号 IP 白名单（报 61004）。');
    process.exit(1);
  }
  const save = await fetch(SITE_URL + '/api/admin/wechat-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Admin-Token': ADMIN_TOKEN },
    body: JSON.stringify({ access_token: tok.access_token, expires_in: tok.expires_in || 7200 }),
  });
  const saved = await save.json();
  if (!saved.ok) {
    console.error('保存 access_token 到网站失败：', JSON.stringify(saved));
    process.exit(1);
  }
  console.log(new Date().toISOString(), 'access_token 已刷新并保存，有效期到', saved.expires_at);
}

main().catch((e) => {
  console.error('刷新失败：', e && e.message ? e.message : e);
  process.exit(1);
});
