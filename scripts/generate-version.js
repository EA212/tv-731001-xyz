// 自动生成版本号与构建时间
// 版本格式: YYYY.MM.DD.短commit哈希 (例: 2026.06.11.2059bb0)
// 构建时间单独以 ISO UTC 写入，页面按访问者本地时区显示到秒（24 小时制）。

const fs = require('fs');
const { execSync } = require('child_process');

const now = new Date();
const pad = value => String(value).padStart(2, '0');
const dateStr = `${now.getFullYear()}.${pad(now.getMonth() + 1)}.${pad(now.getDate())}`;

// 获取短 commit 哈希
let commitHash = 'local';
try {
  commitHash = execSync('git rev-parse --short HEAD', { encoding: 'utf-8' }).trim();
} catch (error) {
  // 如果没有 git 信息，使用 'local'
  console.log('⚠️ 无法获取 Git commit 哈希，使用 "local" 作为版本标识');
}

const version = `${dateStr}.${commitHash}`;
// 构建机时区不可控，存 UTC；展示时再转本地，跨时区看到的时间才不会错位。
const builtAt = now.toISOString();

console.log('📝 生成版本号:', version);
console.log('🕒 构建时间:', `${dateStr} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`, `(${builtAt})`);

const envContent = [
  `NEXT_PUBLIC_BUILD_VERSION=${version}`,
  `NEXT_PUBLIC_BUILD_TIME=${builtAt}`,
].join('\n') + '\n';

fs.writeFileSync('.env.production', envContent, 'utf-8');

console.log('✅ 版本号与构建时间已写入 .env.production 文件');
console.log('📦 文件内容:', envContent.trim());
