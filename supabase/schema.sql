-- ═══════════════════════════════════════════════════════════════════════════
--  라이브7080 음악신청 관리 플랫폼 — Supabase schema.sql
--  (본사 관리자 · 협력사 매장(사장님/마스터) · 손님 무로그인 QR · 무대 전광판)
--
--  실행: Supabase 대시보드 → SQL Editor → 이 파일 전체 붙여넣기 → Run
--  구성: 6개 핵심 테이블 + 매장별 store_id 격리 RLS + authenticated/anon GRANT 명시
--        + 주 1회 ELF-919 신곡 동기화 메타 필드 + 테이블당 대기 3곡 제한 트리거
--        + 🔥 앵콜(is_encore, 제한 우회) + 노래비 기준(bundle_songs/bundle_price/single_price)
--
--  데이터 흐름
--   · 본사(platform_owner) : stores / live7080_pricing_config / store_payments(전체) / songs_catalog 관리
--   · 사장님(store_owner)  : 자기 매장(store_id)만 — 진행·집계·정산·QR·이용료·설정
--   · 마스터(staff)        : 자기 매장의 신청곡 큐만 — NOW/NEXT/대기/앵콜/전광판
--   · 손님(anon, 무로그인) : 활성 매장의 곡 DB 검색 + 신청(대기) + 대기열 읽기만
-- ═══════════════════════════════════════════════════════════════════════════

create extension if not exists pgcrypto;

-- ─────────────────────────────────────────────────────────────
-- 1) live7080_pricing_config — 본사 월 요금제 설정 (단일 행 id=1)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.live7080_pricing_config (
  id                   int primary key default 1 check (id = 1),
  basic_fee            int not null default 30000 check (basic_fee >= 0),          -- 월 정액제 베이직
  pro_fee              int not null default 50000 check (pro_fee >= 0),            -- 월 정액제 프로
  setup_fee            int not null default 100000 check (setup_fee >= 0),         -- 초기 셋업비(1회)
  setup_monthly_fee    int not null default 20000 check (setup_monthly_fee >= 0),  -- 셋업제 월 관리비
  default_bundle_songs int not null default 2 check (default_bundle_songs between 1 and 5),
  default_bundle_price int not null default 10000 check (default_bundle_price >= 0),
  default_single_price int not null default 4000 check (default_single_price >= 0),
  updated_by           uuid references auth.users(id) on delete set null,
  updated_at           timestamptz not null default now()
);
insert into public.live7080_pricing_config (id) values (1) on conflict (id) do nothing;

-- ─────────────────────────────────────────────────────────────
-- 2) stores — 입점 협력사(매장). 1호점 존스뮤직라이브카페 + A/B 7080
-- ─────────────────────────────────────────────────────────────
create table if not exists public.stores (
  id                    uuid primary key default gen_random_uuid(),
  slug                  text not null unique check (slug ~ '^[a-z0-9-]{2,32}$'),   -- QR 주소 ?store=jones
  name                  text not null,
  plan                  text not null default 'basic' check (plan in ('basic', 'pro', 'setup')),
  monthly_fee           int not null default 30000 check (monthly_fee >= 0),
  setup_fee             int not null default 0 check (setup_fee >= 0),
  status                text not null default 'active' check (status in ('active', 'paused')),  -- 일시 정지 → 손님 신청 차단
  fair_mode             boolean not null default true,                             -- ⚖️ 공평 순번(라운드로빈)
  max_pending_per_table int not null default 3 check (max_pending_per_table between 1 and 5),   -- 테이블당 최대 대기(기본 3곡)
  table_count           int not null default 15 check (table_count between 1 and 40),
  bundle_songs          int not null default 2 check (bundle_songs between 1 and 10),           -- 노래비: 묶음 곡 수
  bundle_price          int not null default 10000 check (bundle_price >= 0),                   -- 노래비: 묶음 금액
  single_price          int not null default 4000 check (single_price >= 0),                    -- 노래비: 낱곡 단가
  memo                  text not null default '',
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- ─────────────────────────────────────────────────────────────
-- 3) live7080_profiles — 로그인 계정 권한 (auth.users 1:1)
--    platform_owner(본사 관리자) / store_owner(사장님) / staff(마스터)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.live7080_profiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  role       text not null check (role in ('platform_owner', 'store_owner', 'staff')),
  store_id   uuid references public.stores(id) on delete set null,
  name       text not null default '',
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_store_required check (role = 'platform_owner' or store_id is not null)
);

-- ─────────────────────────────────────────────────────────────
-- 4) songs_catalog — ELF-919(엘프 E-919) 공통 수록곡 DB
--    주 1회 신곡 동기화 메타: sync_batch / synced_at / update_ver / source
-- ─────────────────────────────────────────────────────────────
create table if not exists public.songs_catalog (
  id          bigserial primary key,
  elf_no      text not null,                                  -- ELF-919 반주기 곡번호
  title       text not null,
  artist      text not null default '',
  genre       text not null default '7080',
  kind        text not null default '한국' check (kind in ('한국', '팝송', '찬송가')),
  default_key text not null default '원키',
  update_ver  text not null default '기본',                   -- ELF 업데이트 버전(예: 26125-1)
  source      text not null default 'ELF-919',
  is_custom   boolean not null default false,                 -- 본사 수동 추가곡
  active      boolean not null default true,
  sync_batch  text,                                           -- 주간 신곡 동기화 배치 (예: 2027-W01)
  synced_at   timestamptz,                                    -- 마지막 동기화 시각
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (elf_no)
);
create index if not exists songs_catalog_title_idx  on public.songs_catalog (lower(title));
create index if not exists songs_catalog_artist_idx on public.songs_catalog (lower(artist));
create index if not exists songs_catalog_kind_idx   on public.songs_catalog (kind);

-- ─────────────────────────────────────────────────────────────
-- 5) song_requests — 신청곡 큐 (매장별 store_id 격리)
--    is_encore=true → 🔥 앵콜(관리자/MC 전용, 대기 제한 우회, 집계·노래비 포함)
--    pay_status: postpaid 후불(미결제) / prepaid 선불(현금) / paid 결제 완료 / service 서비스(무료)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.song_requests (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  table_no     text not null,
  guest_id     text,                                          -- 손님 브라우저 식별(내 가창 횟수)
  nickname     text not null default '손님',
  elf_no       text not null default '',
  title        text not null,
  artist       text not null default '',
  genre        text not null default '신청',
  key_shift    int not null default 0 check (key_shift between -3 and 3),
  memo         text not null default '',
  status       text not null default 'waiting' check (status in ('waiting', 'singing', 'done', 'skip')),
  is_encore    boolean not null default false,
  pay_status   text not null default 'postpaid' check (pay_status in ('postpaid', 'prepaid', 'paid', 'service')),
  pay_method   text not null default '',
  sort_no      bigint not null default 0,                     -- 대기 순번(작을수록 먼저)
  requested_at timestamptz not null default now(),
  started_at   timestamptz,
  done_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists song_requests_store_status_idx on public.song_requests (store_id, status);
create index if not exists song_requests_table_idx        on public.song_requests (store_id, table_no, status);
create index if not exists song_requests_done_idx         on public.song_requests (store_id, done_at);
create index if not exists song_requests_requested_idx    on public.song_requests (store_id, requested_at desc);

-- ─────────────────────────────────────────────────────────────
-- 6) store_payments — 월별 입점 매장 이용료 (미입금 → 확인 요청 → 입금 확정)
-- ─────────────────────────────────────────────────────────────
create table if not exists public.store_payments (
  id           uuid primary key default gen_random_uuid(),
  store_id     uuid not null references public.stores(id) on delete cascade,
  month        text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  amount       int not null default 0 check (amount >= 0),
  status       text not null default 'unpaid' check (status in ('unpaid', 'requested', 'paid')),
  requested_at timestamptz,
  requested_by text,
  confirmed_at timestamptz,
  confirmed_by text,
  memo         text not null default '',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (store_id, month)
);

-- ─────────────────────────────────────────────────────────────
-- updated_at 자동 갱신
-- ─────────────────────────────────────────────────────────────
create or replace function public.live7080_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists trg_stores_touch on public.stores;
create trigger trg_stores_touch before update on public.stores for each row execute function public.live7080_touch_updated_at();
drop trigger if exists trg_songs_touch on public.songs_catalog;
create trigger trg_songs_touch before update on public.songs_catalog for each row execute function public.live7080_touch_updated_at();
drop trigger if exists trg_requests_touch on public.song_requests;
create trigger trg_requests_touch before update on public.song_requests for each row execute function public.live7080_touch_updated_at();
drop trigger if exists trg_payments_touch on public.store_payments;
create trigger trg_payments_touch before update on public.store_payments for each row execute function public.live7080_touch_updated_at();
drop trigger if exists trg_pricing_touch on public.live7080_pricing_config;
create trigger trg_pricing_touch before update on public.live7080_pricing_config for each row execute function public.live7080_touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- RLS 도우미 함수 (security definer — live7080_profiles 를 안전하게 조회)
-- ─────────────────────────────────────────────────────────────
create or replace function public.live7080_role()
returns text language sql stable security definer set search_path = public as $$
  select role from public.live7080_profiles where id = auth.uid() and active = true
$$;

create or replace function public.live7080_store_id()
returns uuid language sql stable security definer set search_path = public as $$
  select store_id from public.live7080_profiles where id = auth.uid() and active = true
$$;

create or replace function public.live7080_is_platform()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role = 'platform_owner' from public.live7080_profiles where id = auth.uid() and active = true), false)
$$;

create or replace function public.live7080_manages_store(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.live7080_is_platform()
      or exists (select 1 from public.live7080_profiles p
                  where p.id = auth.uid() and p.active = true
                    and p.store_id = p_store and p.role in ('store_owner', 'staff'))
$$;

create or replace function public.live7080_is_store_owner(p_store uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.live7080_profiles p
                  where p.id = auth.uid() and p.active = true
                    and p.store_id = p_store and p.role = 'store_owner')
$$;

grant execute on function public.live7080_role() to authenticated;
grant execute on function public.live7080_store_id() to authenticated;
grant execute on function public.live7080_is_platform() to authenticated;
grant execute on function public.live7080_manages_store(uuid) to authenticated;
grant execute on function public.live7080_is_store_owner(uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────
-- 테이블당 동시 대기(waiting + singing) 제한 트리거 (기본 3곡, 1~5곡)
--    · 손님 신청: stores.max_pending_per_table 도달 시 차단
--    · 🔥 앵콜(is_encore = true): 관리자/MC 전용 — 제한 우회 (RLS로 손님은 is_encore=false 강제)
--    · 가창 완료(done) → 즉시 1칸 풀림
-- ─────────────────────────────────────────────────────────────
create or replace function public.live7080_enforce_pending_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  lim int;
  cnt int;
begin
  if new.is_encore then
    return new;                        -- 🔥 앵콜은 대기 제한을 우회한다
  end if;
  if new.status not in ('waiting', 'singing') then
    return new;
  end if;
  select coalesce(max_pending_per_table, 3) into lim from public.stores where id = new.store_id;
  if lim is null then lim := 3; end if;
  select count(*) into cnt from public.song_requests
   where store_id = new.store_id and table_no = new.table_no and status in ('waiting', 'singing');
  if cnt >= lim then
    raise exception '한 테이블당 최대 %곡까지 대기할 수 있어요. 한 곡 부르신 뒤 다시 신청해 주세요!', lim
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_song_requests_pending_limit on public.song_requests;
create trigger trg_song_requests_pending_limit
  before insert on public.song_requests
  for each row execute function public.live7080_enforce_pending_limit();

-- 사장님은 자기 매장의 현장 설정만 바꿀 수 있다 (요금제·월 이용료·상태·슬러그는 본사 전용)
create or replace function public.live7080_guard_store_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.live7080_is_platform() then
    return new;                        -- SQL Editor / service_role / 본사
  end if;
  if new.status is distinct from old.status
     or new.plan is distinct from old.plan
     or new.monthly_fee is distinct from old.monthly_fee
     or new.setup_fee is distinct from old.setup_fee
     or new.slug is distinct from old.slug then
    raise exception '요금제·월 이용료·운영 상태·슬러그는 본사 관리자만 바꿀 수 있어요.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_stores_guard_owner on public.stores;
create trigger trg_stores_guard_owner
  before update on public.stores
  for each row execute function public.live7080_guard_store_update();

-- ─────────────────────────────────────────────────────────────
-- 집계 뷰 (오늘/이번 주/이번 달 — RLS 상속: security_invoker)
-- ─────────────────────────────────────────────────────────────
create or replace view public.sing_stats with (security_invoker = true) as
select
  r.store_id,
  date_trunc('day', r.done_at)::date as sang_date,
  r.table_no,
  coalesce(nullif(trim(r.nickname), ''), '익명') as nickname,
  r.elf_no,
  r.title,
  r.artist,
  count(*)::int as sing_count,
  count(*) filter (where r.is_encore)::int as encore_count
from public.song_requests r
where r.status = 'done' and r.done_at is not null
group by r.store_id, date_trunc('day', r.done_at)::date, r.table_no,
         coalesce(nullif(trim(r.nickname), ''), '익명'), r.elf_no, r.title, r.artist;

-- ─────────────────────────────────────────────────────────────
-- RLS 활성화
-- ─────────────────────────────────────────────────────────────
alter table public.live7080_pricing_config  enable row level security;
alter table public.stores          enable row level security;
alter table public.live7080_profiles        enable row level security;
alter table public.songs_catalog   enable row level security;
alter table public.song_requests   enable row level security;
alter table public.store_payments  enable row level security;

-- ── live7080_pricing_config ──
drop policy if exists pricing_select on public.live7080_pricing_config;
create policy pricing_select on public.live7080_pricing_config for select to authenticated using (true);
drop policy if exists pricing_platform_write on public.live7080_pricing_config;
create policy pricing_platform_write on public.live7080_pricing_config for all to authenticated
  using (public.live7080_is_platform()) with check (public.live7080_is_platform());

-- ── stores ── (손님 화면·전광판도 매장 이름/상태/설정을 읽어야 하므로 anon select 허용 — 민감정보 없음)
drop policy if exists stores_public_read on public.stores;
create policy stores_public_read on public.stores for select to anon, authenticated using (true);
drop policy if exists stores_platform_write on public.stores;
create policy stores_platform_write on public.stores for all to authenticated
  using (public.live7080_is_platform()) with check (public.live7080_is_platform());
drop policy if exists stores_owner_update_own on public.stores;
create policy stores_owner_update_own on public.stores for update to authenticated
  using (public.live7080_is_store_owner(id)) with check (public.live7080_is_store_owner(id));

-- ── live7080_profiles ──
drop policy if exists profiles_read_own on public.live7080_profiles;
create policy profiles_read_own on public.live7080_profiles for select to authenticated
  using (id = auth.uid() or public.live7080_is_platform());
drop policy if exists profiles_platform_write on public.live7080_profiles;
create policy profiles_platform_write on public.live7080_profiles for all to authenticated
  using (public.live7080_is_platform()) with check (public.live7080_is_platform());

-- ── songs_catalog ── (ELF-919 공통 곡 DB: 읽기는 모두, 쓰기는 본사만)
drop policy if exists songs_public_read on public.songs_catalog;
create policy songs_public_read on public.songs_catalog for select to anon, authenticated using (true);
drop policy if exists songs_platform_write on public.songs_catalog;
create policy songs_platform_write on public.songs_catalog for all to authenticated
  using (public.live7080_is_platform()) with check (public.live7080_is_platform());

-- ── song_requests ──
drop policy if exists requests_select_scope on public.song_requests;
create policy requests_select_scope on public.song_requests for select to anon, authenticated
  using (
    public.live7080_manages_store(store_id)
    or exists (select 1 from public.stores s where s.id = store_id and s.status = 'active')
  );
-- 손님(anon): 활성 매장에 '대기' 상태로만 신청 — is_encore/pay_status/status 조작 불가
drop policy if exists requests_guest_insert on public.song_requests;
create policy requests_guest_insert on public.song_requests for insert to anon
  with check (
    status = 'waiting'
    and is_encore = false
    and pay_status = 'postpaid'
    and exists (select 1 from public.stores s where s.id = store_id and s.status = 'active')
  );
-- 매장 사장님·마스터(진행 콘솔): 자기 매장 큐 전체 관리 (🔥 앵콜 is_encore=true 포함)
drop policy if exists requests_staff_insert on public.song_requests;
create policy requests_staff_insert on public.song_requests for insert to authenticated
  with check (public.live7080_manages_store(store_id));
drop policy if exists requests_staff_update on public.song_requests;
create policy requests_staff_update on public.song_requests for update to authenticated
  using (public.live7080_manages_store(store_id)) with check (public.live7080_manages_store(store_id));
drop policy if exists requests_staff_delete on public.song_requests;
create policy requests_staff_delete on public.song_requests for delete to authenticated
  using (public.live7080_manages_store(store_id));

-- ── store_payments ── (다른 가게·본사 전체 매출은 절대 안 보임)
drop policy if exists payments_read_scope on public.store_payments;
create policy payments_read_scope on public.store_payments for select to authenticated
  using (public.live7080_is_platform() or store_id = public.live7080_store_id());
drop policy if exists payments_platform_write on public.store_payments;
create policy payments_platform_write on public.store_payments for all to authenticated
  using (public.live7080_is_platform()) with check (public.live7080_is_platform());
-- 사장님: 자기 가게 한 줄만 '미입금 ↔ 확인 요청'으로 바꿀 수 있다 ('입금 확정'은 본사만)
drop policy if exists payments_owner_request on public.store_payments;
create policy payments_owner_request on public.store_payments for update to authenticated
  using (public.live7080_is_store_owner(store_id) and status in ('unpaid', 'requested'))
  with check (public.live7080_is_store_owner(store_id) and status in ('unpaid', 'requested'));
drop policy if exists payments_owner_insert on public.store_payments;
create policy payments_owner_insert on public.store_payments for insert to authenticated
  with check (public.live7080_is_store_owner(store_id) and status in ('unpaid', 'requested'));

-- ─────────────────────────────────────────────────────────────
-- GRANT 명시 (Supabase 기본 권한에 기대지 않고 표로 못 박음)
-- ─────────────────────────────────────────────────────────────
grant usage on schema public to anon, authenticated;

revoke all on public.live7080_pricing_config from anon, authenticated;
grant select, insert, update, delete on public.live7080_pricing_config to authenticated;

revoke all on public.stores from anon, authenticated;
grant select on public.stores to anon, authenticated;
grant insert, update, delete on public.stores to authenticated;

revoke all on public.live7080_profiles from anon, authenticated;
grant select, insert, update, delete on public.live7080_profiles to authenticated;

revoke all on public.songs_catalog from anon, authenticated;
grant select on public.songs_catalog to anon, authenticated;
grant insert, update, delete on public.songs_catalog to authenticated;
grant usage, select on sequence public.songs_catalog_id_seq to authenticated;

revoke all on public.song_requests from anon, authenticated;
grant select, insert on public.song_requests to anon;                 -- 손님: 읽기 + 대기 신청만
grant select, insert, update, delete on public.song_requests to authenticated;

revoke all on public.store_payments from anon, authenticated;
grant select, insert, update, delete on public.store_payments to authenticated;   -- 손님(anon) 접근 0

revoke all on public.sing_stats from anon, authenticated;
grant select on public.sing_stats to authenticated;

grant execute on function public.live7080_enforce_pending_limit() to anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- 1호점 존스뮤직라이브카페 + 체험용 A/B 7080 기본 등록 (예시)
--   ★ 실제 계정(live7080_profiles)은 Authentication → Users 에서 만든 뒤 아래처럼 연결:
--     insert into public.live7080_profiles (id, role, store_id, name)
--     values ('<auth user uuid>', 'platform_owner', null, '본사 관리자');
--   ★ ELF-919 1,553곡은 data/elf919-songs.js 를 Supabase Table Editor 로 import 하거나
--     service_role 키로 tools/upload_elf919.py 를 실행해 songs_catalog 에 넣습니다.
-- ─────────────────────────────────────────────────────────────
insert into public.stores (slug, name, plan, monthly_fee, setup_fee, status, fair_mode,
                           max_pending_per_table, table_count, bundle_songs, bundle_price, single_price)
values
  ('jones', '존스뮤직라이브카페', 'pro',   50000, 0,      'active', true, 3, 15, 2, 10000, 4000),
  ('a7080', 'A 7080 (예시)',      'basic', 30000, 0,      'active', true, 3, 12, 3, 10000, 4000),
  ('b7080', 'B 7080 (예시)',      'setup', 20000, 100000, 'paused', true, 3, 10, 2, 10000, 4000)
on conflict (slug) do nothing;

insert into public.store_payments (store_id, month, amount, status)
select s.id, to_char(now(), 'YYYY-MM'),
       case when s.slug = 'b7080' then s.monthly_fee else s.monthly_fee end,
       'unpaid'
from public.stores s
on conflict (store_id, month) do nothing;
