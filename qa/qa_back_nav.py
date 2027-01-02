#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브7080 — 뒤로가기 내비게이션 전용 Playwright 검증 (390px 모바일).

검증 항목
  1) 첫 화면(본사 협력사): 헤더 [← 이전] 숨김 · 히스토리 기준점(depth 0)
  2) 탭 전환(협력사 → 정산·요금 → ELF 곡DB): [← 이전] 표시 · 터치 영역 44px 이상
  3) 모달 열기 → page.go_back() → 모달만 먼저 닫힘(탭 유지) → 앞으로 가기 = 모달 다시 열림
  4) [← 이전] 버튼 → 이전 탭 복귀 → 첫 화면에서 버튼 숨김
  5) 모달 안 닫기 버튼 44px + '닫기' 표시 · Escape = 모달 닫기 / 모달 없으면 이전 화면
  6) 역할 전환(데모): 시트 → 사장님 선택(시트 자리를 새 화면으로 교체) → [← 이전] = 본사 화면 복귀
  7) 사장님 탭 이동 후 브라우저 뒤로가기 → 이전 탭 / 스태프·사장님 진행 콘솔 앵콜 시트 뒤로가기
  8) Ctrl+B: 입력창 밖 = 뒤로가기 / 입력창 안 = 동작 안 함
  9) Backspace: 입력창 밖에서도 뒤로가기로 동작하지 않음 · 입력창 안에서는 글자 삭제
 10) 손님 화면(데모 역할 전환): ?store=jones&table=3 주소 · 신청 시트 뒤로가기 → 손님 화면 유지 → [← 이전] → 본사 화면(주소 원복)
 11) 손님 QR 직접 진입(?store=jones&table=3): 첫 화면 = [← 이전] 숨김
 12) 무대 전광판(?mode=board&store=jones): 내비게이션 버튼 없음 · 키보드 단축키에도 깨지지 않음
 13) 390px 가로 넘침 0 (뒤로가기 버튼 표시 상태 전 화면) · 콘솔 오류 0
"""
import functools
import http.server
import json
import os
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path('/workspace/work/live7080-web')
OUT = ROOT / 'qa'
PORT = 8905


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class Srv(socketserver.TCPServer):
    allow_reuse_address = True


threading.Thread(target=lambda: Srv(('127.0.0.1', PORT), functools.partial(Quiet, directory=str(ROOT))).serve_forever(), daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'

results = []
errors = []
overflow = []


def rec(scn, step, ok, detail=''):
    results.append({'scenario': scn, 'step': step, 'pass': bool(ok), 'detail': str(detail)[:600]})
    print(('PASS ' if ok else 'FAIL ') + f'[{scn}] {step}' + (f' — {str(detail)[:240]}' if detail != '' else ''), flush=True)


with sync_playwright() as p:
    browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'})
    ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append('console: ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    pg.on('dialog', lambda d: d.dismiss())

    def boot_fresh():
        pg.goto(BASE, wait_until='load')
        pg.evaluate("() => localStorage.clear()")
        pg.reload(wait_until='load')
        pg.wait_for_selector('.role-btn', timeout=15000)
        pg.wait_for_timeout(500)

    def tab_id():
        el = pg.locator('button.tab[aria-selected="true"]')
        return el.get_attribute('data-tab') if el.count() else ''

    def tab(t):
        pg.click(f'button.tab[data-tab="{t}"]')
        pg.wait_for_timeout(360)

    def back_btn():
        return pg.locator('[data-act="nav-back"]')

    def depth():
        return pg.evaluate("() => (history.state && history.state.depth) || 0")

    def navinfo():
        return pg.evaluate("() => window.Live7080.nav()")

    def go_back_wait():
        pg.go_back()
        pg.wait_for_timeout(380)

    def go_fwd_wait():
        pg.go_forward()
        pg.wait_for_timeout(380)

    def check_overflow(name):
        try:
            sw = pg.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
            iw = pg.evaluate("() => window.innerWidth")
            if sw > iw + 1:
                overflow.append(f'{name}: scrollWidth {sw} > {iw}')
        except Exception as e:  # noqa: BLE001
            overflow.append(f'{name}: eval error {e}')

    # ── 1. 첫 화면 ──
    boot_fresh()
    rec('1-첫화면', '첫 화면(본사 협력사): [← 이전] 숨김', back_btn().is_hidden() and tab_id() == 'stores' and depth() == 0, (back_btn().count(), back_btn().is_hidden(), tab_id(), depth()))
    check_overflow('platform/stores')

    # ── 2. 탭 전환 · 뒤로가기 버튼 ──
    tab('billing')
    rec('2-탭전환', '탭 정산·요금으로 이동 → [← 이전] 표시', (not back_btn().is_hidden()) and tab_id() == 'billing' and depth() == 1, (back_btn().text_content(), tab_id(), depth()))
    bb = back_btn().bounding_box()
    rec('2-탭전환', '[← 이전] 터치 영역 44px 이상 (높이·너비)', bb is not None and bb['height'] >= 44 and bb['width'] >= 44, bb)
    check_overflow('platform/billing')
    tab('catalog')
    rec('2-탭전환', '탭 ELF 곡DB로 이동(depth 2)', tab_id() == 'catalog' and depth() == 2, (tab_id(), depth()))
    check_overflow('platform/catalog')

    # ── 3. 모달 열기 → page.go_back() = 모달만 먼저 닫힘 ──
    pg.click('[data-act="catalog-add-open"]')
    pg.wait_for_timeout(380)
    rec('3-모달', '수동 곡 추가 모달 열림(depth 3)', pg.locator('.sheet').count() == 1 and depth() == 3, (pg.locator('.sheet').count(), depth()))
    xb = pg.locator('.sheet .x').bounding_box()
    after_txt = pg.evaluate("() => getComputedStyle(document.querySelector('.sheet .x'), '::after').content")
    rec('3-모달', '모달 안 닫기 버튼 44px 이상 + "닫기" 표시', xb is not None and xb['height'] >= 44 and xb['width'] >= 44 and '닫기' in (after_txt or ''), (xb, after_txt))
    go_back_wait()
    rec('3-모달', 'page.go_back() → 모달만 먼저 닫힘 (ELF 곡DB 탭 유지)', pg.locator('.sheet').count() == 0 and tab_id() == 'catalog' and depth() == 2, (pg.locator('.sheet').count(), tab_id(), depth()))
    go_fwd_wait()
    rec('3-모달', 'page.go_forward() → 닫았던 모달 다시 열림', pg.locator('.sheet').count() == 1 and 'ELF-919 수록곡 수동 추가' in pg.inner_text('.sheet-h') and tab_id() == 'catalog', (pg.locator('.sheet').count(), pg.inner_text('.sheet-h')[:40] if pg.locator('.sheet').count() else ''))
    go_back_wait()
    rec('3-모달', '다시 뒤로가기 → 모달 닫힘', pg.locator('.sheet').count() == 0 and tab_id() == 'catalog', pg.locator('.sheet').count())

    # ── 4. [← 이전] 버튼 → 이전 탭 → 첫 화면 ──
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(380)
    rec('4-이전버튼', '[← 이전] 버튼 → 이전 탭(정산·요금) 복귀', tab_id() == 'billing' and depth() == 1, (tab_id(), depth()))
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(380)
    rec('4-이전버튼', '[← 이전] 버튼 → 첫 화면(협력사) 복귀 · 버튼 숨김', tab_id() == 'stores' and back_btn().is_hidden() and depth() == 0, (tab_id(), back_btn().is_hidden(), depth()))

    # ── 5. Escape: 모달 닫기 · 모달 없으면 이전 화면 ──
    boot_fresh()
    tab('billing')
    tab('stores')
    pg.click('[data-act="store-edit"][data-id="a7080"]')
    pg.wait_for_timeout(380)
    rec('5-Escape', '(준비) 요금·요금제 모달 열림', pg.locator('.sheet').count() == 1 and depth() == 3, (pg.locator('.sheet').count(), depth()))
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(380)
    rec('5-Escape', 'Escape → 열린 모달 닫기 (협력사 탭 유지)', pg.locator('.sheet').count() == 0 and tab_id() == 'stores' and depth() == 2, (pg.locator('.sheet').count(), tab_id(), depth()))
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(380)
    rec('5-Escape', '모달 없을 때 Escape → 이전 화면(정산·요금) 복귀', tab_id() == 'billing' and depth() == 1, (tab_id(), depth()))

    # ── 6. 역할 전환(데모): 시트 → 사장님 선택 → [← 이전] = 본사 화면 ──
    boot_fresh()
    tab('billing')
    rec('6-역할전환', '(준비) 정산·요금 탭(depth 1)', tab_id() == 'billing' and depth() == 1, (tab_id(), depth()))
    pg.click('.role-btn')
    pg.wait_for_timeout(380)
    rec('6-역할전환', '역할 바꾸기 시트 열림(depth 2)', pg.locator('.sheet').count() == 1 and depth() == 2, (pg.locator('.sheet').count(), depth()))
    pg.click('.roleopt[data-role="store_owner"][data-store="jones"]')
    pg.wait_for_timeout(450)
    rec('6-역할전환', '사장님 선택 → 진행 콘솔 · 시트 닫힘 · 히스토리는 시트 항목을 새 화면으로 교체(depth 2 유지)', pg.locator('.sheet').count() == 0 and '사장님' in pg.inner_text('.role-btn') and tab_id() == 'master' and depth() == 2, (pg.locator('.sheet').count(), pg.inner_text('.role-btn')[:40], tab_id(), depth()))
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(420)
    rec('6-역할전환', '[← 이전] → 역할 바꾸기 직전 화면(본사 · 정산·요금) 복귀', '본사 관리자' in pg.inner_text('.role-btn') and tab_id() == 'billing', (pg.inner_text('.role-btn')[:40], tab_id()))

    # ── 7. 사장님 탭 이동 → 브라우저 뒤로가기 / 앵콜 시트 ──
    pg.click('.role-btn')
    pg.wait_for_timeout(360)
    pg.click('.roleopt[data-role="store_owner"][data-store="jones"]')
    pg.wait_for_timeout(450)
    tab('stats')
    tab('settle')
    rec('7-사장님', '진행 → 집계 → 정산 탭 이동(depth 증가)', tab_id() == 'settle' and not back_btn().is_hidden(), (tab_id(), depth()))
    check_overflow('owner/settle')
    go_back_wait()
    rec('7-사장님', '브라우저 뒤로가기 → 이전 탭(집계) 복귀', tab_id() == 'stats', (tab_id(), depth()))
    go_back_wait()
    rec('7-사장님', '브라우저 뒤로가기 → 진행 탭 복귀', tab_id() == 'master', (tab_id(), depth()))
    pg.click('#nowCard [data-act="encore-open"]')
    pg.wait_for_timeout(420)
    rec('7-사장님', '진행 콘솔 [🔥 앵콜] 시트 열림', pg.locator('.sheet').count() == 1 and '앵콜' in pg.inner_text('.sheet-h'), pg.inner_text('.sheet-h')[:50] if pg.locator('.sheet').count() else '')
    d_before = depth()
    go_back_wait()
    rec('7-사장님', '뒤로가기 → 앵콜 시트만 닫힘 (진행 콘솔 유지)', pg.locator('.sheet').count() == 0 and tab_id() == 'master' and depth() == d_before - 1, (pg.locator('.sheet').count(), tab_id(), depth(), d_before))
    # 스태프(마스터) 콘솔: 하단 탭 없음 · 앵콜 시트 뒤로가기
    pg.click('.role-btn')
    pg.wait_for_timeout(360)
    pg.click('.roleopt[data-role="staff"][data-store="jones"]')
    pg.wait_for_timeout(450)
    rec('7-사장님', '마스터(스태프) 화면 · 하단 탭 없음 · [← 이전] 표시', pg.locator('button.tab').count() == 0 and not back_btn().is_hidden(), (pg.locator('button.tab').count(), back_btn().is_hidden()))
    pg.click('#nowCard [data-act="encore-open"]')
    pg.wait_for_timeout(420)
    go_back_wait()
    rec('7-사장님', '마스터 앵콜 시트 → 뒤로가기로 닫힘', pg.locator('.sheet').count() == 0 and 'master' in pg.evaluate("() => window.Live7080.state.tab"), (pg.locator('.sheet').count(), pg.evaluate("() => window.Live7080.state.tab")))

    # ── 8. Ctrl+B: 입력창 밖 = 뒤로가기 / 입력창 안 = 동작 안 함 ──
    boot_fresh()
    tab('catalog')
    pg.click('[data-act="catalog-add-open"]')
    pg.wait_for_timeout(380)
    pg.fill('#ca-title', '테스트곡')
    pg.focus('#ca-title')
    pg.keyboard.press('Control+b')
    pg.wait_for_timeout(300)
    rec('8-CtrlB', 'Ctrl+B (입력창 안) → 뒤로가지 않음 (모달 유지)', pg.locator('.sheet').count() == 1 and depth() == 2, (pg.locator('.sheet').count(), depth()))
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(360)
    pg.keyboard.press('Control+b')
    pg.wait_for_timeout(380)
    rec('8-CtrlB', 'Ctrl+B (입력창 밖) → 이전 화면(첫 화면 협력사) 복귀', tab_id() == 'stores' and depth() == 0, (tab_id(), depth()))

    # ── 9. Backspace: 뒤로가기로 동작하지 않음 · 입력창 안에서는 글자 삭제 ──
    boot_fresh()
    tab('billing')
    pg.keyboard.press('Backspace')
    pg.wait_for_timeout(360)
    rec('9-Backspace', 'Backspace (입력창 밖) → 뒤로가지 않음 (정산·요금 유지)', tab_id() == 'billing' and depth() == 1, (tab_id(), depth()))
    tab('stores')
    pg.click('[data-act="store-edit"][data-id="a7080"]')
    pg.wait_for_timeout(380)
    pg.fill('#se-name', '가나다')
    pg.focus('#se-name')
    pg.keyboard.press('Backspace')
    pg.wait_for_timeout(300)
    rec('9-Backspace', 'Backspace (입력창 안) → 글자 삭제만 (모달 유지 · 값 "가나")', pg.input_value('#se-name') == '가나' and pg.locator('.sheet').count() == 1 and depth() == 3, (pg.input_value('#se-name'), pg.locator('.sheet').count(), depth()))
    pg.fill('#se-name', 'A 7080 (예시)')

    # ── 10. 손님 화면(역할 전환): 주소 ?store=jones&table=3 · 시트 뒤로가기 · [← 이전] → 본사 ──
    pg.keyboard.press('Escape')
    pg.wait_for_timeout(360)
    pg.click('.role-btn')
    pg.wait_for_timeout(360)
    pg.click('.roleopt[data-role="guest"][data-store="jones"]')
    pg.wait_for_timeout(550)
    rec('10-손님', '역할 시트에서 손님 화면 선택 → ?store=jones&table=3 · [← 이전] 표시', ('store=jones' in pg.url and 'table=3' in pg.url) and pg.locator('#gQ').count() == 1 and (not pg.locator('[data-act="nav-back"]').is_hidden()), (pg.url.replace(BASE, ''), pg.locator('[data-act="nav-back"]').is_hidden()))
    check_overflow('guest/table3/back-visible')
    pg.fill('#gQ', '가로수')
    pg.wait_for_selector('#gResults .res', timeout=15000)
    pg.wait_for_timeout(300)
    pg.locator('#gResults .res').first.click()
    pg.wait_for_timeout(380)
    rec('10-손님', '곡 선택 → 노래 신청 시트 열림', pg.locator('.sheet').count() == 1 and '노래 신청' in pg.inner_text('.sheet-h'), pg.inner_text('.sheet-h')[:40] if pg.locator('.sheet').count() else '')
    go_back_wait()
    rec('10-손님', '뒤로가기 → 신청 시트만 닫힘 (손님 화면·주소 유지)', pg.locator('.sheet').count() == 0 and pg.locator('#gQ').count() == 1 and 'store=jones' in pg.url and 'table=3' in pg.url, (pg.locator('.sheet').count(), pg.url.replace(BASE, '')))
    d_guest = depth()
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(480)
    rec('10-손님', '[← 이전] → 직전 본사 화면(협력사 탭) 복귀 (주소 ?store 제거)', '본사 관리자' in pg.inner_text('.role-btn') and 'store=' not in pg.url and tab_id() == 'stores', (pg.inner_text('.role-btn')[:40], pg.url.replace(BASE, ''), tab_id(), d_guest))

    # ── 11. 손님 QR 직접 진입: 첫 화면 = [← 이전] 숨김 ──
    pg2 = ctx.new_page()
    pg2.on('console', lambda m: errors.append('console(qr): ' + m.text) if m.type == 'error' else None)
    pg2.on('pageerror', lambda e: errors.append('pageerror(qr): ' + str(e)))
    pg2.goto(BASE + '?store=jones&table=3', wait_until='load')
    pg2.wait_for_selector('#gQ', timeout=15000)
    pg2.wait_for_timeout(500)
    rec('11-손님QR', '손님 QR 직접 진입(첫 화면): [← 이전] 숨김 · depth 0', pg2.locator('[data-act="nav-back"]').is_hidden() and pg2.evaluate("() => (history.state && history.state.depth) || 0") == 0, (pg2.locator('[data-act="nav-back"]').is_hidden(), pg2.evaluate("() => history.state && history.state.depth")))
    # 탭 옆에 테이블 번호 선택 → 주소만 교체(뒤로가기 항목 추가 없음)
    pg2.fill('#gQ', '가로수')
    pg2.wait_for_selector('#gResults .res', timeout=15000)
    pg2.wait_for_timeout(250)
    ov = pg2.evaluate("() => [Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), window.innerWidth]")
    rec('11-손님QR', '손님 QR 화면 390px 가로 넘침 0 (뒤로가기 버튼 없음)', ov[0] <= ov[1], ov)
    pg2.close()

    # ── 12. 무대 전광판: 내비게이션 버튼 없음 · 단축키에도 깨지지 않음 ──
    pg3 = ctx.new_page()
    pg3.on('console', lambda m: errors.append('console(board): ' + m.text) if m.type == 'error' else None)
    pg3.on('pageerror', lambda e: errors.append('pageerror(board): ' + str(e)))
    pg3.set_viewport_size({'width': 1280, 'height': 720})
    pg3.goto(BASE + '?mode=board&store=jones', wait_until='load')
    pg3.wait_for_timeout(900)
    rec('12-전광판', '전광판: .board 표시 · 내비게이션 버튼 없음 · 전광판은 내비게이션 제외', pg3.locator('.board').count() == 1 and pg3.locator('[data-act="nav-back"]').count() == 0 and pg3.evaluate("() => window.Live7080.nav().on === false"), pg3.evaluate("() => window.Live7080.nav()"))
    pg3.keyboard.press('Escape')
    pg3.keyboard.press('Control+b')
    pg3.wait_for_timeout(300)
    rec('12-전광판', '전광판에서 Esc·Ctrl+B 눌러도 화면 그대로', pg3.locator('.board').count() == 1 and pg3.evaluate("() => window.Live7080.state.view") == 'board', pg3.evaluate("() => window.Live7080.state.view"))
    pg3.close()

    # ── 13. 390px 가로 넘침 전 화면(뒤로가기 버튼 표시 상태) ──
    boot_fresh()
    for t in ['billing', 'catalog']:
        tab(t)
        check_overflow(f'platform/{t}/back')
    pg.click('.role-btn')
    pg.wait_for_timeout(360)
    pg.click('.roleopt[data-role="store_owner"][data-store="jones"]')
    pg.wait_for_timeout(450)
    for t in ['stats', 'settle', 'qr', 'billing', 'settings', 'master']:
        tab(t)
        check_overflow(f'owner/{t}/back')
    pg.click('.role-btn')
    pg.wait_for_timeout(360)
    pg.click('.roleopt[data-role="staff"][data-store="jones"]')
    pg.wait_for_timeout(450)
    check_overflow('staff/master/back')
    rec('13-레이아웃', '390px 가로 넘침 0 (뒤로가기 버튼 표시 상태 전 화면)', len(overflow) == 0, overflow[:5])
    try:
        pg.screenshot(path=str(ROOT / 'screenshots' / 'back_nav_master.png'))
        rec('13-레이아웃', '스크린샷 back_nav_master.png 저장', True)
    except Exception as e:  # noqa: BLE001
        rec('13-레이아웃', '스크린샷 저장', False, str(e))

    rec('14-콘솔', '콘솔 에러 0 · pageerror 0', len(errors) == 0, errors[:5])
    browser.close()

fails = [r for r in results if not r['pass']]
summary = {'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails), 'failed': fails, 'overflow': overflow, 'js_errors': errors}
(OUT / 'qa_back_nav_results.json').write_text(json.dumps({'summary': summary, 'results': results}, ensure_ascii=False, indent=2), encoding='utf-8')
print(f"\n=== LIVE7080 BACK NAV TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
if fails:
    for f in fails:
        print('FAILED:', f['scenario'], f['step'], f['detail'])
sys.exit(1 if fails else 0)
