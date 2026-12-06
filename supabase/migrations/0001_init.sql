-- 현장점검 통합관리 서비스: 1단계 기본 스키마 (로그인 없음)
-- Supabase 대시보드 > SQL Editor 에 붙여 넣고 한 번 실행합니다.
--
-- 접근 방식: 로그인 기능이 없으므로 브라우저는 DB 에 직접 접근하지 않습니다.
-- 모든 테이블에 RLS 를 켜고 정책을 두지 않아 anon 키로는 아무것도 읽거나 쓸 수 없게 하고,
-- Next.js 서버만 service_role 키로 DB 를 다룹니다.
--
-- 회차 분리 원칙: 점검 결과는 회차별 대상지(round_targets)에 붙고, 모든 회차 데이터는 round_id 로 묶입니다.

-- ───────── 공통 타입 ─────────
create type round_status as enum ('active', 'closed');
create type target_status as enum ('done', 'incomplete', 'on_hold'); -- 완료/미완료/보류. 점검 전 대상지는 '미완료' (0003 에서 기본값 변경)
create type geocode_status as enum ('pending', 'success', 'multiple', 'failed', 'manual');
create type route_end_mode as enum ('return_to_start', 'end_at_last');

-- ───────── 회차 ─────────
create table rounds (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  start_date date,
  end_date date,
  status round_status not null default 'active',
  copied_from_round_id uuid references rounds(id) on delete set null,
  locked boolean not null default false,
  created_at timestamptz not null default now()
);

-- ───────── 엑셀 업로드 ─────────
create table upload_batches (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  file_name text not null,
  file_path text,                -- Storage 'uploads' 버킷 안의 원본 파일 경로
  sheet_name text,
  header_row int not null default 1,
  column_map jsonb not null default '{}'::jsonb, -- {"address": "소재지", "name": "업소명", ...}
  headers jsonb not null default '[]'::jsonb,    -- 원본 엑셀 열 순서 보존
  row_count int not null default 0,
  created_at timestamptz not null default now()
);

-- ───────── 대상지 마스터 (회차 간 이력 묶음용) ─────────
create table sites (
  id uuid primary key default gen_random_uuid(),
  site_key text not null unique, -- 관리번호 또는 정리된 주소
  name text,
  address text,
  lat double precision,
  lng double precision,
  created_at timestamptz not null default now()
);

-- ───────── 회차별 대상지 ─────────
create table round_targets (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  batch_id uuid references upload_batches(id) on delete set null,
  site_id uuid references sites(id) on delete set null,
  row_no int,
  name text,
  address_raw text,
  address_clean text,
  lat double precision,
  lng double precision,
  geocode_status geocode_status not null default 'pending',
  geocode_candidates jsonb,
  raw_data jsonb not null default '{}'::jsonb, -- 원본 엑셀 행 전체
  status target_status not null default 'on_hold',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index round_targets_round_idx on round_targets(round_id);
create index round_targets_round_status_idx on round_targets(round_id, status);
create index round_targets_site_idx on round_targets(site_id);

-- ───────── 점검 결과 (회차 대상지 1건당 1건) ─────────
-- 로그인이 없으므로 담당자는 입력 화면에서 이름을 직접 적습니다(브라우저에 기억).
create table inspection_results (
  id uuid primary key default gen_random_uuid(),
  round_target_id uuid not null unique references round_targets(id) on delete cascade,
  status target_status not null,
  result_text text,
  note text,
  inspected_at timestamptz not null default now(),
  inspector_name text,
  updated_at timestamptz not null default now()
);

create table result_photos (
  id uuid primary key default gen_random_uuid(),
  result_id uuid not null references inspection_results(id) on delete cascade,
  storage_path text not null, -- Storage 'photos' 버킷 경로
  width int,
  height int,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

-- ───────── 방문 계획 ─────────
create table route_plans (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references rounds(id) on delete cascade,
  title text,
  start_name text,
  start_lat double precision,
  start_lng double precision,
  end_mode route_end_mode not null default 'end_at_last',
  total_distance_m int,
  total_duration_s int,
  has_estimate boolean not null default false,
  created_at timestamptz not null default now()
);

create table route_stops (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references route_plans(id) on delete cascade,
  round_target_id uuid not null references round_targets(id) on delete cascade,
  seq int not null,
  leg_distance_m int,
  leg_duration_s int,
  is_estimate boolean not null default false,
  unique (plan_id, seq)
);

-- ───────── 좌표 변환 캐시 ─────────
create table geocode_cache (
  address_clean text primary key,
  lat double precision,
  lng double precision,
  result jsonb,
  updated_at timestamptz not null default now()
);

-- ───────── 결과 저장 시 대상지 현재 상태 동기화 ─────────
create or replace function public.sync_target_status()
returns trigger language plpgsql as $$
begin
  update round_targets set status = new.status, updated_at = now() where id = new.round_target_id;
  return new;
end; $$;
create trigger inspection_results_sync_status
  after insert or update of status on inspection_results
  for each row execute function public.sync_target_status();

-- ───────── 잠긴 회차 수정 방지 (서버 코드 실수까지 DB 에서 막음) ─────────
create or replace function public.block_locked_round()
returns trigger language plpgsql as $$
declare
  rid uuid;
  is_locked boolean;
begin
  if tg_table_name = 'round_targets' or tg_table_name = 'upload_batches' or tg_table_name = 'route_plans' then
    rid := coalesce(new.round_id, old.round_id);
  elsif tg_table_name = 'inspection_results' then
    select round_id into rid from round_targets where id = coalesce(new.round_target_id, old.round_target_id);
  elsif tg_table_name = 'result_photos' then
    select t.round_id into rid from inspection_results r join round_targets t on t.id = r.round_target_id
      where r.id = coalesce(new.result_id, old.result_id);
  end if;
  select locked into is_locked from rounds where id = rid;
  if coalesce(is_locked, false) then
    raise exception '잠긴 회차의 데이터는 수정할 수 없습니다.';
  end if;
  return coalesce(new, old);
end; $$;

create trigger lock_round_targets before insert or update or delete on round_targets
  for each row execute function public.block_locked_round();
create trigger lock_upload_batches before insert or update or delete on upload_batches
  for each row execute function public.block_locked_round();
create trigger lock_route_plans before insert or update or delete on route_plans
  for each row execute function public.block_locked_round();
create trigger lock_inspection_results before insert or update or delete on inspection_results
  for each row execute function public.block_locked_round();
create trigger lock_result_photos before insert or update or delete on result_photos
  for each row execute function public.block_locked_round();

-- ───────── RLS: 켜고 정책 없음 = anon 키로 접근 불가, 서버(service_role)만 접근 ─────────
alter table rounds enable row level security;
alter table upload_batches enable row level security;
alter table sites enable row level security;
alter table round_targets enable row level security;
alter table inspection_results enable row level security;
alter table result_photos enable row level security;
alter table route_plans enable row level security;
alter table route_stops enable row level security;
alter table geocode_cache enable row level security;

-- ───────── 사진·원본 엑셀 저장소 (비공개 버킷, 서버가 서명 URL 로 제공) ─────────
insert into storage.buckets (id, name, public) values ('uploads', 'uploads', false) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
