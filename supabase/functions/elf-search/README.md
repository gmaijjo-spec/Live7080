# ELF-919 실시간 전곡 검색 함수 (`elf-search`) — 배포 안내

`라이브7080` 손님 QR 화면과 마스터 앵콜·대리 검색이 **엘프 반주기 E-919 전곡**을 실시간으로 찾을 수 있게,
엘프 공식 수록곡 찾기(`m.elf.co.kr/dataroom/find_song.asp`)를 대신 불러 주는 **Supabase Edge Function**입니다.

- 소스 파일: **`supabase/functions/elf-search/index.ts`** (이 폴더의 `index.ts`)
- 인터넷에서 바로 열기(폰에서 복사할 때):
  `https://raw.githubusercontent.com/gmaijjo-spec/Live7080/main/supabase/functions/elf-search/index.ts`
- 추가 설치·비밀키 없음 — Supabase 대시보드에서 **클릭 몇 번**이면 끝납니다. (무료 요금제 그대로 사용)

---

## 1. 대시보드에서 배포하기 (약 2분)

1. 브라우저에서 Supabase 대시보드 열기 →
   **`https://supabase.com/dashboard/project/nsmyphrgrxmpgsedvwvm`**
   (`Jdrum` 프로젝트 — `라이브7080`도 이 프로젝트를 함께 씁니다)
2. 왼쪽 메뉴에서 **`Edge Functions`** 를 누릅니다.
3. **`Deploy a new function`** 버튼을 누릅니다.
4. **`Via Editor`** 를 고릅니다. (직접 코드를 붙여넣는 방식)
5. 함수 이름에 **`elf-search`** 를 정확히 입력합니다. (하이픈 포함, 소문자)
6. 코드 편집기 내용을 **전부 지우고**, `supabase/functions/elf-search/index.ts` 파일 전체를 그대로 붙여넣습니다.
   - 폰에서는 위 `raw.githubusercontent.com/.../index.ts` 주소를 크롬으로 열어 → 글자 길게 꾹 → **모두 선택 → 복사**
   - **`import` 나 다른 파일은 필요 없습니다.** 이 파일 하나가 전부입니다.
7. **`Verify JWT`** 스위치를 꼭 **끄기(OFF)** 로 바꿉니다.
   - 손님은 로그인하지 않고(anon 공개 키도 없이) 이 주소를 부르기 때문에, 켜져 있으면 `401` 이 납니다.
8. **`Deploy`** 버튼을 누르고 `Deployed` 가 뜰 때까지 기다립니다. (보통 10~30초)

> 배포 뒤 함수 주소는 아래와 같습니다.
> **`https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search`**

## 2. 배포가 잘 됐는지 확인 (ELF 서버를 부르지 않는 빠른 점검)

브라우저 주소창에 아래 주소를 붙여 열어 보세요.

```
https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search?ping=1
```

- `{"ok":true,"ping":true,"model":"ELF-919", ...}` 가 보이면 **배포 성공**입니다.
- `{"code":"NOT_FOUND", ...}` → 함수 이름이 `elf-search` 가 아니거나 Deploy 가 끝나지 않은 것입니다.
- `{"code":"UNAUTHORIZED_INVALID_JWT" ...}` 또는 `401` → **`Verify JWT` 가 켜져 있습니다.** 함수 설정에서 끄고 다시 Deploy 하세요.

실제 검색도 눈으로 확인하려면 (엘프 서버가 3~10초 걸릴 수 있습니다):

```
https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search?q=멈추지 말아요&key=title&kind=0&page=1
```

→ `"ok":true` 와 함께 `75964 김목경`, `8313 무 당`, `13819 이현우` 3곡이 보이면 정상입니다.

## 3. 배포한 뒤 할 일 — 딱 한 줄

배포를 마쳤으면 채팅에 **`배포 완료`** 라고 한 줄만 보내 주세요.
그러면 `config.js` 의 `elfSearchUrl` 값을 아래 주소로 채워 GitHub에 올리고,
`라이브7080` 화면에 **`실시간 ELF-919 전곡 연결됨`** 배지가 뜨도록 이어 붙입니다.

```js
// config.js
elfSearchUrl: 'https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search',
```

> 그 전까지 `config.js` 의 `elfSearchUrl` 은 비어 있고, 사이트는 지금처럼 **샘플 1,553곡 모드**로 동작합니다.

---

## 요청·응답 규격

### 요청 (GET)

| 파라미터 | 값 | 기본값 | 설명 |
|---|---|---|---|
| `q` | 검색어 | (빈 값 → ELF 신곡 목록) | 예: `멈추지 말아요`, `이문세`, `75964` |
| `key` | `title` · `singer` · `number` | `title` | 곡명 · 가수 · 곡번호 |
| `kind` | `0` 한국 · `3` 팝송 · `9` 찬송가 | `0` | 그 밖의 값은 `0`(한국)으로 처리 |
| `page` | 1 이상 정수 | `1` | 1쪽에 10곡 |
| `ping` | `1` | — | 배포 확인용(`ELF`를 부르지 않음) |

### 성공 응답 (HTTP 200)

```json
{
  "ok": true,
  "query": "멈추지 말아요",
  "key": "title",
  "kind": "0",
  "page": 1,
  "count": 3,
  "has_next": false,
  "songs": [
    { "elf_no": "75964", "title": "멈추지 말아요", "artist": "김목경", "genre": "7080", "kind": "한국", "default_key": "원키", "update_ver": "25051-1" },
    { "elf_no": "8313", "title": "멈추지 말아요", "artist": "무 당", "genre": "7080", "kind": "한국", "default_key": "원키", "update_ver": "기본" },
    { "elf_no": "13819", "title": "멈추지 말아요", "artist": "이현우", "genre": "7080", "kind": "한국", "default_key": "원키", "update_ver": "기본" }
  ]
}
```

- `count` — 이번 쪽에 받은 곡 수 (`songs` 길이)
- `has_next` — 다음 쪽이 있으면 `true` (화면의 `＋ 다음 곡 더 보기` 버튼이 이 값을 봅니다)
- `genre` — 기존 1,553곡 카탈로그와 같은 이름표 규칙(한국곡: 트로트 / 7080 록 / 7080 포크·발라드 / 7080, 팝송·찬송가 구분)

### 실패 응답

| HTTP | 경우 | 본문 |
|---|---|---|
| `504` | ELF-919 응답이 10초 안에 오지 않음 | `{ "ok": false, "error": "ELF-919 응답이 10초 안에 오지 않았어요. 잠시 후 다시 시도해 주세요." }` |
| `502` | ELF-919가 오류 응답을 주거나 연결 실패 | `{ "ok": false, "error": "ELF-919 서버 응답 오류 (HTTP 500)" }` 등 |
| `405` | GET·POST·OPTIONS 가 아닌 요청 | `{ "ok": false, "error": "GET 또는 POST 요청만 받습니다." }` |

실패하면 화면은 **샘플 1,553곡 로컬 검색으로 자동 대체**하고 배지를 `실시간 연결 실패 — 샘플 1,553곡 모드` 로 바꿔 보여 줍니다.

## 참고

- **CORS**: 모든 응답에 `Access-Control-Allow-Origin: *` 가 붙고, `OPTIONS` 사전 요청에는 `204` 로 답합니다.
- **타임아웃 10초**: ELF 서버가 느릴 때(간혹 10초 넘게 걸리는 날이 있음)는 위 `504` JSON을 돌려줍니다.
- **메모리 캐시 60초**: 같은 검색어·구분·쪽을 1분 안에 다시 부르면 ELF를 다시 부르지 않고 바로 응답합니다.
- **ELF 서버 예절**: 요청마다 모바일 브라우저와 같은 `User-Agent`·`Referer` 를 붙이고, 1곡씩 10곡 단위(ELF 쪽 페이지 크기)로만 부릅니다.
- 함수에는 **비밀키가 전혀 없습니다.** (`service_role` 키·`sb_secret_` 키를 넣지 마세요. 필요조차 없습니다.)
- 다시 배포할 때: `Edge Functions` → `elf-search` → 코드 편집 → 전체 지우고 새 `index.ts` 붙여넣기 → `Deploy`.
