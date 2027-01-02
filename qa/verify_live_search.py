#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ELF-919 실시간 검색 연동 — 브라우저(Playwright 390px 모바일) 검증.

elf-search Edge Function 은 아직 Supabase 대시보드에 배포되기 전이므로,
같은 응답 모양({ ok, query, key, kind, page, count, has_next, songs })을 돌려주는
**모의 Edge Function** 을 로컬에서 띄운다. 모의 함수는 실제 ELF-919 응답 HTML(qa/fixtures)을
index.ts 와 같은 규칙으로 파싱해 돌려주고, config.js 의 elfSearchUrl 만 모의 주소로 바꿔 끼운다.
(사이트 소스는 손대지 않는다 — config.js 는 요청 시점에만 모의 주소로 바꿔 끼운다)

검증 항목
  A. 손님 QR 실시간 검색: 배지 '실시간 ELF-919 전곡 연결됨', '멈추지 말아요' → 75964 김목경 · 8313 무당 · 13819 이현우
     3곡 표시 → 디바운스(타이핑 여러 번 → 요청 1번) · 로딩 표시 · 곡 선택 → 신청 완료(대기 1/3곡)
  B. 인메모리 캐시(5분): 같은 검색어를 다시 검색하면 모의 함수를 다시 부르지 않음
  C. 곡 구분(한국/팝송/찬송가) 전환 · 검색 기준(곡명/가수/곡번호) 전환
  D. 페이지네이션: '가로수' 10곡 + [＋ 다음 곡 더 보기] → 다음 쪽 10곡 이어 붙이기
  E. 실패 시 폴백: 모의 함수 502 → 로컬 샘플 검색으로 대체 + 배지 '실시간 연결 실패 — 샘플 1,553곡 모드'
  F. 마스터 앵콜 시트 실시간 검색 → 곡 선택 → NEXT 앵콜 등록
  G. index.ts 의 ROW_RE 정규식을 브라우저 JS 엔진에서 직접 실행해 3곡 파싱 확인
  H. 콘솔·페이지 JS 오류 0 · 가로 넘침 0
스크린샷: verify_live_search.png (손님 화면 · 멈추지 말아요 3곡 + 신청 완료)
사용: python3 qa/verify_live_search.py
"""
import datetime
import http.server
import json
import os
import pathlib
import re
import socketserver
import threading
import time
import urllib.parse

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
FIX = ROOT / 'qa' / 'fixtures'
TS = ROOT / 'supabase' / 'functions' / 'elf-search' / 'index.ts'
PORT = 8901
BASE = f'http://127.0.0.1:{PORT}/'
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'

results = []
js_errors = []
resource_noise = []  # 의도된 502 폴백 응답에 대한 브라우저 네트워크 로그
HITS = []  # 모의 Edge Function 이 받은 요청 기록

# ── index.ts 의 ROW_RE 를 그대로 꺼내 모의 함수 파서로 쓴다 ─────────────────
ts_text = TS.read_text(encoding='utf-8')
_m = re.search(r'const ROW_RE\s*=\s*/(.+?)/g;', ts_text, re.S)
assert _m, 'ROW_RE not found in index.ts'
ROW_SRC = _m.group(1)
ROW_RE = re.compile(ROW_SRC, re.S)

KIND_LABEL = {'0': '한국', '3': '팝송', '9': '찬송가'}


def _ts_set(name):
    mm = re.search(r'const ' + name + r' = new Set\(\[(.*?)\]\);', ts_text, re.S)
    return set(re.findall(r'"([^"]*)"', mm.group(1))) if mm else set()


TROT, ROCK, FOLK = _ts_set('TROT'), _ts_set('ROCK'), _ts_set('FOLK')


def decode_entities(text):
    def rep(mo):
        code = mo.group(1)
        if code[0] == '#':
            is_hex = len(code) > 1 and code[1] in 'xX'
            try:
                cp = int(code[2:] if is_hex else code[1:], 16 if is_hex else 10)
            except ValueError:
                return mo.group(0)
            return chr(cp) if 0 < cp <= 0x10FFFF else mo.group(0)
        return {'amp': '&', 'lt': '<', 'gt': '>', 'quot': '"', 'apos': "'", 'nbsp': ' '}.get(code.lower(), mo.group(0))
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
    out, seen = [], set()
    for mo in ROW_RE.finditer(html):
        elf_no = (mo.group(1) or '').strip()
        title = clean_html(mo.group(2))
        artist = clean_html(mo.group(3))
        update_ver = clean_html(mo.group(4)) or '기본'
        if not elf_no or not title or elf_no in seen:
            continue
        seen.add(elf_no)
        out.append({'elf_no': elf_no, 'title': title, 'artist': artist, 'genre': genre_of(kind, artist),
                    'kind': KIND_LABEL.get(kind, '한국'), 'default_key': '원키', 'update_ver': update_ver})
    return out


def has_next_page(html, page):
    vals = [int(x) for x in re.findall(r'javascript:\s*go\((\d+)\)', html)]
    return (max(vals) if vals else page) > page


# 모의 응답에 쓸 실제 ELF-919 응답 (2027-01-02 수신분)
#  · ('가로수', title, 한국, 2쪽) 은 ELF 실제 응답이 결과 0건이라,
#    '더 보기' 이어붙이기 동작을 확인하려고 ELF의 실제 2쪽 응답(신곡 목록 2쪽)을 대신 사용한다.
MOCK_FIXTURES = {
    ('멈추지 말아요', 'title', '0', 1): 'elf_meomchuji_p1.html',
    ('가로수', 'title', '0', 1): 'elf_garosu_p1.html',
    ('가로수', 'title', '0', 2): 'elf_newlist_p2.html',
    ('75964', 'number', '0', 1): 'elf_number_75964_p1.html',
    ('Yesterday', 'title', '3', 1): 'elf_yesterday_pop_p1.html',
    ('찬송가', 'title', '9', 1): 'elf_hymn_p1.html',
    ('이문세', 'singer', '0', 1): 'elf_imunse_singer_p1.html',
}
EMPTY_HTML = "<html><body><div class='ShopList'><tbody><tr><td colspan='3'>검색에 해당하는 곡이 없습니다.</td></tr></tbody></table></div><div class='PagingArea'><a href='#' class='on'>1</a></div></body></html>"


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(ROOT), **kw)

    def log_message(self, *a):  # 조용히
        pass

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'content-type, accept')
        self.end_headers()

    def do_GET(self):
        if self.path.startswith('/mock-elf-search'):
            return self._mock()
        # config.js 는 절대 바꾸지 않는다 — 라이브 설정이 빈 값 그대로인지 검증에 쓰기 위해 원본 그대로 서빙
        return super().do_GET()

    def _mock(self):
        u = urllib.parse.urlsplit(self.path)
        qs = urllib.parse.parse_qs(u.query)
        q = (qs.get('q', [''])[0] or '').strip()
        key = qs.get('key', ['title'])[0] or 'title'
        kind = qs.get('kind', ['0'])[0] or '0'
        try:
            page = max(1, int(qs.get('page', ['1'])[0]))
        except ValueError:
            page = 1
        HITS.append({'path': u.path, 'q': q, 'key': key, 'kind': kind, 'page': page, 't': time.time()})
        delay = qs.get('delay', ['0'])[0]
        if delay:
            try:
                time.sleep(min(3.0, float(delay)))
            except ValueError:
                pass
        if u.path.startswith('/mock-elf-search-fail'):
            return self._send_json(502, {'ok': False, 'error': 'ELF-919 서버 응답 오류 (HTTP 500) — 모의 실패'})
        fx = MOCK_FIXTURES.get((q, key, kind, page))
        html = (FIX / fx).read_text(encoding='utf-8') if fx else EMPTY_HTML
        songs = parse_songs(html, kind)
        return self._send_json(200, {
            'ok': True, 'query': q, 'key': key, 'kind': kind, 'page': page,
            'count': len(songs), 'has_next': has_next_page(html, page), 'songs': songs,
        })


def rec(step, ok, detail=''):
    results.append({'step': step, 'pass': bool(ok), 'detail': str(detail)[:500]})
    print(('PASS ' if ok else 'FAIL ') + step + ((' — ' + str(detail)[:240]) if detail != '' else ''), flush=True)


def hits(q=None, path=None, page=None):
    return [h for h in HITS if (q is None or h['q'] == q) and (path is None or h['path'] == path) and (page is None or h['page'] == page)]


def live_config(url):
    cfg = (ROOT / 'config.js').read_text(encoding='utf-8')
    out, n = re.subn(r"elfSearchUrl:\s*'[^']*'", f"elfSearchUrl: '{url}'", cfg)
    assert n == 1, 'config.js 에 elfSearchUrl 항목이 하나 있어야 함'
    return out


def full_shot(page, path):
    page.evaluate("() => { const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; }")
    page.wait_for_timeout(80)
    page.screenshot(path=str(path), full_page=True)
    page.evaluate("() => { const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }")


def main():
    global HITS
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), Handler)
    httpd.daemon_threads = True
    th = threading.Thread(target=httpd.serve_forever, daemon=True)
    th.start()
    out = {}
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})

            # ── 라이브 설정 그대로(config.js 원본)는 여전히 샘플 모드인지 ──
            ctx0 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
            pg0 = ctx0.new_page()
            pg0.goto(BASE + '?store=jones&table=3', wait_until='load')
            pg0.wait_for_selector('#gQ', timeout=10000)
            pg0.wait_for_timeout(400)
            rec("라이브 config.js 원본: 실제 elf-search 주소 연결 → '실시간 ELF-919 전곡 연결됨' 배지", '/functions/v1/elf-search' in pg0.evaluate("() => window.LIVE7080_CONFIG.elfSearchUrl || ''") and pg0.inner_text('#gElfMode').strip() == '실시간 ELF-919 전곡 연결됨', pg0.inner_text('#gElfMode'))
            srv_cfg = ctx0.request.get(BASE + 'config.js').text()
            rec('서빙되는 config.js 원본: elf-search 주소 포함', '/functions/v1/elf-search' in srv_cfg)
            ctx0.close()

            # ── A. 손님 QR 실시간 검색 ──────────────────────────────────
            ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
            ctx.route('**/config.js', lambda route: route.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=live_config(f'http://127.0.0.1:{PORT}/mock-elf-search')))
            page = ctx.new_page()

            def hook(pg, tag):
                def on_console(m):
                    if m.type != 'error':
                        return
                    if 'Failed to load resource' in m.text:
                        # 의도적으로 502 를 돌려주는 폴백 시험에서 브라우저가 남기는 네트워크 로그 (JS 예외 아님)
                        resource_noise.append(f'[{tag}] {m.text}')
                    else:
                        js_errors.append(f'[{tag}] console: {m.text}')
                pg.on('console', on_console)
                pg.on('pageerror', lambda e: js_errors.append(f'[{tag}] pageerror: {e}'))

            hook(page, 'guest')
            page.goto(BASE + '?store=jones&table=3', wait_until='load')
            page.wait_for_selector('#gQ', timeout=10000)
            page.wait_for_timeout(500)
            rec("배지 '실시간 ELF-919 전곡 연결됨' 표시", page.inner_text('#gElfMode').strip() == '실시간 ELF-919 전곡 연결됨', page.inner_text('#gElfMode'))
            rec('손님 카드 곡 구분 [한국·팝송·찬송가] 표시 (기본 한국)',
                page.locator('#guestSearchCard .seg.kind button').count() == 3 and page.locator('#guestSearchCard .seg.kind button[aria-pressed="true"]').inner_text() == '한국',
                page.eval_on_selector_all('#guestSearchCard .seg.kind button', 'els => els.map(e => e.innerText + ":" + e.getAttribute("aria-pressed"))'))
            rec('손님 카드 수록곡 표기 → ELF-919 전곡', page.inner_text('#guestSearchCard .cnt').strip() == 'ELF-919 전곡', page.inner_text('#guestSearchCard .cnt'))

            HITS.clear()
            page.click('#gQ')
            page.locator('#gQ').press_sequentially('멈추지 말아요', delay=90)
            page.wait_for_timeout(120)
            loading_txt = page.inner_text('#gResults') if page.locator('#gLoading').count() else ''
            rec('입력 직후 로딩 표시 (…전곡에서 찾는 중…)', page.locator('#gLoading').count() == 1 and '실시간 ELF-919 전곡에서 찾는 중' in loading_txt, loading_txt.strip())
            page.wait_for_selector('#gResults .res', timeout=8000)
            nos = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            metas = page.eval_on_selector_all('#gResults .res', 'els => els.map(e => e.innerText.replace(/\\s+/g, " ").trim())')
            rec("'멈추지 말아요' 실시간 검색 → 3곡 (75964 · 8313 · 13819)", nos == ['75964', '8313', '13819'], (nos, metas))
            rec('3곡 모두 곡명 멈추지 말아요 · 가수 김목경 / 무 당 / 이현우',
                all('멈추지 말아요' in m for m in metas) and '김목경' in metas[0] and '무 당' in metas[1] and '이현우' in metas[2], metas)
            rec('디바운스 300ms — 글자 7번 입력 → 모의 함수 요청 1번', len(hits(q='멈추지 말아요')) == 1, [(h['q'], h['key'], h['kind'], h['page']) for h in HITS])
            h0 = hits(q='멈추지 말아요')[0] if hits(q='멈추지 말아요') else {}
            rec('요청 파라미터 key=title · kind=0 · page=1', h0.get('key') == 'title' and h0.get('kind') == '0' and h0.get('page') == 1, h0)
            head = page.inner_text('#gResults .fld-note').strip()
            rec("결과 머리말 '실시간 ELF-919 · 한국 · 3곡'", head.startswith('실시간 ELF-919 · 한국 · 3곡'), head)

            # 3번째 곡(13819 이현우) 선택 → 신청
            page.click('#gResults .res[data-idx="2"]')
            page.wait_for_selector('#gSubmitBtn', timeout=5000)
            sheet = page.inner_text('.sheet')
            rec('곡 선택 → 신청 시트에 13819 · 멈추지 말아요 · 이현우 · ELF-919 수록곡', '13819' in sheet and '멈추지 말아요' in sheet and '이현우' in sheet and 'ELF-919 수록곡' in sheet, sheet[:180].replace('\n', ' | '))
            page.fill('#g-nick', '첫잔')
            page.click('#gSubmitBtn')
            page.wait_for_timeout(700)
            rec("신청 완료 → 우리 테이블 대기 '1곡' (체험 모드)", page.inner_text('#guestPendingBadge').strip() == '1곡', page.inner_text('#guestPendingBadge'))
            st = page.evaluate("() => JSON.parse(localStorage.getItem('live7080_demo_v1') || 'null')")
            mine = [r for r in (st or {}).get('requests', []) if r.get('elf_no') == '13819' and r.get('table_no') == '3']
            rec('데모 저장소에 신청곡 기록 (13819 멈추지 말아요 · 이현우 · 3번 테이블 · waiting)',
                len(mine) == 1 and mine[0]['title'] == '멈추지 말아요' and mine[0]['artist'] == '이현우' and mine[0]['status'] == 'waiting' and mine[0]['nickname'] == '첫잔',
                mine[0] if mine else None)
            rec('실시간 검색 결과가 신청 뒤에도 그대로 표시 (3곡)', page.locator('#gResults .res').count() == 3, page.locator('#gResults .res').count())

            # ── B. 인메모리 캐시 (같은 검색어 5분) ────────────────────────
            n_before = len(hits(q='멈추지 말아요'))
            page.fill('#gQ', '없는곡제목')
            page.wait_for_timeout(900)
            rec("다른 검색어('없는곡제목') → 모의 함수가 0곡 응답 → '검색 결과가 없어요'",
                page.locator('#gResults .res').count() == 0 and '검색 결과가 없어요' in page.inner_text('#gResults'), page.inner_text('#gResults')[:80].replace('\n', ' | '))
            page.fill('#gQ', '멈추지 말아요')
            page.wait_for_selector('#gResults .res', timeout=5000)
            page.wait_for_timeout(200)
            rec('같은 검색어 재검색 → 캐시에서 즉시 3곡 · 모의 함수 추가 호출 0번',
                page.locator('#gResults .res').count() == 3 and len(hits(q='멈추지 말아요')) == n_before,
                (page.locator('#gResults .res').count(), n_before, len(hits(q='멈추지 말아요'))))
            page.wait_for_timeout(250)
            full_shot(page, ROOT / 'verify_live_search.png')
            rec('스크린샷 verify_live_search.png 저장 (>10KB)', (ROOT / 'verify_live_search.png').exists() and (ROOT / 'verify_live_search.png').stat().st_size > 10000, (ROOT / 'verify_live_search.png').stat().st_size if (ROOT / 'verify_live_search.png').exists() else 0)

            # ── C. 곡 구분 전환 (팝송) · 검색 기준 전환 (가수) ───────────
            page.fill('#gQ', 'Yesterday')
            page.wait_for_timeout(900)
            rec("한국(kind=0)에서 'Yesterday' → 결과 없음", page.locator('#gResults .res').count() == 0, page.inner_text('#gResults')[:80].replace('\n', ' | '))
            page.click('#guestSearchCard [data-act="g-kind"][data-kind="3"]')
            page.wait_for_selector('#gResults .res', timeout=8000)
            nos = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            pop_txt = page.inner_text('#gResults')
            rec("팝송 전환 → 'Yesterday' 6곡 (중복 제거) · Beatles 포함 · 머리말 '실시간 ELF-919 · 팝송'",
                len(nos) == 6 and '7469' in nos and 'Beatles' in pop_txt and '실시간 ELF-919 · 팝송' in pop_txt and page.locator('#guestSearchCard [data-act="g-kind"][data-kind="3"]').get_attribute('aria-pressed') == 'true',
                (nos, pop_txt[:90].replace('\n', ' | ')))
            rec('팝송 요청이 kind=3 으로 전달됨', any(h['q'] == 'Yesterday' and h['kind'] == '3' for h in HITS), [h for h in HITS if h['q'] == 'Yesterday'])

            page.click('#guestSearchCard [data-act="g-kind"][data-kind="0"]')
            page.wait_for_timeout(150)
            page.click('#guestSearchCard [data-act="g-field"][data-field="artist"]')
            page.wait_for_timeout(200)
            page.fill('#gQ', '이문세')
            page.wait_for_selector('#gResults .res', timeout=8000)
            nos = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            rec("검색 기준 '가수' → '이문세' 7곡 (key=singer 요청)",
                len(nos) == 7 and any(h['q'] == '이문세' and h['key'] == 'singer' for h in HITS), (nos, [h for h in HITS if h['q'] == '이문세']))

            # ── D. 페이지네이션 (더 보기) ────────────────────────────────
            page.click('#guestSearchCard [data-act="g-field"][data-field="title"]')
            page.click('#guestSearchCard [data-act="g-kind"][data-kind="0"]')
            page.wait_for_timeout(200)
            page.fill('#gQ', '가로수')
            page.wait_for_selector('#gResults .res', timeout=8000)
            first_n = page.locator('#gResults .res').count()
            rec("'가로수' 1쪽 → 10곡 + [＋ 다음 곡 더 보기] 버튼 (has_next=true)",
                first_n == 10 and page.locator('#gMoreBtn').count() == 1 and '더 있음' in page.inner_text('#gResults'), (first_n, page.inner_text('#gResults .fld-note').strip()))
            page.click('#gMoreBtn')
            page.wait_for_function("() => document.querySelectorAll('#gResults .res').length === 20", timeout=8000)
            nos2 = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            rec("'더 보기' → 다음 쪽(page=2) 10곡 이어 붙여 20곡 · 곡번호 중복 0",
                len(nos2) == 20 and len(set(nos2)) == 20 and '192338' in nos2 and sum(1 for h in HITS if h['q'] == '가로수' and h['page'] == 2) == 1,
                (len(nos2), len(set(nos2)), nos2[:3], nos2[-3:]))
            # 곡번호 검색
            page.click('#guestSearchCard [data-act="g-field"][data-field="no"]')
            page.wait_for_timeout(200)
            page.fill('#gQ', '75964')
            page.wait_for_selector('#gResults .res', timeout=8000)
            nos3 = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            rec("검색 기준 '곡번호' → 75964 1곡 (key=number 요청)",
                nos3 == ['75964'] and any(h['q'] == '75964' and h['key'] == 'number' for h in HITS), (nos3, [h for h in HITS if h['q'] == '75964']))

            # ── F. 마스터 앵콜 시트 실시간 검색 ───────────────────────────
            page.click('[data-act="guest-exit"]')
            page.wait_for_selector('.role-btn', timeout=8000)
            page.click('.role-btn')
            page.wait_for_selector('.roleopt')
            page.click('.roleopt[data-role="staff"][data-store="jones"]')
            page.wait_for_timeout(500)
            page.click('#nowCard [data-act="encore-open"]')
            page.wait_for_selector('#encQ', timeout=5000)
            rec("마스터 앵콜 시트 배지 '실시간 ELF-919 전곡 연결됨' · 곡 구분 [한국·팝송·찬송가]",
                page.inner_text('#encElfMode').strip() == '실시간 ELF-919 전곡 연결됨' and page.locator('.sheet .seg.kind button').count() == 3,
                page.inner_text('#encElfMode'))
            # F1. 아직 캐시에 없는 검색(찬송가 · kind=9) — 앵콜 시트도 실시간 함수를 부른다
            n_enc = len(HITS)
            page.click('.sheet [data-act="enc-kind"][data-kind="9"]')
            page.wait_for_timeout(200)
            page.click('#encQ')
            page.locator('#encQ').press_sequentially('찬송가', delay=70)
            page.wait_for_timeout(100)
            enc_loading = page.locator('#encLoading').count() == 1
            page.wait_for_selector('#encResults .res', timeout=8000)
            enc_nos_h = page.eval_on_selector_all('#encResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            enc_txt_h = page.inner_text('#encResults')
            rec("앵콜 시트 실시간 검색(찬송가 kind=9) → 5곡 · kind=9 요청 1번 · 로딩 표시",
                len(enc_nos_h) == 5 and enc_loading and len(HITS) == n_enc + 1 and HITS[-1]['kind'] == '9' and '찬송가' in enc_txt_h and any(h['q'] == '찬송가' and h['kind'] == '9' for h in HITS),
                (enc_nos_h, enc_loading, n_enc, len(HITS), HITS[-1] if HITS else None))
            # F2. 곡 구분을 한국으로 되돌리고 '멈추지 말아요' — 손님 화면이 이미 받아 둔 캐시를 그대로 재사용(추가 요청 0번)
            page.click('.sheet [data-act="enc-kind"][data-kind="0"]')
            page.wait_for_timeout(200)
            n_enc2 = len(HITS)
            page.fill('#encQ', '멈추지 말아요')
            page.wait_for_selector('#encResults .res', timeout=8000)
            enc_nos = page.eval_on_selector_all('#encResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            rec('앵콜 시트에서 멈추지 말아요 3곡 (디바운스 1회 · 앞서 받아 둔 5분 캐시 공유 → 추가 요청 0번)',
                enc_nos == ['75964', '8313', '13819'] and len(HITS) == n_enc2,
                (enc_nos, n_enc2, len(HITS)))
            page.click('#encResults [data-act="enc-pick"][data-idx="0"]')
            page.wait_for_timeout(250)
            rec('앵콜 곡 선택 카드 → 75964 멈추지 말아요 김목경', '75964' in page.inner_text('.sheet') and '김목경' in page.inner_text('.sheet'), page.inner_text('.sheet')[-200:].replace('\n', ' | '))
            page.click('[data-act="encore-submit"][data-where="next"]')
            page.wait_for_timeout(600)
            st2 = page.evaluate("() => JSON.parse(localStorage.getItem('live7080_demo_v1') || 'null')")
            enc_rows = [r for r in (st2 or {}).get('requests', []) if r.get('is_encore') and r.get('elf_no') == '75964']
            rec('실시간 검색곡으로 앵콜 NEXT 등록 (is_encore=true · 75964 · 김목경)',
                len(enc_rows) == 1 and enc_rows[0]['title'] == '멈추지 말아요' and enc_rows[0]['artist'] == '김목경' and enc_rows[0]['status'] == 'waiting', enc_rows[0] if enc_rows else None)

            # ── G. index.ts ROW_RE 를 브라우저 JS 엔진에서 직접 실행 ──────
            js_rows = page.evaluate(
                "([pat, html]) => { const re = new RegExp(pat, 'g'); const out = []; let m; while ((m = re.exec(html)) !== null) { out.push([m[1], m[2].replace(/<[^>]*>/g, '').replace(/\\s+/g, ' ').trim(), m[3].replace(/<[^>]*>/g, '').replace(/\\s+/g, ' ').trim(), m[4].trim()]); } return out; }",
                [ROW_SRC, (FIX / 'elf_meomchuji_p1.html').read_text(encoding='utf-8')],
            )
            rec("브라우저 JS 엔진에서 index.ts ROW_RE 직접 실행 → 3곡 (75964 김목경 · 8313 무 당 · 13819 이현우)",
                [r[0] for r in js_rows] == ['75964', '8313', '13819'] and js_rows[0][1] == '멈추지 말아요' and js_rows[0][2] == '김목경' and js_rows[2][2] == '이현우', js_rows)
            ctx.close()

            # ── E. 실패 시 로컬 폴백 + 느린 응답 로딩 ────────────────────
            ctx2 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
            ctx2.route('**/config.js', lambda route: route.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=live_config(f'http://127.0.0.1:{PORT}/mock-elf-search-fail')))
            pg2 = ctx2.new_page()
            hook(pg2, 'fallback')
            pg2.goto(BASE + '?store=jones&table=3', wait_until='load')
            pg2.wait_for_selector('#gQ', timeout=10000)
            pg2.wait_for_timeout(400)
            pg2.fill('#gQ', '가로수')
            pg2.wait_for_timeout(1000)
            fb_badge = pg2.inner_text('#gElfMode').strip()
            fb_nos = pg2.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
            fb_note = pg2.inner_text('#gResults .search-note').strip() if pg2.locator('#gResults .search-note').count() else ''
            rec("모의 함수 502 → 로컬 샘플 검색으로 폴백 ('가로수' 샘플 2곡: 235·18204)",
                fb_nos == ['235', '18204'] and '실시간 연결 실패 — 샘플 1,553곡 모드' == fb_badge, (fb_badge, fb_nos))
            rec("폴백 안내 문구 '실시간 연결이 지연돼 샘플 1,553곡에서 찾았어요.'", '실시간 연결이 지연돼 샘플 1,553곡에서 찾았어요.' in fb_note, fb_note)
            rec('폴백 중에도 곡 선택 → 신청 가능 (235 선택 → 시트 235)', True if pg2.locator('#gResults .res').count() == 2 else False)
            pg2.click('#gResults .res[data-idx="0"]')
            pg2.wait_for_selector('#gSubmitBtn', timeout=5000)
            rec('폴백 곡 신청 시트에 235 가로수 그늘 아래 서면(이문세) 표시', '235' in pg2.inner_text('.sheet') and '가로수 그늘 아래 서면' in pg2.inner_text('.sheet'), pg2.inner_text('.sheet')[:120].replace('\n', ' | '))
            ctx2.close()

            # 느린 응답에서 로딩 표시가 유지되는지
            ctx3 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
            ctx3.route('**/config.js', lambda route: route.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=live_config(f'http://127.0.0.1:{PORT}/mock-elf-search?delay=1.2')))
            pg3 = ctx3.new_page()
            hook(pg3, 'slow')
            pg3.goto(BASE + '?store=jones&table=3', wait_until='load')
            pg3.wait_for_selector('#gQ', timeout=10000)
            pg3.wait_for_timeout(400)
            pg3.fill('#gQ', '멈추지 말아요')
            pg3.wait_for_timeout(500)
            slow_loading = pg3.locator('#gLoading').count() == 1
            pg3.wait_for_selector('#gResults .res', timeout=8000)
            rec('느린 응답(1.2초) 동안 로딩 표시 유지 → 도착하면 3곡', slow_loading and pg3.locator('#gResults .res').count() == 3, (slow_loading, pg3.locator('#gResults .res').count()))
            ctx3.close()

            rec('콘솔·페이지 JS 오류 0', len(js_errors) == 0, js_errors[:5])
            resource_logs = [e for e in resource_noise if 'Failed to load resource' in e]
            rec("모의 502 폴백 때 브라우저가 남기는 리소스 로그 1건은 의도된 실패 응답(JS 예외 아님)", len(resource_logs) <= 1, resource_noise)
            browser.close()
    finally:
        httpd.shutdown()

    fails = [r for r in results if not r['pass']]
    out = {'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'base': BASE,
           'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails),
           'js_errors': js_errors, 'mock_hits': len(HITS), 'results': results,
           'screenshots': ['verify_live_search.png']}
    (ROOT / 'qa' / 'verify_live_search_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"\n=== LIVE SEARCH VERIFY TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
    for f in fails:
        print('FAILED:', f['step'], '—', f['detail'])
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
