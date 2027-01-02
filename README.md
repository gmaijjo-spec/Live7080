# 🎤 라이브7080 음악신청 관리 플랫폼 (`live7080-web`)

라이브 7080 카페(1호점 **존스뮤직라이브카페**)의 신청곡 접수·무대 진행·가창 집계·노래비 정산을 위한 **독립 웹(B2B2C)** 입니다.
검증된 `JDrum-admin` 공식(**GitHub Pages + Supabase + RLS + `?demo=1` 체험 모드**)을 그대로 복제했습니다. **2027-01-02 실전 Supabase(Jdrum 프로젝트 `nsmyphrgrxmpgsedvwvm`)에 연결 완료** — `./` 는 로그인 화면으로 열리고, `?demo=1` 은 실 DB와 분리된 체험 모드입니다.

---

## 1. 주소 한눈에 보기

| 화면 | 주소 | 설명 |
| --- | --- | --- |
| **본사 관리자** (`platform_owner`) | `./` | 입점 협력사 관리 · 정산·요금 · ELF-919 공통 곡 DB |
| **협력사 매장** (`store_owner` / `staff`=마스터) | `./` → 역할 선택 | 진행 콘솔 · 가창 집계 · 테이블 정산 · 순백색 QR · 이용료 · 설정 |
| **손님 신청** (`guest`, 무로그인) | `./?store=jones&table=3` | 앱 설치·회원가입 0 — ELF-919 검색·신청 · 대기 순번 · 내 가창 횟수 |
| **손님 멤버십 QR** (테이블 1~10) | `./?store=jones-live-cafe&table=1` ~ `10` | 상단 `📍 존스뮤직라이브카페 · N번 테이블` 배지 · **존스라이브 멤버십 등록**(이름+전화번호) · **🎧 내 노래 보관함** ↔ 🎤 노래 신청 |
| **📺 무대 전광판** (TV 16:9) | `./?mode=board&store=jones` | NOW / NEXT / 대기 2~8번 / 순백색 QR — 고대비 다크 |
| **체험(데모) 강제** | `./?demo=1` | 실전 DB가 연결돼 있어도 DB를 건드리지 않고 데모로 엽니다 (`?demo=0` 복귀) |

> `config.js` 에 Jdrum 프로젝트 공개 키가 연결되어 있어 `./` 는 **실전 로그인 모드**입니다. 체험(데모)은 주소에 `?demo=1` 을 붙이거나 로그인 화면의 `체험(데모) 모드로 둘러보기` 를 누릅니다. (`config.js` 를 비우면 자동 데모 모드)

---

## 2. 꼭 들어간 현장 기능

### 본사 관리자
- **입점 협력사 관리**: 1호점 `존스뮤직라이브카페`(기본 등록) + 체험용 `A 7080 (예시)` · `B 7080 (예시)`.
  - `⏸ 일시 정지` / `▶ 다시 활성` 토글 — **일시 정지하면 그 매장 손님 QR 신청이 즉시 차단**됩니다.
  - `요금·요금제` 수정 · `🎛 콘솔 열기`(본사가 매장 마스터 콘솔 바로 사용 → 🔥 앵콜 권한 포함)
- **정산·요금 탭**: 요금제(`베이직 월 3만 / 프로 월 5만 / 초기 셋업비 10만 + 월 2만`) 설정값 수정(수정 시 해당 요금제 매장 이용료도 함께 갱신) · **월 예상 매출 합계** · `미입금 → 확인 요청 → 입금 확정` 3단계
- **ELF-919 곡 DB 탭**: 수록곡 수·최신 버전(`26125-1`)·마지막 동기화·**다음 주간 동기화일** · 검색 · 수동 추가 · `🔄 지금 신곡 동기화`

### 협력사 매장 — 마스터(진행 콘솔)
- **NOW**: 현재 가창 중인 곡의 **ELF-919 곡번호 초대형 표시** + 테이블/닉네임/키 + `🔥 ENCORE` 배지
- **`[✅ 완료 · 다음 곡!]` 원탭**: ① 현재 곡 `done`(가창 횟수·노래비 자동 합산) ② NEXT 1순번 자동 `singing` 승격 ③ 전광판 즉시 동기화 ④ 새 NOW의 ELF 번호 초대형 표시. 대기자가 없으면 NOW 비움.
  - 직후 5초간 토스트 **`"앵콜 나왔나요? [🔥 방금 분 앵콜]"`**
- **🔥 앵콜 즉시 추가** (사장님·마스터·본사 전용, 손님 불가)
  - NOW 카드의 `🔥 앵콜` 버튼 → **현재 가창 중인 테이블·닉네임 자동 입력** 시트가 바로 열림
  - **`방금 곡 한 번 더`** 원탭(→ 다음 1순위) · **ELF-919 번호/곡명/가수 검색** · 직접 입력 → **`지금 바로 무대로 (NOW)`** / **`다음 1순위 (NEXT)`**
  - **테이블당 최대 대기 제한(기본 3곡)을 우회** 등록 · `is_encore=true` · 전광판 **`🔥 ENCORE`** 배지 · 가창 집계·노래비에 정상 포함
- **NEXT**: 다음 차례 강조(`준비해 주세요!`) + `🎤 무대로 올리기` / `건너뛰기`
- **대기 리스트**: 순번 · 테이블/닉네임 · 곡명/가수 · ELF 번호 · ▲▼ 순서 변경 · 건너뛰기 · 삭제
- **⚖️ 공평 순번(라운드로빈) ON/OFF**: 한 테이블이 몰아 신청해도 테이블끼리 번갈아 순서가 돌아갑니다. ON일 때 순서를 수동으로 바꾸면 OFF로 전환됩니다.
- **📺 전광판 열기** → `?mode=board&store=jones` 새 창(TV/모니터 전체 화면에 띄우기)
- **마스터(`staff`) 화면은 정산·요금·매출·QR 메뉴가 모두 숨겨진 초간단 진행 콘솔**입니다. 사장님 계정도 `진행` 탭에서 같은 콘솔을 그대로 씁니다.

### 협력사 매장 — 사장님 메뉴
- **📊 가창 집계·리포트**: 오늘 / 이번 주 / 이번 달 · 테이블별·닉네임별 가창 횟수 · 인기 애창곡 TOP 10 · 단골 TOP 5 · 피크 시간대 · 🔥 앵콜 횟수
- **💰 테이블 정산 (노래비)**
  - 가게별 **노래비 기준**(`2곡 10,000원` / `3곡 10,000원` 프리셋 + `bundle_songs`·`bundle_price`·`single_price` 직접 수정, `설정` 탭)
  - 계산: `묶음(곡수 ÷ 묶음곡수) × 묶음금액 + 나머지 × 낱곡단가`
    - 예) `3곡 10,000원` + 낱곡 `4,000원` → 5곡 완료 시 `10,000 + 4,000×2 = 18,000원`
  - 곡별 원탭 결제 상태: **`선불(현금)` / `후불(미결제)` / `결제 완료` / `서비스(무료)`**
  - 마감 정산 카드: 테이블별 **총 완료 곡 수 · 총 노래비 · 이미 낸 금액(선불) · 남은 받을 돈(미수)** 자동 계산 + **`[전체 결제 완료]`** 원탭 마감
  - 선불 차감: 곡 순서대로의 한계 단가(`calcFee(k) − calcFee(k−1)`)를 선불·결제완료 곡에서 합산해 뺍니다.
- **📱 순백색 테이블 QR**: 1~15번(매장 테이블 수) 선택 · **순백색 배경** 인쇄용 미리보기 · 전체 테이블 인쇄용 시트 · `🖨 인쇄하기`
- **🧾 우리 가게 이용료**: 자기 매장 월 이용료 한 건만 표시 · **`[입금 확인 요청]`** 버튼(→ 본사 정산 탭 `확인 요청`) · 다른 가게·본사 전체 매출은 **절대 안 보임**
- **⚙️ 매장 설정**: 공평 순번 ON/OFF · **테이블당 최대 대기 곡 수(1~5곡, 기본 3곡)** · 노래비 기준 · 매장 정보

### 손님 신청 화면 (무로그인)
- `?store=jones&table=3` (테이블 번호가 없으면 화면에서 테이블 선택) · 멤버십 QR 은 `?store=jones-live-cafe&table=1~10` — 상단 배지 `📍 존스뮤직라이브카페 · N번 테이블`
- 상단 `🎤 노래 신청 / 🎧 내 노래 보관함` 전환 탭 — 보관함은 **존스라이브 멤버십 등록**(이름+전화번호, PIN 없음)
- **ELF-919 곡명/가수/곡번호 검색 → 신청**(닉네임 선택 · 키 조정 `-3 ~ +3` · 응원 메모) + **직접 입력 신청**
- **실시간 ELF-919 전곡 검색(선택)**: `config.js` 의 `elfSearchUrl` 을 채우면 손님 QR·마스터 앵콜 검색이 **ELF-919 전곡**을 실시간으로 찾습니다 — 디바운스 300ms · 로딩 표시 · 5분 인메모리 캐시 · 한국/팝송/찬송가 구분 · `＋ 다음 곡 더 보기` 페이지네이션. 실패하면 샘플 1,553곡으로 자동 대체. (아래 3-1절)
- **모드 배지**: `실시간 ELF-919 전곡 연결됨` / `샘플 1,553곡 모드` (실패 시 `실시간 연결 실패 — 샘플 1,553곡 모드`)
- **`우리 테이블 대기 N / 3곡`** 배지 + 점 표시. 실서비스(Supabase)에서는 3곡이 꽉 차면
  `"한 테이블당 최대 3곡까지 대기할 수 있어요. 한 곡 부르신 뒤 다시 신청해 주세요!"` 안내와 함께 **신청 버튼 비활성**. 가창이 `완료`되면 즉시 1칸이 풀립니다.
- **체험(데모) 모드는 대기 제한 없이 자유 신청**: `체험(데모) 모드 — 대기 제한 없이 자유롭게 신청해 보세요` 안내와 함께, 곡을 몇 곡 신청하든 결과에 **`신청 불가`가 뜨지 않고** 바로 신청할 수 있습니다(`우리 테이블 대기 N곡` 표시). 실서비스의 3곡 제한·트리거는 그대로 유지됩니다.
- 실시간 대기 순번 · **오늘 우리 테이블 N곡 / 내가 오늘 부른 M곡 / 내가 대기 중 K곡**
- 매장이 본사에 의해 **일시 정지**면 친절한 안내를 띄우고 신청 버튼을 모두 비활성화합니다.
- 같은 브라우저의 다른 탭(마스터/전광판)과 `localStorage` `storage` 이벤트 + 자동 갱신(2.4초)으로 실시간 동기화됩니다.

### 📺 무대 전광판 (`?mode=board&store=jones`)
- 16:9 TV/모니터 최적화 · 고대비 다크 · 초대형 글씨 (모바일 세로에서도 레이아웃이 재배치됩니다)
- **NOW**: ELF-919 곡번호(초대형, 앰버) + 곡명/가수 + `N번 테이블` + 닉네임 + **`🔥 ENCORE`** 배지
- **NEXT**: 1순번 + `준비해 주세요!`
- **대기 리스트(2번~8번)**: 순번 · 테이블/닉네임 · 곡명/가수 · ELF 번호
- 오른쪽 **순백색 QR 카드**: *"핸드폰으로 찍어서 노래 신청하세요!"* (QR → `?store=jones`, 테이블 번호는 손님 화면에서 선택)
- 매장 마스터 화면의 가창 시작/완료/순서 변경/공평 순번 변경이 **즉시 반영** (데모: `storage` 이벤트 + 1.2초 폴링 / 실전: Supabase 폴링 1.2초)
- 일시 정지된 매장은 전광판에도 `⏸ 일시 정지된 매장입니다` 오버레이

---

### 사장님 — 🎊 멤버십 · 단골 CRM 현황판 + 🎧 내 노래 보관함
진행 콘솔 상단 **`🎊 멤버십 · 단골 CRM 현황판`** 버튼(또는 설정 탭의 같은 버튼)으로 들어갑니다. 하단 6탭은 그대로 두고, 안쪽에서 `📊 현황판 / 📱 테이블 QR / ⬇ 내보내기` 를 오갑니다. (기존 6탭 구성은 바뀌지 않아 기존 QA 그대로 통과)
- **현황판**: 요약 지표 4개(등록 멤버 수 · 이번 달 방문 · 보관된 MP3·영상 · VIP·단골 수) · 검색(이름·전화번호·애창곡·소속) · 등급 필터(전체/신규/단골/VIP) · 고객 카드 목록 · `+ 새 고객·명함 등록` · `⬇ CSV`(UTF-8 BOM)
- **고객 상세 시트**: 가상 명함/명함 사진 · 전화번호·최근 접속(테이블)·매장(`jones-live-cafe`)·등록일 · 소속/애창곡/메모/동의 저장 · **날짜별 방문 이력 & `N번 테이블` 배지** · `+ 방문 기록 추가`(날짜·노래·메모·테이블) · `+ MP3/영상 업로드`(데모 음원 또는 실제 파일 첨부 → 재생·다운로드)
- **🎚 일괄 MP3 → Live7080 가창 로그 자동 매칭**: ELF 반주기 녹음 MP3 여러 개(`날짜_순번_곡명.mp3`)를 고르면(또는 `🧪 예시 파일로 체험`) 파일명을 파싱해 그날 **완료(가창) 로그**와 대조 — 1순위 곡명 일치(높음) · 2순위 순번 일치(보통) · 그 외 미매칭(회원·곡명 직접 선택) → `✅ 보관함에 일괄 배정`(각 회원 보관함에 즉시 노출, `source=live7080_match`). 체험(데모) 모드에서는 파일 내용 없이 파일명·크기만 기록합니다.
- **📱 테이블 QR**: **TABLE 1~10 개별 QR 카드 10장** — URL `…/?store=jones-live-cafe&table=1` ~ `10`(라이브: `https://gmaijjo-spec.github.io/Live7080/?store=jones-live-cafe&table=1` ~ `10`) · `🖨 QR 카드 10장 인쇄하기`(인쇄 시 카드 10장만 출력) · 회원 방문기록 테이블 선택은 1~15번 · DB `table_no` check 1~40
- **손님 보관함**: QR 접속 시 상단 배지 **`📍 존스뮤직라이브카페 · N번 테이블`** · `🎤 노래 신청 ↔ 🎧 내 노래 보관함` 한 화면 전환 · **`존스라이브 멤버십 등록`** 제목 아래 **이름 + 전화번호**(PIN 없음) — 둘 다 일치할 때만 본인 보관함 · 처음 보는 이름·전화번호는 자동 등록 · 다른 고객 파일은 보이지 않음(격리) · 곡 카드 ▶ 재생/⬇ 다운로드
- **저장**: 체험(데모) 모드 = 브라우저 `localStorage`(키 `live7080_membership_v1_jones-live-cafe`, 시드 `data/jones-membership-seed.js` — 예시 인물·번호는 모두 가상 `010-0000-xxxx`). 실전용 SQL `supabase/migration_jones_membership.sql` 은 공개 저장소에 포함되며 **2027-01-02 라이브 DB에 적용 완료**했습니다(테이블 6개 + RLS + `cafe_member_login` RPC).
- **매장 키 매핑**: 멤버십 `store_id = jones-live-cafe` ↔ Live7080 기존 slug `jones` 1:1 (`?store=jones-live-cafe` 와 `?store=jones` 모두 같은 매장으로 열립니다).

### 📺 전광판 — 🔆 화면 항상 켜짐 (공기계 TV)
- 전광판(`?mode=board&store=jones`) 상단 오른쪽 **`🔆 화면 항상 켜짐`** 토글 버튼 + 상태 배지(`켜짐 유지 중` / `기본`).
- `navigator.wakeLock.request('screen')` 사용 · `visibilitychange` 로 화면에 돌아오면 활성 상태일 때 자동 재요청 · 끄면 `release()`.
- 브라우저 미지원/권한 거부 때도 오류 없이 **"설정 → 화면 꺼짐 시간을 늘려 주세요"** 안내만 표시합니다.

---

## 3. ELF-919 수록곡 데이터 (`data/elf919-songs.js`)

- 원본 미니앱 `mini-apps/elf-queue/index.html` 은 **곡 리스트를 내장하지 않고** 검색 때마다 `m.elf.co.kr/dataroom/find_song.asp` (ELF E-919)를 실시간 호출하는 구조였습니다.
- 그래서 같은 소스(ELF-919, `GoodsModelCd=E919`)에서 실제 수록곡을 수집하는 `tools/harvest_elf919.py` 로 **1,553곡**을 모아 `data/elf919-songs.js` 로 분리했습니다.
  - 필드: `elf_no`(반주기 곡번호) · `title` · `artist` · `genre`(가수 성향 태그) · `kind`(한국/팝송/찬송가) · `default_key` · `update_ver`(ELF 업데이트 버전)
  - 최신 버전 `26125-1` · 수집 검색 221/221회 성공 · 미수집 0
  - `window.ELF919_META` 에 모델·버전·곡 수·다음 주간 동기화일(`2027-01-04`)·동기화 정책 포함
- 수집 스크립트는 이어받기(`data/.harvest_state.json`)를 지원하며 ELF 서버 연타를 막기 위해 요청 사이 0.4초 간격을 둡니다.

### 3-1. 실시간 ELF-919 전곡 검색 (`supabase/functions/elf-search`)

정적 1,553곡 샘플에는 `멈추지 말아요`처럼 수집 목록에 없는 곡이 안 나옵니다. 그래서 ELF-919 공식 수록곡 찾기(`m.elf.co.kr/dataroom/find_song.asp`, `GoodsModelCd=E919`)를 대신 불러 **JSON으로 돌려주는 Supabase Edge Function `elf-search`** 를 둡니다. (Deno 표준 `Deno.serve` · 추가 의존성 0개 · 타임아웃 10초 · CORS `*` · `OPTIONS 204`)

- 소스: `supabase/functions/elf-search/index.ts` · 배포 안내: `supabase/functions/elf-search/README.md`
- 요청: `?q=멈추지 말아요&key=title|singer|number&kind=0|3|9&page=1` → `{ ok, query, key, kind, page, count, has_next, songs:[{ elf_no, title, artist, genre, kind, default_key:"원키", update_ver }] }`
- 배포 확인: `?ping=1` → `{ ok:true, ping:true }`
- 연결: 함수 배포 후 **`config.js` 의 `elfSearchUrl`** 에 `https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search` 를 넣으면 즉시 실시간 전곡 검색이 우선 동작합니다. **비어 있으면 지금처럼 샘플 1,553곡 모드** 그대로입니다.
- 검색 기준·구분: 손님 QR·마스터 앵콜 시트 모두 `곡명 / 가수 / 곡번호` × `한국 / 팝송 / 찬송가` (기본 곡명·한국) · 실시간 결과 10곡 단위 `＋ 다음 곡 더 보기`
- 실패(타임아웃 504 · ELF 오류 502) 시 같은 검색어를 샘플 1,553곡에서 다시 찾아 보여 주고 배지를 `실시간 연결 실패 — 샘플 1,553곡 모드` 로 바꿉니다.
- 검증: `python3 qa/verify_elf_parser.py` (실제 ELF 응답 HTML 대조 28건) · `python3 qa/verify_live_search.py` (모의 Edge Function으로 브라우저 38건 · 스크린샷 `verify_live_search.png`)

---

## 4. Supabase 실전 전환 (준비 완료)

1. Supabase 프로젝트 생성 → SQL Editor에서 **`supabase/schema.sql`** 전체 실행 (6개 핵심 테이블 + 매장별 `store_id` 격리 RLS + authenticated GRANT + 대기 제한 트리거 + 앵콜 + 노래비 컬럼 + 주간 동기화 메타)
2. ELF-919 1,553곡 업로드: `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... python3 tools/upload_elf919.py`
3. Authentication → Users 에서 본사·사장님·마스터 계정을 만든 뒤 `live7080_profiles` 에 역할 연결 (JDrum 기존 `profiles`·`pricing_config` 와 충돌하지 않도록 Live7080 테이블은 `live7080_` 접두사를 씁니다)
4. **`config.js`** 의 `url` · `anonKey` 에 공개(publishable) 키 입력 → 즉시 실전 로그인 모드로 전환 (상세: `docs/supabase-setup.md`)

> ⚠️ `config.js` 에는 **공개 키만** 둡니다. `service_role`·`sb_secret_` 키는 브라우저에 절대 넣지 않습니다. 실제 권한 분리는 RLS가 강제합니다.

---

## 5. 폴더 구조

```
live7080-web/
├─ index.html · styles.css · app.js · config.js · manifest.json · .nojekyll
├─ vendor/qrcode.min.js        # 오프라인 QR 생성 (qrcode-generator 1.4.4, MIT)
├─ icons/                      # 앱 아이콘
├─ data/elf919-songs.js        # ELF-919 1,553곡 카탈로그 + META
├─ data/jones-membership-seed.js  # 멤버십 체험용 예시 데이터(가상 회원 7명·방문·보관함, jonesSeedData)
├─ tools/harvest_elf919.py     # ELF-919 수록곡 수집(이어받기)
├─ tools/upload_elf919.py      # Supabase songs_catalog 업로드(service_role은 환경변수로만)
├─ supabase/schema.sql         # 테이블·RLS·GRANT·트리거·뷰·기본 매장
├─ supabase/migration_jones_membership.sql  # 멤버십·보관함 SQL 초안(cafe_members/visits/media/access_log·cafe_member_login RPC) — 라이브 DB 미적용
├─ supabase/functions/elf-search/index.ts   # 실시간 ELF-919 전곡 검색 Edge Function (Deno)
├─ supabase/functions/elf-search/README.md  # 대시보드에서 클릭 몇 번으로 배포하는 안내
├─ docs/supabase-setup.md      # 실전 연결 단계별 안내
├─ qa/qa_live7080.py           # Playwright E2E QA (102개 검사)
├─ qa/qa_integration_membership.py  # 멤버십·보관함 통합 + QR 10장 + Wake Lock QA (111개 검사 · 스크린샷 3장)
├─ qa/qa_back_nav.py           # 뒤로가기 내비게이션 전용 검증 (히스토리 스택·[← 이전]·Esc·Ctrl+B·Backspace 미사용, 40개 검사)
├─ qa/qa_live7080_results.json # 최근 QA 결과
├─ qa/verify_elf_parser.py     # elf-search 파싱 로직 ↔ 실제 ELF 응답 HTML 대조 검증
├─ qa/verify_live_search.py    # 실시간 검색 연동 브라우저 검증 (모의 Edge Function)
├─ qa/fixtures/                # 실제 ELF-919 응답 HTML (검증·모의 함수용)
├─ verify_live_search.png      # 실시간 검색 검증 스크린샷 (멈추지 말아요 3곡 + 신청 완료)
└─ screenshots/                # owner_admin · store_queue_stats · guest_qr_apply · stage_display_board
```

## 6. QA 실행

```bash
cd work/live7080-web
python3 -m http.server 8899 --bind 127.0.0.1 &
python3 qa/qa_live7080.py        # 결과: qa/qa_live7080_results.json (102건)
python3 qa/qa_back_nav.py        # 뒤로가기 내비게이션 전용 (자체 서버 8905 포트 · 40건)
python3 qa/verify_elf_parser.py  # elf-search 파싱 ↔ 실제 ELF HTML 대조 (28건)
python3 qa/verify_live_search.py # 실시간 검색 연동 브라우저 검증 (모의 함수 · 자체 서버 8901 포트)
python3 qa/qa_live_back_nav.py   # 라이브 GitHub Pages 뒤로가기 + 체험(데모) 자유 신청 스모크 (15건)
python3 qa/qa_integration_membership.py  # 멤버십·보관함 통합 + 일괄 MP3 매칭 + QR 10장 + Wake Lock (111건 · 자체 서버 8911)
python3 qa/qa_live_smoke_integration.py  # 라이브 GitHub Pages 통합 스모크 (HTTP 200 · QR 라이브 URL · 실시간 elf-search · Wake Lock)
```

검사 범위: 본사 관리자 / 사장님·마스터 / 손님 QR / 공평 순번 / 가창 집계 / 노래비 정산(3곡 10,000원) / 앵콜 우회 / 전광판 NOW·NEXT·2~8번·순백색 QR·실시간 동기화·ENCORE / 체험(데모) 모드 자유 신청(3곡 이후에도 ‘신청 불가’ 없음 · 실서비스 3곡 제한 유지) / 일시 정지 차단 / 모바일 390px 넘침 0 / 콘솔 에러 0 / 금지어·비밀키 0.

### 뒤로가기 내비게이션 (모든 화면)
- 탭 전환 · 역할 전환 · 시트(모달) 열기/닫기마다 `history.pushState`로 화면 상태를 쌓고, 브라우저/안드로이드 뒤로가기(`popstate`)로 **시트 → 이전 화면 → 이전 탭** 순서로 돌아옵니다. 손님 화면은 `?store=…&table=…` 주소와 상태를 함께 되돌립니다. 처음 화면이 아닐 때는 웹앱 밖으로 빠져나가지 않습니다.
- 헤더 맨 윗줄 왼쪽에 44px 이상 터치 영역 **`← 이전`** 버튼(이전 히스토리·시트가 있을 때 표시), 시트 안에는 **`✕ 닫기`** 버튼.
- 단축키: **`Esc`** = 열린 시트 닫기 / 시트가 없으면 이전 화면 · **`Ctrl+B`** = 이전 화면 (입력창 밖에서만) · **`Alt+←`** = 브라우저 기본 뒤로가기. **`Backspace`는 삭제 키이므로 뒤로가기로 쓰지 않습니다**(입력창 안에서는 글자 삭제만).
- 무대 전광판(`?mode=board`), 로그인 화면, 손님 QR 첫 진입 화면은 내비게이션에서 제외(뒤로가기 버튼 없음).

## 7. 배포

- 정적 파일만으로 동작 → **GitHub Pages** (`gmaijjo-spec/Live7080` 저장소, `main`·`gh-pages` 같은 커밋) 에서 서빙 → **https://gmaijjo-spec.github.io/Live7080/**
- 실시간 ELF-919 검색을 켜려면: `supabase/functions/elf-search/README.md` 대로 Edge Function `elf-search` 배포 → `config.js` 의 `elfSearchUrl` 에 함수 주소 입력 → `main`·`gh-pages` 푸시.
- 멤버십·보관함 통합과 전광판 화면 항상 켜짐은 정적 파일만으로 동작합니다(체험 모드). 실전 전환 시 `supabase/migration_jones_membership.sql` 초안은 별도 승인 후 적용합니다.
