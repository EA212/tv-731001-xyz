-- 003_user_email.sql
-- 邮箱绑定：一个 UID 对应一个邮箱，一个邮箱只归属一个 UID。
-- 只存邮箱哈希（找回时按哈希查）与掩码（面板回显），不落明文邮箱。
-- 由服务端 mail-* 端点独占读写——不要做成 user_records 的 kind：
-- 那个端点允许客户端 PUT 任意枚举内的 kind，加进去就等于允许任何人抢先绑定他人邮箱。
-- 在 EdgeOne Makers PostgreSQL 的「SQL 编辑器」执行一次（仅 public schema）。

create table if not exists user_email (
  uid        text        not null primary key,  -- 沿用现有 UID 口径（src/lib/uid.ts）
  email_hash text        not null unique,       -- sha256('jltv-mail:' || 归一化邮箱)
  email_mask text        not null,              -- 如 ab***@qq.com，仅用于面板回显
  created_at timestamptz not null default now()
);

insert into schema_migrations (version, name) values (3, '003_user_email')
  on conflict (version) do nothing;
