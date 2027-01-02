#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Live7080 실전 Supabase(Jdrum 프로젝트) 연결 — 라이브 배포 실동작 검증.

대상: https://gmaijjo-spec.github.io/Live7080/  (config.js = 실전 연결됨)
검증:
  1) 실시간 elf-search Edge Function 정상 응답
  2) ?store=jones-live-cafe&table=1 / table=10 → 상단 배지 1번 / 10번 테이블
  3) 손님 테스트 신청 1건 → 실제 Supabase song_requests 저장 → 새로고침 후 유지 (스크립트 밖에서 SQL 삭제)
  4) ?demo=1 체험 모드 = 실 DB 분리 (demo bar · localStorage 저장 · Supabase 미기록)
  5) 콘솔 JS 오류 0 · 390px 가로 넘침 0
  + 실전 모드 기본 주소 = 로그인 화면
"""
import datetime
import json
import os
import pathlib
import sys

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
SHOTS = ROOT / 'screenshots'
BASE = os.environ.get('LIVE7080_LIVE_URL', 'https://gmaijjo-spec.github.io/Live7080/')
SUPA = 'https://nsmyphrgrxmpgsedvwvm.supabase.co'
ELF = SUPA + '/functions/v1/elf-search'
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'

results = []
js_errors = []


def rec(name, ok, detail=None):
    results.append({'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + ((' — ' + str(detail)) if detail is not None else ''))


def txt(pg, sel):
    return pg.inner_text(sel).strip() if pg.locator(sel).count() else ''


def hook(pg, tag):
    def on_console(m):
        if m.type != 'error':
            return
        t = m.text
        if 'Failed to load resource' in t:
            js_errors.append(f'[{tag}] resource: {t}')
        else:
            js_errors.append(f'[{tag}] console: {t}')
    pg.on('console', on_console)
    pg.on('pageerror', lambda e: js_errors.append(f'[{tag}] pageerror: {e}'))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})

        # ── 0) elf-search 직접 응답 ──
        ctx0 = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
        r = ctx0.request.get(ELF + '?q=%EB%A9%88%EC%B6%94%EC%A7%80%20%EB%A7%90%EC%95%84%EC%9A%94&key=title&kind=0&page=1')
        body = None
        try:
            body = r.json()
        except Exception:
            body = None
        nos = [s.get('elf_no') for s in (body or {}).get('songs', [])]
        rec('실시간 elf-search 정상 응답 (HTTP 200 · ok:true · 멈추지 말아요 3곡 75964/8313/13819)',
            r.status == 200 and body and body.get('ok') is True and nos == ['75964', '8313', '13819'], {'status': r.status, 'nos': nos})

        # ── 1) 실전 모드 기본 주소 = 로그인 화면 ──
        pg = ctx0.new_page()
        hook(pg, 'login')
        pg.goto(BASE, wait_until='load', timeout=30000)
        pg.wait_for_timeout(1200)
        login_txt = txt(pg, 'body')
        rec('실전 연결 기본 주소 = 로그인 화면 (데모 자동진입 아님)',
            '이메일과 비밀번호로 로그인하세요' in login_txt and pg.locator('[data-act="login-submit"]').count() == 1 and pg.locator('#demoBar').count() == 0,
            login_txt[:90].replace('\n', ' | '))
        rec('config.js 실전 연결 확인 (url·publishable key·elfSearchUrl)',
            pg.evaluate("() => { var c = window.LIVE7080_CONFIG || {}; return c.url === 'https://nsmyphrgrxmpgsedvwvm.supabase.co' && /^sb_publishable_/.test(c.anonKey || '') && (c.elfSearchUrl || '').indexOf('/functions/v1/elf-search') > 0; }"))
        ctx0.close()

        # ── 2) 손님 table=1 (실 DB) ──
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
        page = ctx.new_page()
        hook(page, 'guest1')
        page.goto(BASE + '?store=jones-live-cafe&table=1', wait_until='load', timeout=30000)
        page.wait_for_selector('#gQ', timeout=15000)
        page.wait_for_timeout(1200)
        badge1 = txt(page, '#guestTableBadge')
        rec('?store=jones-live-cafe&table=1 → 상단 배지 "존스뮤직라이브카페 · 1번 테이블" (실 DB 매장명)',
            '존스뮤직라이브카페' in badge1 and '1번 테이블' in badge1, badge1)
        rec('손님 화면 실전 모드 (체험 바 없음 · 실 DB 대기 제한 bar data-limit=1 · 0 / 3곡)',
            page.locator('#demoBar').count() == 0 and page.locator('#guestLimitBar').count() == 1
            and page.locator('#guestLimitBar').get_attribute('data-limit') == '1'
            and txt(page, '#guestPendingBadge') == '0 / 3곡',
            (page.locator('#guestLimitBar').get_attribute('data-limit'), txt(page, '#guestPendingBadge')))
        rec('실시간 ELF-919 배지 (손님 검색 카드)', txt(page, '#gElfMode') == '실시간 ELF-919 전곡 연결됨', txt(page, '#gElfMode'))
        sw = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        rec('손님 table=1 화면 390px 가로 넘침 0', sw <= 391, sw)

        # 검색 → 테스트 신청 1건 (실 DB insert)
        page.click('#gQ')
        page.locator('#gQ').press_sequentially('멈추지 말아요', delay=70)
        page.wait_for_selector('#gResults .res', timeout=12000)
        res_nos = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
        rec('손님 화면 실시간 검색 결과 3곡 (75964/8313/13819)', res_nos == ['75964', '8313', '13819'], res_nos)
        page.click('#gResults .res[data-idx="0"]')
        page.wait_for_selector('#gSubmitBtn', timeout=6000)
        page.fill('#g-nick', '라이브검증')
        page.fill('#g-memo', '실전 DB 연결 검증용 — 삭제 예정')
        page.click('#gSubmitBtn')
        page.wait_for_timeout(2500)
        after = txt(page, '#guestPendingBadge')
        toast = txt(page, '#toast')
        rec('테스트 신청 1건 → 실 DB 저장 후 대기 1 / 3곡 · 신청 완료 토스트',
            after == '1 / 3곡' and ('신청 완료' in toast or '대기' in toast), (after, toast[:60]))
        page.screenshot(path=str(SHOTS / 'live_supabase_guest_table1.png'))
        rec('스크린샷 screenshots/live_supabase_guest_table1.png 저장', (SHOTS / 'live_supabase_guest_table1.png').stat().st_size > 15000)

        # 새로고침 후 유지 (Supabase 재조회)
        page.reload(wait_until='load', timeout=30000)
        page.wait_for_selector('#gQ', timeout=15000)
        page.wait_for_timeout(1500)
        after2 = txt(page, '#guestPendingBadge')
        body2 = txt(page, 'body')
        rec('새로고침 후에도 유지 — 대기 1 / 3곡 · 내 대기열에 멈추지 말아요(75964 김목경)',
            after2 == '1 / 3곡' and '멈추지 말아요' in body2 and '75964' in body2.replace(' ', ''),
            (after2, '멈추지 말아요' in body2))
        rec('실전 저장은 localStorage 데모 저장소와 분리 (live7080_demo_v1 없음)',
            page.evaluate("() => localStorage.getItem('live7080_demo_v1')") is None)
        sw = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        rec('신청 후 손님 table=1 화면 390px 가로 넘침 0', sw <= 391, sw)

        # ── 3) table=10 ──
        pg10 = ctx.new_page()
        hook(pg10, 'guest10')
        pg10.goto(BASE + '?store=jones-live-cafe&table=10', wait_until='load', timeout=30000)
        pg10.wait_for_selector('#gQ', timeout=15000)
        pg10.wait_for_timeout(1200)
        badge10 = txt(pg10, '#guestTableBadge')
        rec('?store=jones-live-cafe&table=10 → 상단 배지 "존스뮤직라이브카페 · 10번 테이블"',
            '존스뮤직라이브카페' in badge10 and '10번 테이블' in badge10, badge10)
        sw10 = pg10.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        rec('table=10 화면 390px 가로 넘침 0', sw10 <= 391, sw10)
        pg10.screenshot(path=str(SHOTS / 'live_supabase_guest_table10.png'))
        rec('스크린샷 screenshots/live_supabase_guest_table10.png 저장', (SHOTS / 'live_supabase_guest_table10.png').stat().st_size > 15000)

        # ── 4) ?demo=1 체험 모드 분리 ──
        ctxd = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
        pd = ctxd.new_page()
        hook(pd, 'demo')
        pd.goto(BASE + '?demo=1', wait_until='load', timeout=30000)
        pd.wait_for_timeout(1200)
        rec('?demo=1 → 체험(데모) 모드 배너 표시 · 실 DB 미저장 안내',
            pd.locator('#demoBar').count() == 1 and '실제 DB에는 저장되지 않아요' in txt(pd, '#demoBar'), txt(pd, '#demoBar')[:70])
        pd.goto(BASE + '?demo=1&store=jones-live-cafe&table=1', wait_until='load', timeout=30000)
        pd.wait_for_selector('#gQ', timeout=15000)
        pd.wait_for_timeout(1000)
        demo_badge = txt(pd, '#guestTableBadge')
        # 데모에서 신청 1건 → localStorage에만 저장 · DB 대기 수는 그대로여야 함
        pd.click('#gQ'); pd.locator('#gQ').press_sequentially('멈추지 말아요', delay=60)
        pd.wait_for_selector('#gResults .res', timeout=12000)
        pd.click('#gResults .res[data-idx="1"]')
        pd.wait_for_selector('#gSubmitBtn', timeout=6000)
        pd.fill('#g-nick', '데모검증')
        pd.click('#gSubmitBtn')
        pd.wait_for_timeout(1200)
        demo_state = pd.evaluate("() => JSON.parse(localStorage.getItem('live7080_demo_v1') || 'null')")
        demo_reqs = [x for x in ((demo_state or {}).get('requests') or []) if x.get('nickname') == '데모검증']
        rec('?demo=1 손님 화면 정상 (체험 bar · 대기 제한 없음 안내 · 데모 배지)',
            '1번 테이블' in demo_badge and pd.locator('#demoBar').count() == 1, demo_badge)
        rec('데모 신청은 localStorage(live7080_demo_v1)에만 저장 — 실 DB 테이블=0/3 그대로',
            len(demo_reqs) == 1 and demo_reqs[0].get('title') == '멈추지 말아요', (len(demo_reqs), demo_reqs[0].get('elf_no') if demo_reqs else None))
        # 실 DB의 1번 테이블은 여전히 1/3 (데모 신청이 섞이지 않음) — 새 페이지로 확인
        pgchk = ctx.new_page()
        pgchk.goto(BASE + '?store=jones-live-cafe&table=1', wait_until='load', timeout=30000)
        pgchk.wait_for_selector('#gQ', timeout=15000)
        pgchk.wait_for_timeout(1200)
        chk_badge = txt(pgchk, '#guestPendingBadge')
        rec('데모 신청 후에도 실 DB 1번 테이블 대기 = 1 / 3곡 (분리 확인)', chk_badge == '1 / 3곡', chk_badge)
        ctxd.close()

        rec('콘솔 JS 오류 0', len(js_errors) == 0, js_errors[:5])

        out = {
            'url': BASE,
            'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
            'total': len(results),
            'pass': len(results) - len([x for x in results if not x['ok']]),
            'fail': len([x for x in results if not x['ok']]),
            'failed': [x for x in results if not x['ok']],
            'results': results,
            'js_errors': js_errors,
        }
        (ROOT / 'qa' / 'verify_live_supabase_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
        print(f"\n=== LIVE SUPABASE VERIFY TOTAL {out['total']} · PASS {out['pass']} · FAIL {out['fail']} ===")
        return 0 if out['fail'] == 0 else 1


if __name__ == '__main__':
    sys.exit(main())
