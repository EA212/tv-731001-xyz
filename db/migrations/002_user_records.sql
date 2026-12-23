-- 002_user_records.sql
-- P2：个人数据统一信封表。
-- 本地 localStorage 与云端存同一结构（RecordEnvelope）：{ kind, id, schemaVersion, payload, updatedAt }。
-- payload 就是本地 store 的 data 原样（history → WatchEntry[]，settings → Preferences，
-- search → SearchEntry[]，taste 预留），同步 = 原样搬运，换后端 / 导出导入都不需要字段转换。
-- 每类一行：id 固定 'self'（收藏并入 history 的 fav 标志位，不另建 kind）。
-- 在 EdgeOne Makers PostgreSQL 的「SQL 编辑器」执行一次（仅 public schema）。

create table if not exists user_records (
  uid            text        not null,   -- 匿名设备/账号标识（沿用现有 jltv:identity）
  kind           text        not null,   -- history / settings / search / taste
  id             text        not null,   -- 每类固定 'self'
  payload        jsonb       not null default '{}'::jsonb,
  schema_version int         not null default 1,
  updated_at     timestamptz not null default now(),
  primary key (uid, kind, id)
);

create index if not exists user_records_uid_kind_idx
  on user_records (uid, kind, updated_at desc);

insert into schema_migrations (version, name) values (2, '002_user_records')
  on conflict (version) do nothing;
