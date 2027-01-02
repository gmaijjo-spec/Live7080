# 라이브7080 — Supabase 실전 연결 안내

`config.js` 에 Jdrum 프로젝트(`nsmyphrgrxmpgsedvwvm`) 공개 키가 연결되어 **실전 로그인 모드**로 열립니다(`?demo=1` = 체험 모드).
아래 순서대로 하면 **같은 주소에서 바로 실전 로그인 모드**로 전환됩니다. (기존 JDrum 프로젝트에 테이블만 추가해도 되고, 새 무료 프로젝트를 만들어도 됩니다. 추가 서버비 0원)

## 1) 스키마 실행
1. Supabase 대시보드 → **SQL Editor** → 새 쿼리
2. 이 저장소의 `supabase/schema.sql` 전체를 붙여넣고 **Run**
3. 만들어지는 것
   - 테이블 6개: `live7080_pricing_config`, `stores`, `live7080_profiles`, `songs_catalog`, `song_requests`, `store_payments`
     (기존 JDrum 프로젝트의 `profiles`·`pricing_config` 와 이름이 겹쳐 Live7080 쪽은 `live7080_` 접두사를 사용)
   - 매장별 `store_id` 격리 **RLS** + `anon`/`authenticated` **GRANT** 명시
   - **주 1회 ELF-919 신곡 동기화 메타** (`sync_batch`, `synced_at`, `update_ver`, `source`)
   - **테이블당 최대 대기 3곡 제한 트리거** (`max_pending_per_table`, 1~5곡) — 손님 신청에만 적용, `is_encore=true`(🔥 앵콜)는 우회
   - **노래비 기준** (`bundle_songs`, `bundle_price`, `single_price`) · 결제 상태 (`pay_status`) · 🔥 앵콜 (`is_encore`)
   - 기본 매장 3곳: `jones` 존스뮤직라이브카페 / `a7080` A 7080 (예시) / `b7080` B 7080 (예시)
   - 멤버십·보관함 확장: `supabase/migration_jones_membership.sql` 실행 → `cafe_stores`, `cafe_store_owners`, `cafe_members`, `cafe_visits`, `cafe_media`, `cafe_access_log` + `cafe_member_login` RPC

## 2) ELF-919 1,553곡 업로드
`data/elf919-songs.js` 의 `window.ELF919_SONGS` 를 `songs_catalog` 에 넣습니다.
`service_role` 키는 **브라우저·저장소에 절대 넣지 말고** 실행할 때 환경변수로만 넘깁니다.

```bash
cd work/live7080-web
SUPABASE_URL="https://<프로젝트>.supabase.co" \
SUPABASE_SERVICE_ROLE_KEY="<SQL Editor > Project Settings > API 의 service_role 키>" \
python3 tools/upload_elf919.py
```

- `elf_no` 기준 upsert · 500곡씩 나눠 업로드 · `sync_batch = '2027-W01'`, `synced_at = now()`
- 수동 추가곡(`is_custom=true`)은 덮어쓰지 않습니다.
- 주 1회 신곡 동기화는 `tools/harvest_elf919.py` 로 다시 수집해 같은 스크립트를 돌리면 증분 반영됩니다.

## 3) 계정 만들기 (Authentication → Users)
이메일·비밀번호로 계정을 만든 뒤, SQL Editor에서 `live7080_profiles` 에 역할을 연결합니다.

```sql
-- ① 본사 관리자
insert into public.live7080_profiles (id, role, store_id, name)
select id, 'platform_owner', null, '본사 관리자' from auth.users where email = '본사 이메일';

-- ② 사장님 (매장별)
insert into public.live7080_profiles (id, role, store_id, name)
select u.id, 'store_owner', s.id, '존스 사장님'
from auth.users u, public.stores s
where u.email = '존스 이메일' and s.slug = 'jones';

-- ③ 마스터 (진행 콘솔 — 정산·요금·매출·QR 숨김)
insert into public.live7080_profiles (id, role, store_id, name)
select u.id, 'staff', s.id, '존스 마스터'
from auth.users u, public.stores s
where u.email = '마스터 이메일' and s.slug = 'jones';
```

## 4) config.js 연결
```js
window.LIVE7080_CONFIG = {
  url: 'https://<프로젝트>.supabase.co',
  anonKey: 'sb_publishable_...'   // 공개 키만!
};
```
저장 후 새로고침 → 로그인 화면이 뜨고, 로그인하면 `live7080_profiles.role` 에 따라
`platform_owner`(본사) / `store_owner`(사장님 6탭) / `staff`(마스터 콘솔) 화면으로 들어갑니다.
로그인 없이 둘러보려면 로그인 화면 아래 **[체험(데모) 모드로 둘러보기]** 또는 주소에 `?demo=1` 을 붙입니다. (`?demo=0` 이면 실전 복귀)

## 5) 손님 QR · 전광판 주소
- 손님: `https://<Pages 주소>/?store=jones&table=3` (QR은 매장 화면 `QR` 탭에서 인쇄)
- 전광판: `https://<Pages 주소>/?mode=board&store=jones` (TV/모니터에서 전체 화면)
- 손님(anon)은 **활성 매장의 곡 DB 읽기 + 대기 신청(`status=waiting`, `is_encore=false`, `pay_status=postpaid`) + 대기열 읽기**만 가능합니다. 결제·정산·다른 매장 데이터는 RLS로 차단됩니다.

## 6) ELF-919 실시간 전곡 검색 (선택 — Edge Function `elf-search`)

샘플 1,553곡 대신 **ELF-919 전곡**을 실시간으로 찾게 하려면 `supabase/functions/elf-search/` 의 함수를 배포합니다.

1. Supabase 대시보드 → **Edge Functions** → **Deploy a new function** → **Via Editor** → 이름 `elf-search`
2. `supabase/functions/elf-search/index.ts` 전체를 붙여넣기 → **Verify JWT 끄기(OFF)** → **Deploy**
3. 확인: `https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search?ping=1` → `{ ok:true, ping:true }`
4. `config.js` 의 `elfSearchUrl` 에 `https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search` 입력 → 새로고침

자세한 순서·요청/응답 규격·오류 처리는 `supabase/functions/elf-search/README.md` 에 있습니다.

## 7) 확인 체크리스트
- [ ] `select count(*) from songs_catalog;` → 1553
- [ ] 손님 화면에서 노래 3곡 신청 → 4번째는 트리거 오류 메시지와 함께 차단
- [ ] 마스터 콘솔 `🔥 앵콜` → 3곡 꽉 찬 테이블에도 등록되고 `is_encore = true`
- [ ] 사장님 `우리 가게 이용료` 화면에 다른 매장이 보이지 않음
- [ ] 본사에서 `일시 정지` → 손님 화면 신청 버튼 비활성 · 전광판 정지 오버레이
- [ ] `store_owner` 가 `stores.status`/`monthly_fee` 를 바꾸려 하면 트리거가 차단
- [ ] (함수 배포 후) `config.js` 의 `elfSearchUrl` 설정 → 손님 검색에 `실시간 ELF-919 전곡 연결됨` 배지 · `멈추지 말아요` 3곡(75964 김목경 · 8313 무 당 · 13819 이현우) 표시
