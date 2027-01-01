#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""elf-search Edge Function(supabase/functions/elf-search/index.ts) 파싱 로직 대조 검증.

Deno가 없는 환경에서도 실제 ELF-919 응답 HTML(qa/fixtures/*.html — 2027-01-02 m.elf.co.kr 실제 수신분)을
index.ts 안의 **진짜 ROW_RE 정규식·상수**로 그대로 뽑아, index.ts 의 decodeEntities/cleanHtml/genreOf/
parseSongs/hasNextPage 를 한 줄씩 그대로 옮긴 Python 포트로 파싱 결과를 대조한다.

사용: python3 qa/verify_elf_parser.py
종료 코드: 0 = 전부 통과, 1 = 실패
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TS = ROOT / 'supabase' / 'functions' / 'elf-search' / 'index.ts'
FIX = ROOT / 'qa' / 'fixtures'

results = []


def rec(step, ok, detail=''):
    results.append({'step': step, 'pass': bool(ok), 'detail': str(detail)[:400]})
    print(('PASS ' if ok else 'FAIL ') + step + ((' — ' + str(detail)[:220]) if detail != '' else ''), flush=True)


ts = TS.read_text(encoding='utf-8')

# ── 1. index.ts 정적 점검(브리프 요구사항) ──────────────────────────────────
rec('index.ts 존재 · Deno.serve 사용', 'Deno.serve(' in ts, TS.relative_to(ROOT))
rec('추가 의존성 0개 (import 없음)', not re.search(r'^\s*import\s', ts, re.M), re.findall(r'^\s*import\s.*$', ts, re.M)[:2])
rec('ELF 주소 · GoodsModelCd=E919', 'https://m.elf.co.kr/dataroom/find_song.asp' in ts and '"E919"' in ts)
rec('타임아웃 10초 상수', 'UPSTREAM_TIMEOUT_MS = 10000' in ts and 'AbortController' in ts)
rec('CORS 헤더 · OPTIONS 204', 'Access-Control-Allow-Origin' in ts and '"*"' in ts and 'status: 204' in ts)
rec('실패 JSON { ok:false, error }', 'ok: false' in ts and 'error:' in ts)

# ROW_RE 리터럴을 index.ts 에서 그대로 꺼낸다:  const ROW_RE =\n  /.../g;
m = re.search(r'const ROW_RE\s*=\s*/(.+?)/g;', ts, re.S)
if not m:
    rec('ROW_RE 정규식 추출', False, 'index.ts 에서 ROW_RE 를 찾지 못함')
    sys.exit(1)
ROW_PATTERN = m.group(1)
rec('ROW_RE 정규식 추출', len(ROW_PATTERN) > 50, ROW_PATTERN[:90] + '…')
ROW_RE = re.compile(ROW_PATTERN, re.S)

# 상수(장르 세트)를 index.ts 에서 그대로 꺼낸다
def ts_set(name):
    mm = re.search(r'const ' + name + r' = new Set\(\[(.*?)\]\);', ts, re.S)
    return set(re.findall(r'"([^"]*)"', mm.group(1))) if mm else set()

TROT, ROCK, FOLK = ts_set('TROT'), ts_set('ROCK'), ts_set('FOLK')
rec('장르 세트(TROT·ROCK·FOLK) 추출 = harvest_elf919.py 와 동일',
    len(TROT) == 8 and len(ROCK) == 14 and len(FOLK) == 29, (len(TROT), len(ROCK), len(FOLK)))
rec('VALID_KEYS = title·singer·number', re.search(r'VALID_KEYS = \["title", "singer", "number"\]', ts) is not None)
rec('KIND_LABEL 0=한국 · 3=팝송 · 9=찬송가', all(x in ts for x in ['"0": "한국"', '"3": "팝송"', '"9": "찬송가"']))

# ── 2. index.ts 로직의 Python 포트(TS와 같은 순서·같은 식) ────────────────
NAMED_ENTITIES = {'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': "'", 'nbsp': ' '}
KIND_LABEL = {'0': '한국', '3': '팝송', '9': '찬송가'}


def decode_entities(text):
    def rep(mo):
        code = mo.group(1)
        if code[0] == '#':
            is_hex = len(code) > 1 and code[1] in 'xX'
            try:
                cp = int(code[2:] if is_hex else code[1:], 16 if is_hex else 10)
            except ValueError:
                return mo.group(0)
            if 0 < cp <= 0x10FFFF:
                return chr(cp)
            return mo.group(0)
        return NAMED_ENTITIES.get(code.lower(), mo.group(0))
    return re.sub(r'&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);', rep, '' if text is None else str(text))


def clean_html(raw):
    no_tags = re.sub(r'<[^>]*>', '', '' if raw is None else str(raw))
    return re.sub(r'\s+', ' ', decode_entities(no_tags)).strip()


def genre_of(kind, artist):
    if kind == '3':
        return '팝송'
    if kind == '9':
        return '찬송가'
    a = (artist or '').strip()
    if a in TROT:
        return '트로트'
    if a in ROCK:
        return '7080 록'
    if a in FOLK:
        return '7080 포크·발라드'
    return '7080'


def parse_songs(html, kind):
    songs, seen = [], set()
    for mo in ROW_RE.finditer(html):
        elf_no = (mo.group(1) or '').strip()
        title = clean_html(mo.group(2))
        artist = clean_html(mo.group(3))
        update_ver = clean_html(mo.group(4)) or '기본'
        if not elf_no or not title:
            continue
        if elf_no in seen:
            continue
        seen.add(elf_no)
        songs.append({'elf_no': elf_no, 'title': title, 'artist': artist,
                      'genre': genre_of(kind, artist), 'kind': KIND_LABEL.get(kind, '한국'),
                      'default_key': '원키', 'update_ver': update_ver})
    return songs


def has_next_page(html, page):
    max_page = page
    for n in re.findall(r'javascript:\s*go\((\d+)\)', html):
        v = int(n)
        if v > max_page:
            max_page = v
    return max_page > page


def load(name):
    return (FIX / name).read_text(encoding='utf-8')


def norm(s):
    return re.sub(r'\s+', '', s)


# ── 3. 실제 응답 대조: 브리프 핵심 — '멈추지 말아요' 3곡 ──────────────────
h = load('elf_meomchuji_p1.html')
songs = parse_songs(h, '0')
detail = [(s['elf_no'], s['title'], s['artist'], s['update_ver']) for s in songs]
rec("실제 HTML '멈추지 말아요' → 3곡 (75964·8313·13819)",
    [s['elf_no'] for s in songs] == ['75964', '8313', '13819'], detail)
rec("75964 김목경 · 8313 무당(무  당) · 13819 이현우",
    norm(songs[0]['artist']) == '김목경' and norm(songs[1]['artist']) == '무당' and songs[2]['artist'] == '이현우',
    [s['artist'] for s in songs])
rec('곡명 = 멈추지 말아요 · update_ver 25051-1 / 기본 / 기본',
    all(s['title'] == '멈추지 말아요' for s in songs) and [s['update_ver'] for s in songs] == ['25051-1', '기본', '기본'],
    [s['update_ver'] for s in songs])
rec('응답 필드 7개(elf_no·title·artist·genre·kind·default_key·update_ver) · default_key=원키',
    all(list(s.keys()) == ['elf_no', 'title', 'artist', 'genre', 'kind', 'default_key', 'update_ver'] and s['default_key'] == '원키' and s['kind'] == '한국' for s in songs),
    songs[0])
rec("'멈추지 말아요' page 1 has_next = false (쪽 넘김 링크 없음)", has_next_page(h, 1) is False, has_next_page(h, 1))

# ── 4. 곡번호(number) 검색 ────────────────────────────────────────────
h = load('elf_number_75964_p1.html')
songs = parse_songs(h, '0')
rec("곡번호 검색 75964 → 1곡 (75964 · 멈추지 말아요 · 김목경)",
    len(songs) == 1 and songs[0]['elf_no'] == '75964' and songs[0]['title'] == '멈추지 말아요' and songs[0]['artist'] == '김목경',
    [(s['elf_no'], s['title'], s['artist']) for s in songs])
rec("곡번호 검색 has_next = false", has_next_page(h, 1) is False)

# ── 5. 제목 검색 '가로수' (10곡 · 다음 쪽 있음) + 2쪽 (결과 없음) ─────────
h1 = load('elf_garosu_p1.html')
s1 = parse_songs(h1, '0')
rec("제목 '가로수' 1쪽 → 10곡 · 첫 곡 235 가로수 그늘 아래 서면(이문세)",
    len(s1) == 10 and s1[0]['elf_no'] == '235' and s1[0]['title'] == '가로수 그늘 아래 서면' and s1[0]['artist'] == '이문세' and s1[0]['genre'] == '7080 포크·발라드',
    (len(s1), s1[0]))
rec("제목 '가로수' 1쪽 has_next = true (go(2..6,10) 링크)", has_next_page(h1, 1) is True, has_next_page(h1, 1))
h2 = load('elf_garosu_p2.html')
s2 = parse_songs(h2, '0')
rec("제목 '가로수' 2쪽 → '검색에 해당하는 곡이 없습니다' → 0곡 · has_next = false",
    len(s2) == 0 and has_next_page(h2, 2) is False and '검색에 해당하는 곡이 없습니다' in h2, (len(s2), has_next_page(h2, 2)))

# ── 6. 가수(singer) 검색 '이문세' ─────────────────────────────────────
hs = load('elf_imunse_singer_p1.html')
ss = parse_songs(hs, '0')
rec("가수 '이문세' 1쪽 → 7곡 (커버곡 포함) · has_next = false (쪽 링크 없음)",
    len(ss) == 7 and ss[0]['elf_no'] == '11382' and has_next_page(hs, 1) is False, (len(ss), ss[0]['title'] if ss else None))

# ── 7. 신곡 목록(빈 검색어) 2쪽 = 쪽 넘김 동작 ───────────────────────────
hn = load('elf_newlist_p2.html')
sn = parse_songs(hn, '0')
rec("빈 검색어(신곡 목록) 2쪽 → 10곡 · has_next = true (go(1,3..6,65))",
    len(sn) == 10 and has_next_page(hn, 2) is True and sn[0]['elf_no'] == '192338', (len(sn), sn[0]['title'] if sn else None, has_next_page(hn, 2)))

# ── 8. 팝송(kind=3) 'Yesterday' — ELF가 같은 곡을 두 번 보내는 경우 중복 제거 ──
hp = load('elf_yesterday_pop_p1.html')
raw_rows = len(ROW_RE.findall(hp))
sp = parse_songs(hp, '3')
rec("팝송(kind=3) 'Yesterday' → ELF 원본 10줄(같은 곡번호 4건 중복) → 중복 제거 6곡",
    raw_rows == 10 and len(sp) == 6 and len({s['elf_no'] for s in sp}) == 6,
    (raw_rows, len(sp), [s['elf_no'] for s in sp]))
rec("팝송 곡은 kind='팝송' · genre='팝송' · has_next = true (go(2,3))",
    all(s['kind'] == '팝송' and s['genre'] == '팝송' for s in sp) and has_next_page(hp, 1) is True,
    (sp[0]['kind'], sp[0]['genre'], has_next_page(hp, 1)))
rec("팝송에 Beatles·Kenny G 등 해외 가수 포함", any(s['artist'] == 'Beatles' for s in sp), [s['artist'] for s in sp])

# ── 9. 찬송가(kind=9) ───────────────────────────────────────────────
hh = load('elf_hymn_p1.html')
sh = parse_songs(hh, '9')
rec("찬송가(kind=9) → kind='찬송가' · genre='찬송가' · 원본 10줄 중복 제거 5곡",
    len(sh) == 5 and all(s['kind'] == '찬송가' and s['genre'] == '찬송가' for s in sh), (len(sh), sh[0]['title'] if sh else None))

# ── 10. HTML 엔티티 디코딩 · 태그 제거 단위 검증 ─────────────────────────
sample = (
    '<td class="num">1</td><td class="subject">'
    '<strong class="title">Rock &amp; Roll &lt;사랑&gt; &quot;꿈&quot; &#39;별&#x27; &nbsp; <b>밤</b></strong> '
    '<span class="artist">Simon &amp; Garfunkel</span></td><td class="alignC">기본</td>'
)
one = parse_songs(sample, '0')
rec('엔티티 디코딩(&amp; &lt; &gt; &quot; &#39; &#x27; &nbsp;) · 태그 제거 · 공백 정리',
    len(one) == 1 and one[0]['title'] == 'Rock & Roll <사랑> "꿈" \'별\' 밤' and one[0]['artist'] == 'Simon & Garfunkel',
    one)

# ── 11. 응답 JSON 모양(성공) — index.ts 가 돌려주는 키 ───────────────────
for key in ['ok: true', 'query: q', 'kind: kind', 'page: page', 'count: result.songs.length', 'has_next: result.has_next', 'songs: result.songs']:
    pass
rec('성공 응답 키: ok·query·key·kind·page·count·has_next·songs',
    all(k in ts for k in ['ok: true', 'query: q', 'key: key', 'kind: kind', 'page: page', 'count: result.songs.length', 'has_next: result.has_next', 'songs: result.songs']))

fails = [r for r in results if not r['pass']]
out = {'tested_at': __import__('datetime').datetime.now().astimezone().isoformat(timespec='seconds'),
       'ts': str(TS.relative_to(ROOT)), 'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails),
       'results': results}
(ROOT / 'qa' / 'verify_elf_parser_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
print(f"\n=== ELF PARSER VERIFY TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
sys.exit(1 if fails else 0)
