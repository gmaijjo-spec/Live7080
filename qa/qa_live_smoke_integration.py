#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브7080 라이브 GitHub Pages — 멤버십·보관함 통합 + 전광판 화면 항상 켜짐 스모크 검증 (Playwright 390px · 1280×720).

  라이브: https://gmaijjo-spec.github.io/Live7080/
  1) HTTP 200 · 자동 체험(데모) 모드 · 콘솔 JS 오류 0
  2) 사장님: 기존 6탭 유지 + 🎊 멤버십 현황판 진입 → 요약 지표 4개(7명·10개…) · 검색/필터 · 일괄 MP3 카드
  3) 📱 테이블 QR 10장 — 라이브 기준 URL 이 정확히 https://gmaijjo-spec.github.io/Live7080/?store=jones-live-cafe&table=1 ~ 10
  4) 손님 QR(테이블 3): 상단 배지 "📍 존스뮤직라이브카페 · 3번 테이블" · 실시간 ELF-919 검색 정상('멈추지 말아요' 3곡 · 초록 배지)
     · 🎧 내 노래 보관함(존스라이브 멤버십 등록 → 예시 체험 → 김민수 보관함 3개) ↔ 🎤 노래 신청 전환
  5) 📺 전광판: "🔆 화면 항상 켜짐" 버튼 · navigator.wakeLock.request('screen') 호출 · 배지(기본→켜짐 유지 중) · visibilitychange 재요청
  6) 390px 가로 넘침 0 · 스크린샷 qa/live_integration_smoke.png
"""
import datetime
import json
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get('LIVE7080_LIVE_URL', 'https://gmaijjo-spec.github.io/Live7080/')
ROOT = pathlib.Path('/workspace/work/live7080-web')
OUT = ROOT / 'qa' / 'qa_live_smoke_integration_results.json'
SHOT = ROOT / 'qa' / 'live_integration_smoke.png'
SHOTS = ROOT / 'screenshots'
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'

WAKE_STUB = """
(() => {
  window.__wl = { requests: 0, releases: 0, lastType: '' };
  try {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: function (type) {
        window.__wl.requests++; window.__wl.lastType = type;
        var lock = {
          listeners: {},
          addEventListener: function (ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
          release: function () { window.__wl.releases++; return Promise.resolve(); },
          _fire: function (ev) { (this.listeners[ev] || []).forEach(function (f) { f(); }); }
        };
        window.__wl.lock = lock;
        return Promise.resolve(lock);
      }
    } });
  } catch (e) { window.__wl.err = String(e); }
})();
"""

results = []
errors = []


def rec(step, ok, detail=''):
    results.append({'step': step, 'pass': bool(ok), 'detail': str(detail)[:500]})
    print(('PASS ' if ok else 'FAIL ') + step + (f' — {str(detail)[:240]}' if detail != '' else ''), flush=True)


def txt(page, sel):
    loc = page.locator(sel)
    return loc.first.inner_text() if loc.count() else ''


def full_shot(page, path):
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = 'hidden'); const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; }")
    page.wait_for_timeout(120)
    page.screenshot(path=str(path), full_page=True)
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = ''); const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }")


with sync_playwright() as p:
    b = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
    pg = ctx.new_page()

    def hook(page, tag):
        page.on('console', lambda m: errors.append(f'[{tag}] console: {m.text}') if (m.type == 'error' and 'Failed to load resource' not in m.text) else None)
        page.on('pageerror', lambda e: errors.append(f'[{tag}] pageerror: {str(e)}'))
    hook(pg, 'app')

    resp = pg.goto(BASE, wait_until='load', timeout=30000)
    pg.wait_for_selector('.role-btn', timeout=20000)
    pg.wait_for_timeout(800)
    rec('라이브 HTTP 200 · 자동 체험(데모) 모드', resp is not None and resp.status == 200 and '체험(데모) 모드' in txt(pg, '#demoBar'), resp.status if resp else None)
    rec('첫 화면(본사 협력사) · [← 이전] 숨김 · depth 0', pg.locator('[data-act="nav-back"]').first.is_hidden() and pg.evaluate("() => (history.state && history.state.depth) || 0") == 0)

    # ── 사장님 멤버십 ──
    pg.click('.role-btn'); pg.wait_for_timeout(400)
    pg.click('.roleopt[data-role="store_owner"][data-store="jones"]'); pg.wait_for_timeout(600)
    tabs = pg.eval_on_selector_all('button.tab', 'els => els.map(e => e.dataset.tab)')
    rec('사장님 기존 6탭 그대로', tabs == ['master', 'stats', 'settle', 'qr', 'billing', 'settings'], tabs)
    rec('진행 콘솔 🎊 멤버십 진입 버튼 표시', pg.locator('#mbEntryBtn').count() == 1 and '멤버십' in txt(pg, '#mbEntryBtn'), txt(pg, '#mbEntryBtn')[:50])
    pg.click('#mbEntryBtn'); pg.wait_for_timeout(600)
    rec('멤버십 현황판: 요약 지표 4개 (7명 · 이번 달 방문 · 보관 10개 · VIP·단골 5명)',
        txt(pg, '#mbStatMembers') == '7명' and txt(pg, '#mbStatMedia') == '10개' and txt(pg, '#mbStatFam') == '5명' and txt(pg, '#mbStatVisits').endswith('회'),
        (txt(pg, '#mbStatMembers'), txt(pg, '#mbStatVisits'), txt(pg, '#mbStatMedia'), txt(pg, '#mbStatFam')))
    rec('고객 카드 7명 · 검색창 · 등급 필터 4개 · 일괄 MP3 자동 매칭 카드',
        pg.locator('#mbMemberList .mb-mcard').count() == 7 and pg.locator('#mbSearch').count() == 1 and pg.locator('[data-act="mb-filter"]').count() == 4 and pg.locator('#batchMatchCard').count() == 1 and pg.locator('#mbBatchDemoBtn').count() == 1)
    pg.fill('#mbSearch', '이등병'); pg.wait_for_timeout(300)
    rec('검색 "이등병" → 김민수(예시) 1명', pg.locator('#mbMemberList .mb-mcard').count() == 1 and '김민수(예시)' in txt(pg, '#mbMemberList'))
    pg.fill('#mbSearch', ''); pg.wait_for_timeout(300)
    sw = pg.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    rec('멤버십 현황판 390px 가로 넘침 0', sw <= 391, sw)
    pg.screenshot(path=str(SHOT), full_page=False)
    full_shot(pg, SHOTS / 'integrated_membership.png')
    rec('라이브 스크린샷 screenshots/integrated_membership.png 저장', (SHOTS / 'integrated_membership.png').stat().st_size > 20000)

    # ── 📱 테이블 QR 10장 (라이브 기준 URL) ──
    pg.click('[data-act="mb-view"][data-view="qr"]'); pg.wait_for_timeout(700)
    urls = pg.eval_on_selector_all('#mbQrPrintSheet .mb-qrcard', 'els => els.map(e => e.getAttribute("data-url"))')
    expect = [f'{BASE}?store=jones-live-cafe&table={i}' for i in range(1, 11)]
    rec('테이블 QR 카드 10장 (TABLE 1~10 · 고유 SVG 10개)', pg.locator('#mbQrPrintSheet .mb-qrcard').count() == 10 and pg.locator('#mbQrPrintSheet .mq-qr svg').count() == 10 and pg.evaluate("() => new Set(Array.from(document.querySelectorAll('#mbQrPrintSheet .mq-qr')).map(e => e.innerHTML)).size") == 10)
    rec('라이브 QR URL = https://gmaijjo-spec.github.io/Live7080/?store=jones-live-cafe&table=1 ~ 10', urls == expect, urls[:2])
    full_shot(pg, SHOTS / 'integrated_qr6.png')
    rec('라이브 스크린샷 screenshots/integrated_qr6.png 저장 (QR URL 표기 = 실제 라이브 주소)', (SHOTS / 'integrated_qr6.png').stat().st_size > 20000 and 'https://gmaijjo-spec.github.io/Live7080/?store=jones-live-cafe&table=1' in txt(pg, '#mbQrPrintSheet').replace('\n', ''))
    sw = pg.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    rec('QR 10장 화면 390px 가로 넘침 0', sw <= 391, sw)

    # ── 손님 QR ──
    guest = ctx.new_page()
    hook(guest, 'guest')
    gresp = guest.goto(BASE + '?store=jones-live-cafe&table=3', wait_until='load', timeout=30000)
    guest.wait_for_selector('#gQ', timeout=15000)
    guest.wait_for_timeout(900)
    rec('손님 QR HTTP 200 · ?store=jones-live-cafe&table=3', gresp is not None and gresp.status == 200 and 'store=jones-live-cafe' in guest.url and 'table=3' in guest.url, gresp.status if gresp else None)
    rec('상단 배지 = "📍 존스뮤직라이브카페 · 3번 테이블"', txt(guest, '#guestTableBadge').strip() == '📍 존스뮤직라이브카페 · 3번 테이블', txt(guest, '#guestTableBadge'))
    rec('실시간 ELF-919 전곡 연결 배지 (elf-search 정상)', txt(guest, '#gElfMode').strip() == '실시간 ELF-919 전곡 연결됨', txt(guest, '#gElfMode'))
    guest.fill('#gQ', '멈추지 말아요')
    guest.wait_for_selector('#gResults .res', timeout=20000)
    guest.wait_for_timeout(400)
    nos = guest.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
    rec("실시간 elf-search '멈추지 말아요' → 3곡 (75964 · 8313 · 13819)", nos[:3] == ['75964', '8313', '13819'], nos)
    rec('노래 신청 ↔ 보관함 전환 탭 2개', guest.locator('#guestPaneSeg button').count() == 2 and guest.get_attribute('#guestSingTab', 'aria-pressed') == 'true')
    sw = guest.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    rec('손님 노래 신청 화면 390px 가로 넘침 0', sw <= 391, sw)

    # ── 손님 보관함 ──
    guest.click('#guestVaultTab'); guest.wait_for_timeout(600)
    rec('🎧 내 노래 보관함 → "존스라이브 멤버십 등록" (이름+전화번호 2칸 · PIN 없음)',
        txt(guest, '#gvTitle') == '존스라이브 멤버십 등록' and guest.locator('#gvForm input').count() == 2 and guest.locator('#gvForm input[type="password"]').count() == 0)
    guest.click('#gvDemoBtn'); guest.wait_for_timeout(800)
    rec('예시 체험(김민수) → 보관함 열림 · 3개 · 다른 고객 곡 비노출', '김민수(예시) 님의 보관함' in txt(guest, '#vaultTitle') and txt(guest, '#vaultCount').startswith('3개') and guest.locator('#vaultList .mb-media').count() == 3 and '잊혀진 계절' not in txt(guest, '#vaultList'), (txt(guest, '#vaultTitle'), txt(guest, '#vaultCount')))
    guest.click('[data-act="mb-media-play"]'); guest.wait_for_timeout(400)
    rec('보관함 MP3 ▶ 재생 → 재생 상태', guest.evaluate("() => window.Live7080.membership().playing") is not None)
    guest.click('[data-act="mb-media-play"]'); guest.wait_for_timeout(300)
    sw = guest.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    rec('손님 보관함 390px 가로 넘침 0', sw <= 391, sw)
    guest.click('#vaultToSingBtn'); guest.wait_for_timeout(550)
    rec('🎤 노래 신청하러 가기 → 노래 신청 화면으로 복귀 (#gQ)', guest.locator('#gQ').count() == 1 and guest.get_attribute('#guestSingTab', 'aria-pressed') == 'true')
    guest.close()

    # ── 전광판 화면 항상 켜짐 (스텁으로 API 호출 검증) ──
    board = ctx.new_page()
    hook(board, 'board')
    board.add_init_script(WAKE_STUB)
    board.set_viewport_size({'width': 1280, 'height': 720})
    board.goto(BASE + '?mode=board&store=jones', wait_until='load', timeout=30000)
    board.wait_for_timeout(900)
    rec('전광판: 🔆 화면 항상 켜짐 버튼 · 초기 배지 기본', txt(board, '#wakeLockBtn').strip() == '🔆 화면 항상 켜짐' and txt(board, '#wakeLockBadge').strip() == '기본')
    board.click('#wakeLockBtn'); board.wait_for_timeout(500)
    wl = board.evaluate("() => window.__wl")
    rec('클릭 → wakeLock.request("screen") · 배지 켜짐 유지 중', wl['requests'] == 1 and wl['lastType'] == 'screen' and txt(board, '#wakeLockBadge').strip() == '켜짐 유지 중' and board.get_attribute('#wakeLockBtn', 'aria-pressed') == 'true', (wl['requests'], wl['lastType']))
    board.screenshot(path=str(SHOTS / 'integrated_tv_wakelock.png'))
    rec('라이브 스크린샷 screenshots/integrated_tv_wakelock.png 저장 (1280×720 · 배지 켜짐 유지 중)', (SHOTS / 'integrated_tv_wakelock.png').stat().st_size > 20000 and board.evaluate("() => [window.innerWidth, window.innerHeight]") == [1280, 720])
    board.evaluate("() => { window.__wl.lock._fire('release'); document.dispatchEvent(new Event('visibilitychange')); }")
    board.wait_for_timeout(500)
    rec('visibilitychange 복귀 시 자동 재요청 (requests 2)', board.evaluate("() => window.__wl.requests") == 2 and board.evaluate("() => window.Live7080.wake().state") == 'on')
    rec('전광판 NOW/NEXT/대기 리스트/QR 유지', board.locator('.b-now').count() == 1 and board.locator('.b-next').count() == 1 and board.locator('.b-row').count() >= 1 and board.locator('.b-qr svg').count() == 1)
    board.set_viewport_size({'width': 390, 'height': 844}); board.wait_for_timeout(900)
    bsw = board.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
    rec('전광판 390px 가로 넘침 0', bsw <= 391, bsw)
    board.close()

    # 실제 Wake Lock API (스텁 없이) — 예외 없이 켜지거나 안내
    real = ctx.new_page()
    real.set_viewport_size({'width': 1280, 'height': 720})
    rerr = []
    real.on('pageerror', lambda e: rerr.append(str(e)))
    real.on('console', lambda m: rerr.append(m.text) if m.type == 'error' else None)
    real.goto(BASE + '?mode=board&store=jones', wait_until='load', timeout=30000)
    real.wait_for_timeout(900)
    real.click('#wakeLockBtn'); real.wait_for_timeout(800)
    w = real.evaluate("() => window.Live7080.wake()")
    ok_real = len(rerr) == 0 and ((w['state'] == 'on' and txt(real, '#wakeLockBadge').strip() == '켜짐 유지 중') or (w['state'] == 'off' and '화면 꺼짐 시간을 늘려 주세요' in (w['note'] or '')))
    rec('실제 브라우저 Wake Lock API 호출 — 예외 없음 (상태=' + str(w['state']) + ', 지원=' + str(w['supported']) + ')', ok_real, w)
    real.close()

    rec('콘솔 JS 오류 0 · pageerror 0', len(errors) == 0, errors[:4])
    b.close()

fails = [r for r in results if not r['pass']]
out = {'url': BASE, 'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails), 'failed': fails, 'results': results, 'js_errors': errors}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
print(f"\n=== LIVE INTEGRATION SMOKE (Live7080) TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
sys.exit(1 if fails else 0)
