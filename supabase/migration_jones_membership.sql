-- ═══════════════════════════════════════════════════════════════════════════════
-- 존스뮤직라이브카페 · 멤버십 & 내 노래 보관함 — Supabase 실전 확장 SQL 초안 (v1.1)
--   * 라이브 DB에는 아직 적용하지 않음 (초안 / 검토용)
--   * 구조: Live7080 본사 → 입점 매장(협력사). 1호 매장 = store_id 'jones-live-cafe' (존스뮤직라이브카페)
--   * 회원 식별 = store_id + 이름 + 전화번호 (4자리 PIN 없음. 둘 다 일치해야 본인 보관함)
--   * 테이블 번호(table_no)는 회원 식별이 아니라 방문 기록·접속 로그에만 남긴다.
--   * 보안 주의: 이름+전화번호는 초간단 현장 UX용, 고보안 필요 시 SMS OTP/PIN 옵션 추가 가능
-- ═══════════════════════════════════════════════════════════════════════════════

create extension if not exists "pgcrypto";

-- ─────────────────────────────────────────────────────────────────────────────
-- 0) 매장(협력사) 소유자 매핑 — Live7080 본사/매장 계정 체계와 연결되는 자리
--    (Live7080 본체의 stores / store_owners 테이블이 생기면 이 표는 그쪽을 참조하도록 교체)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.cafe_store_owners (
  store_id   text not null,                          -- 예: 'jones-live-cafe'
  user_id    uuid not null references auth.users(id) on delete cascade,
  role       text not null default 'owner' check (role in ('owner', 'staff')),
  created_at timestamptz not null default now(),
  primary key (store_id, user_id)
);

-- 매장 기본 정보(선택): 표시용 매장 이름. Live7080 stores 와 동기화 예정
create table if not exists public.cafe_stores (
  store_id   text primary key,                       -- 'jones-live-cafe'
  store_name text not null,                          -- '존스뮤직라이브카페'
  created_at timestamptz not null default now()
);
insert into public.cafe_stores (store_id, store_name)
values ('jones-live-cafe', '존스뮤직라이브카페')
on conflict (store_id) do nothing;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1) 멤버십 회원 (매장별 격리: store_id + 전화번호 숫자 유일)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.cafe_members (
  id            uuid primary key default gen_random_uuid(),
  store_id      text not null default 'jones-live-cafe' references public.cafe_stores(store_id),
  store_name    text not null default '존스뮤직라이브카페',
  name          text not null,
  phone         text not null,                                          -- 표시용 (예: 010-0000-0101)
  phone_digits  text generated always as (regexp_replace(phone, '\D', '', 'g')) stored,
  name_key      text generated always as (lower(regexp_replace(name, '\s+', '', 'g'))) stored,
  org           text not null default '',                               -- 소속 / 직함
  fav           text not null default '',                               -- 애창곡
  memo          text not null default '',
  consent       boolean not null default false,                         -- 개인정보/연락처 수집 동의
  card_image_path text,                                                 -- Storage private 버킷 경로
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists cafe_members_store_phone_uidx on public.cafe_members (store_id, phone_digits);
create index if not exists cafe_members_store_name_idx on public.cafe_members (store_id, name_key);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2) 방문 기록 — 방문마다 날짜 · 테이블 번호 · 노래/메모 (테이블은 바뀔 수 있음)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.cafe_visits (
  id          uuid primary key default gen_random_uuid(),
  store_id    text not null default 'jones-live-cafe' references public.cafe_stores(store_id),
  member_id   uuid not null references public.cafe_members(id) on delete cascade,
  visited_on  date not null default current_date,
  table_no    int check (table_no is null or table_no between 1 and 40),
  song        text not null default '',
  memo        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists cafe_visits_member_idx on public.cafe_visits (member_id, visited_on desc);
create index if not exists cafe_visits_store_date_idx on public.cafe_visits (store_id, visited_on desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 3) 미디어 보관함 (ELF MP3 / 공연 영상) — 실제 파일은 Private Storage 버킷 'cafe-media'
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.cafe_media (
  id            uuid primary key default gen_random_uuid(),
  store_id      text not null default 'jones-live-cafe' references public.cafe_stores(store_id),
  member_id     uuid not null references public.cafe_members(id) on delete cascade,
  title         text not null,
  kind          text not null check (kind in ('mp3', 'video')),
  recorded_on   date not null default current_date,
  storage_path  text,                                                   -- {store_id}/members/{member_id}/{media_id}.{ext}
  file_name     text,
  mime_type     text,
  size_bytes    bigint,
  source        text not null default 'manual' check (source in ('manual', 'live7080_match')),
  created_at    timestamptz not null default now()
);
create index if not exists cafe_media_member_idx on public.cafe_media (member_id, recorded_on desc);
create index if not exists cafe_media_store_date_idx on public.cafe_media (store_id, recorded_on desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 4) 접속·가입 로그 (QR 테이블 번호 · 매장 포함)
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists public.cafe_access_log (
  id          bigserial primary key,
  store_id    text not null default 'jones-live-cafe' references public.cafe_stores(store_id),
  member_id   uuid references public.cafe_members(id) on delete set null,
  event       text not null check (event in ('register', 'login', 'auto_register')),
  table_no    int,
  at          timestamptz not null default now()
);
create index if not exists cafe_access_log_member_idx on public.cafe_access_log (member_id, at desc);

-- ─────────────────────────────────────────────────────────────────────────────
-- 5) 권한 헬퍼: 로그인한 계정이 해당 매장의 owner/staff 인지 확인 (매장별 격리)
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.cafe_is_owner(p_store_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.cafe_store_owners o
    where o.store_id = p_store_id
      and o.user_id = auth.uid()
  );
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6) RLS — 사장님(owner)은 자기 매장만 전체 열람/수정, 손님(anon)은 테이블 직접 접근 불가
--    손님 접근은 아래 SECURITY DEFINER RPC(cafe_member_login)로만 허용한다.
-- ─────────────────────────────────────────────────────────────────────────────
alter table public.cafe_stores       enable row level security;
alter table public.cafe_store_owners enable row level security;
alter table public.cafe_members      enable row level security;
alter table public.cafe_visits       enable row level security;
alter table public.cafe_media        enable row level security;
alter table public.cafe_access_log   enable row level security;

-- 손님(anon)의 테이블 직접 접근 차단
revoke all on public.cafe_stores, public.cafe_store_owners, public.cafe_members,
              public.cafe_visits, public.cafe_media, public.cafe_access_log from anon;

-- owner 정책 (매장별 격리: 모두 store_id 조건 포함)
drop policy if exists cafe_stores_owner_read on public.cafe_stores;
create policy cafe_stores_owner_read on public.cafe_stores
  for select to authenticated using (public.cafe_is_owner(store_id) or true);

drop policy if exists cafe_owners_self on public.cafe_store_owners;
create policy cafe_owners_self on public.cafe_store_owners
  for select to authenticated using (user_id = auth.uid());

drop policy if exists cafe_members_owner_all on public.cafe_members;
create policy cafe_members_owner_all on public.cafe_members
  for all to authenticated
  using (public.cafe_is_owner(store_id))
  with check (public.cafe_is_owner(store_id));

drop policy if exists cafe_visits_owner_all on public.cafe_visits;
create policy cafe_visits_owner_all on public.cafe_visits
  for all to authenticated
  using (public.cafe_is_owner(store_id))
  with check (public.cafe_is_owner(store_id));

drop policy if exists cafe_media_owner_all on public.cafe_media;
create policy cafe_media_owner_all on public.cafe_media
  for all to authenticated
  using (public.cafe_is_owner(store_id))
  with check (public.cafe_is_owner(store_id));

drop policy if exists cafe_access_log_owner_all on public.cafe_access_log;
create policy cafe_access_log_owner_all on public.cafe_access_log
  for all to authenticated
  using (public.cafe_is_owner(store_id))
  with check (public.cafe_is_owner(store_id));

-- ─────────────────────────────────────────────────────────────────────────────
-- 7) 손님 로그인/자동 등록 RPC — 이름 + 전화번호 검증 (PIN 없음)
--    · 공백/하이픈 정규화: 이름은 공백 제거 후 소문자 비교, 전화번호는 숫자만 남김
--    · 전화번호가 있고 이름이 다르면 → name_mismatch (본인 보관함 열지 않음)
--    · 이름+전화번호 둘 다 일치 → 본인 데이터(visits, media)만 반환 + login 로그
--    · 처음 보는 전화번호 → 자동 등록 + 첫 방문 기록(테이블 번호 포함) + auto_register 로그
--    · 보안 주의: 이름+전화번호는 초간단 현장 UX용, 고보안 필요 시 SMS OTP/PIN 옵션 추가 가능
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.cafe_member_login(
  p_store_id text,
  p_name     text,
  p_phone    text,
  p_table    int default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_store   text := coalesce(nullif(trim(p_store_id), ''), 'jones-live-cafe');
  v_name    text := lower(regexp_replace(coalesce(p_name, ''), '\s+', '', 'g'));
  v_digits  text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_member  public.cafe_members;
  v_visits  jsonb;
  v_media   jsonb;
begin
  if length(v_name) < 2 then
    return jsonb_build_object('ok', false, 'error', 'name_required', 'message', '이름을 입력해 주세요.');
  end if;
  if v_digits !~ '^01[0-9]{8,9}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid_phone', 'message', '전화번호 형식이 올바르지 않아요. 예: 010-0000-0101');
  end if;
  if not exists (select 1 from public.cafe_stores s where s.store_id = v_store) then
    return jsonb_build_object('ok', false, 'error', 'unknown_store', 'message', '등록되지 않은 매장이에요.');
  end if;

  select * into v_member
  from public.cafe_members m
  where m.store_id = v_store and m.phone_digits = v_digits
  limit 1;

  if v_member.id is not null then
    if v_member.name_key <> v_name then
      return jsonb_build_object('ok', false, 'error', 'name_mismatch', 'message', '이름과 전화번호가 일치하지 않아요. 다시 확인해 주세요.');
    end if;
    insert into public.cafe_access_log (store_id, member_id, event, table_no)
    values (v_store, v_member.id, 'login', p_table);
  else
    insert into public.cafe_members (store_id, name, phone, consent)
    values (v_store, trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), p_phone, true)
    returning * into v_member;

    insert into public.cafe_visits (store_id, member_id, visited_on, table_no, song, memo)
    values (v_store, v_member.id, current_date, p_table, '', '내 노래 보관함 자동 등록');
    insert into public.cafe_access_log (store_id, member_id, event, table_no)
    values (v_store, v_member.id, 'auto_register', p_table);
  end if;

  select coalesce(jsonb_agg(to_jsonb(v) order by v.visited_on desc), '[]'::jsonb) into v_visits
  from public.cafe_visits v
  where v.member_id = v_member.id and v.store_id = v_store;

  select coalesce(jsonb_agg(to_jsonb(x) order by x.recorded_on desc), '[]'::jsonb) into v_media
  from public.cafe_media x
  where x.member_id = v_member.id and x.store_id = v_store;

  return jsonb_build_object(
    'ok', true,
    'registered_now', (v_member.created_at >= now() - interval '5 seconds'),
    'member', jsonb_build_object(
      'id', v_member.id, 'store_id', v_member.store_id, 'store_name', v_member.store_name,
      'name', v_member.name, 'phone', v_member.phone, 'org', v_member.org, 'fav', v_member.fav,
      'created_at', v_member.created_at
    ),
    'visits', v_visits,
    'media', v_media
  );
end;
$$;

revoke all on function public.cafe_member_login(text, text, text, int) from public;
grant execute on function public.cafe_member_login(text, text, text, int) to anon, authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 8) Storage Private 버킷 가이드 — cafe-media (실제 파일 재생/다운로드)
--    1) Dashboard → Storage → New bucket → 이름: cafe-media, Public: OFF (Private)
--    2) 경로 규칙: {store_id}/members/{member_id}/{media_id}.{mp3|mp4}
--    3) storage.objects RLS (아래 정책을 SQL Editor에서 실행):
--         create policy cafe_media_owner_files on storage.objects
--           for all to authenticated
--           using (bucket_id = 'cafe-media' and public.cafe_is_owner((storage.foldername(name))[1]))
--           with check (bucket_id = 'cafe-media' and public.cafe_is_owner((storage.foldername(name))[1]));
--    4) 손님(anon)은 Storage 직접 접근 불가. Edge Function(service_role)에서
--       cafe_member_login 과 같은 이름+전화번호 검증을 통과한 요청에만
--       짧은 만료(예: 60초) signed URL 을 발급해 재생·다운로드시킨다.
--    5) mp3/video 파일은 사장님(owner)만 업로드. 일괄 MP3 매칭(Live7080 가창 로그)은
--       source = 'live7080_match' 로 기록한다. (INTEGRATION.md 참고)
-- ─────────────────────────────────────────────────────────────────────────────

-- 9) 확인용: 1호 매장 사장님 계정을 owner 로 지정하는 예 (실제 user_id 로 교체)
-- insert into public.cafe_store_owners (store_id, user_id, role)
-- values ('jones-live-cafe', '<auth.users.id>', 'owner')
-- on conflict do nothing;
