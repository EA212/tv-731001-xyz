-- 001_hot_snapshot.sql
-- P0：热榜快照落库 + 迁移版本表。
-- 在 EdgeOne Makers PostgreSQL 的「SQL 编辑器」执行一次即可（仅 public schema，无 CREATE EXTENSION）。
-- 幂等：重复执行安全。

create table if not exists schema_migrations (
  version   int         primary key,
  name      text        not null,
  applied_at timestamptz not null default now()
);

-- 热榜快照：同一天同 kind 同 market 只有一条，定时任务重复执行时按主键 upsert 覆盖。
-- payload 为统一结构 { source, generatedAt, items: [{ rank, id, title, year, poster, ... }] }
create table if not exists hot_snapshot (
  date       date        not null,
  kind       text        not null,   -- tmdb_day / tmdb_week / tmdb_month / vod_day_hot / imdb_popular ...
  market     text        not null default 'global', -- global / cn / short
  payload    jsonb       not null default '{}'::jsonb,
  source     text        not null default '',
  created_at timestamptz not null default now(),
  primary key (date, kind, market)
);

create index if not exists hot_snapshot_kind_idx on hot_snapshot (kind, date desc);

insert into schema_migrations (version, name) values (1, '001_hot_snapshot')
  on conflict (version) do nothing;
