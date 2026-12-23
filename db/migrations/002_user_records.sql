-- 002_user_records.sql
-- P2：个人数据统一信封表。本地 localStorage 与云端存同一结构（RecordEnvelope），
-- 同步 = 原样搬运 + 按 updatedAt 合并，不做字段转换，迁移 = 导出/导入同一格式。
-- 在 EdgeOne Makers PostgreSQL 的「SQL 编辑器」执行一次（仅 public schema）。

create table if not exists user_records (
  uid            text        not null,   -- 匿名设备/账号标识（沿用现有 jltv:identity）
  kind           text        not null,   -- history / favorite / settings / taste / search
  id             text        not null,   -- 记录内唯一键（影片 id / 关键词 / 固定 'settings' 等）
  payload        jsonb       not null default '{}'::jsonb,
  schema_version int         not null default 1,
  updated_at     timestamptz not null default now(),
  primary key (uid, kind, id)
);

create index if not exists user_records_uid_kind_idx
  on user_records (uid, kind, updated_at desc);
