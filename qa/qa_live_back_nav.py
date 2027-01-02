#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브7080 라이브 GitHub Pages — 뒤로가기 내비게이션 + 체험(데모) 자유 신청 스모크 검증 (Playwright 390px).

  라이브: https://gmaijjo-spec.github.io/Live7080/
  1) 라이브 HTTP 200 · 자동 체험(데모) 모드 · 첫 화면 [← 이전] 숨김
  2) 탭 이동 → [← 이전] 표시(44px 이상) · 모달 열기 → page.go_back() = 모달만 닫힘 → [← 이전] = 이전 탭
  3) 역할 시트에서 손님(jones 3번 테이블) 선택 → ?store=jones&table=3 주소 · [← 이전] 표시
  4) 체험(데모) 모드 손님 검색: 결과에 ‘신청 불가’ 없음 · 대기 제한 안내 · 실제 신청 성공(1곡) → 주소 유지
  5) 신청 시트 뒤로가기 = 시트만 닫힘 → [← 이전] = 본사 화면 복귀(주소 ?store 제거)
  6) 콘솔 JS 오류 0
"""
import datetime
import json
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

BASE = os.environ.get('LIVE7080_LIVE_URL', 'https://gmaijjo-spec.github.io/Live7080/')
ROOT = pathlib.Path('/workspace/work/live7080-web')
OUT = ROOT / 'qa' / 'qa_live_back_nav_results.json'

results = []


def rec(step, ok, detail=''):
    results.append({'step': step, 'pass': bool(ok), 'detail': str(detail)[:500]})
    print(('PASS ' if ok else 'FAIL ') + step + (f' — {str(detail)[:240]}' if detail != '' else ''), flush=True)


errors = []
with sync_playwright() as p:
    b = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'})
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
    pg = ctx.new_page()
    pg.on('console', lambda m: errors.append('console: ' + m.text) if (m.type == 'error' and 'Failed to load resource' not in m.text) else None)
    pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))

    resp = pg.goto(BASE, wait_until='load')
    pg.wait_for_selector('.role-btn', timeout=20000)
    pg.wait_for_timeout(700)

    def tab_id():
        el = pg.locator('button.tab[aria-selected="true"]')
        return el.get_attribute('data-tab') if el.count() else ''

    def back_btn():
        return pg.locator('[data-act="nav-back"]')

    def depth():
        return pg.evaluate("() => (history.state && history.state.depth) || 0")

    rec('라이브 HTTP 200 · 자동 체험(데모) 모드', resp is not None and resp.status == 200 and '체험(데모) 모드' in pg.inner_text('#demoBar'), resp.status if resp else None)
    rec('첫 화면(본사 협력사): [← 이전] 숨김 · depth 0', back_btn().is_hidden() and tab_id() == 'stores' and depth() == 0, (back_btn().is_hidden(), tab_id(), depth()))
    pg.click('button.tab[data-tab="billing"]')
    pg.wait_for_timeout(400)
    bb = back_btn().bounding_box()
    rec('탭 정산·요금 → [← 이전] 표시 · 터치 영역 44px 이상', (not back_btn().is_hidden()) and tab_id() == 'billing' and bb is not None and bb['height'] >= 44 and bb['width'] >= 44, bb)
    pg.click('button.tab[data-tab="catalog"]')
    pg.wait_for_timeout(400)
    pg.click('[data-act="catalog-add-open"]')
    pg.wait_for_timeout(400)
    rec('수동 곡 추가 모달 열림 (depth 3)', pg.locator('.sheet').count() == 1 and depth() == 3, (pg.locator('.sheet').count(), depth()))
    pg.go_back()
    pg.wait_for_timeout(400)
    rec('page.go_back() → 모달만 먼저 닫힘 (ELF 곡DB 탭 유지)', pg.locator('.sheet').count() == 0 and tab_id() == 'catalog' and depth() == 2, (pg.locator('.sheet').count(), tab_id(), depth()))
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(420)
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(420)
    rec('[← 이전] ×2 → 첫 화면(협력사) 복귀 · 버튼 숨김', tab_id() == 'stores' and back_btn().is_hidden() and depth() == 0, (tab_id(), back_btn().is_hidden(), depth()))

    # 역할 시트 → 손님(jones 3번 테이블)
    pg.click('.role-btn')
    pg.wait_for_timeout(400)
    rec('역할 바꾸기 시트 열림', pg.locator('.sheet').count() == 1 and depth() == 1, (pg.locator('.sheet').count(), depth()))
    pg.click('.roleopt[data-role="guest"][data-store="jones"]')
    pg.wait_for_timeout(650)
    rec('손님 화면 선택 → ?store=jones&table=3 주소 · [← 이전] 표시', ('store=jones' in pg.url and 'table=3' in pg.url) and pg.locator('#gQ').count() == 1 and (not back_btn().is_hidden()), (pg.url.replace(BASE, ''), back_btn().is_hidden()))
    rec('체험(데모) 손님 화면: 대기 0곡 · “대기 제한 없이” 안내', pg.inner_text('#guestPendingBadge').strip() == '0곡' and pg.locator('#demoFreeNotice').count() == 1 and '대기 제한 없이' in pg.inner_text('#demoFreeNotice'), (pg.inner_text('#guestPendingBadge'), pg.inner_text('#demoFreeNotice')[:60] if pg.locator('#demoFreeNotice').count() else ''))
    pg.fill('#gQ', '가로수')
    pg.wait_for_selector('#gResults .res', timeout=20000)
    pg.wait_for_timeout(350)
    res_txt = pg.inner_text('#gResults')
    res_count = pg.locator('#gResults .res').count()
    res_dis = pg.evaluate("() => Array.from(document.querySelectorAll('#gResults .res')).some(b => b.disabled)")
    rec('실시간 ELF-919 검색 결과에 ‘신청 불가’ 없음 · 버튼 모두 활성', res_count > 0 and not res_dis and '신청 불가' not in res_txt and pg.locator('#gDirectBtn').is_enabled(), (res_count, res_dis, '신청 불가' in res_txt))
    pg.locator('#gResults .res').first.click()
    pg.wait_for_timeout(420)
    rec('곡 선택 → 노래 신청 시트 열림', pg.locator('.sheet').count() == 1 and '노래 신청' in pg.inner_text('.sheet-h'), pg.inner_text('.sheet-h')[:40] if pg.locator('.sheet').count() else '')
    pg.fill('#g-nick', '라이브점검')
    pg.click('#gSubmitBtn')
    pg.wait_for_timeout(1200)
    rec('체험(데모) 손님 신청 성공 → 우리 테이블 대기 1곡', pg.locator('.sheet').count() == 0 and pg.inner_text('#guestPendingBadge').strip() == '1곡', (pg.locator('.sheet').count(), pg.inner_text('#guestPendingBadge')))
    pg.locator('#gResults .res').first.click()
    pg.wait_for_timeout(420)
    pg.go_back()
    pg.wait_for_timeout(450)
    rec('신청 시트에서 뒤로가기 → 시트만 닫힘 (손님 화면·주소 유지)', pg.locator('.sheet').count() == 0 and pg.locator('#gQ').count() == 1 and 'store=jones' in pg.url and 'table=3' in pg.url, (pg.locator('.sheet').count(), pg.url.replace(BASE, '')))
    pg.click('[data-act="nav-back"]')
    pg.wait_for_timeout(520)
    rec('[← 이전] → 본사 관리자 화면 복귀 (주소 ?store 제거)', '본사 관리자' in pg.inner_text('.role-btn') and 'store=' not in pg.url and tab_id() == 'stores', (pg.inner_text('.role-btn')[:40], pg.url.replace(BASE, ''), tab_id()))
    rec('콘솔 JS 오류 0 · pageerror 0', len(errors) == 0, errors[:4])
    b.close()

fails = [r for r in results if not r['pass']]
out = {'url': BASE, 'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'), 'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails), 'failed': fails, 'results': results, 'js_errors': errors}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
print(f"\n=== LIVE BACK NAV (Live7080) TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
sys.exit(1 if fails else 0)
