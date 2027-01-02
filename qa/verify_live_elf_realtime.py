#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브 Live7080 — 실제 배포된 Supabase elf-search Edge Function 실시간 검증.

  대상: https://gmaijjo-spec.github.io/Live7080/?store=jones&table=3
  확인: ① 초록 배지 '실시간 ELF-919 전곡 연결됨' (config.js elfSearchUrl 실제 주소)
        ② '멈추지 말아요' 실시간 검색 → 75964 김목경 · 8313 무 당 · 13819 이현우 3곡
        ③ Supabase 함수 응답 HTTP 200 · 콘솔 JS 오류 0건
  스크린샷: work/live7080-web/live_elf_realtime.png
  사용: python3 qa/verify_live_elf_realtime.py
"""
import json
import os
import pathlib

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
LIVE = 'https://gmaijjo-spec.github.io/Live7080/?store=jones&table=3'
SHOT = ROOT / 'live_elf_realtime.png'
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'

results = []
js_errors = []
fn_hits = []


def rec(name, ok, detail=None):
    results.append({'name': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS ' if ok else 'FAIL ') + name + ('' if detail is None else f'  → {detail}'))


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
        page = ctx.new_page()

        def on_console(m):
            if m.type == 'error':
                js_errors.append('console: ' + m.text)

        def on_response(r):
            if '/functions/v1/elf-search' in r.url:
                fn_hits.append({'url': r.url, 'status': r.status})

        page.on('console', on_console)
        page.on('pageerror', lambda e: js_errors.append('pageerror: ' + str(e)))
        page.on('response', on_response)

        page.goto(LIVE, wait_until='load', timeout=30000)
        page.wait_for_selector('#gQ', timeout=15000)
        page.wait_for_timeout(600)

        cfg_url = page.evaluate("() => window.LIVE7080_CONFIG.elfSearchUrl")
        rec('라이브 config.js elfSearchUrl = 실제 배포 주소',
            cfg_url == 'https://nsmyphrgrxmpgsedvwvm.supabase.co/functions/v1/elf-search', cfg_url)

        badge = page.inner_text('#gElfMode').strip()
        rec("초록 배지 '실시간 ELF-919 전곡 연결됨'", badge == '실시간 ELF-919 전곡 연결됨', badge)
        rec('배지 클래스 elf-badge live', page.locator('#elfModeBadge.live').count() == 1, page.locator('#elfModeBadge').get_attribute('class'))
        rec('손님 카드 수록곡 표기 ELF-919 전곡', page.inner_text('#guestSearchCard .cnt').strip() == 'ELF-919 전곡', page.inner_text('#guestSearchCard .cnt'))

        page.click('#gQ')
        page.locator('#gQ').press_sequentially('멈추지 말아요', delay=80)
        page.wait_for_selector('#gResults .res', timeout=20000)
        page.wait_for_timeout(300)

        nos = page.eval_on_selector_all('#gResults .res .res-no', 'els => els.map(e => e.innerText.trim())')
        metas = page.eval_on_selector_all('#gResults .res', 'els => els.map(e => e.innerText.replace(/\\s+/g, " ").trim())')
        rec("'멈추지 말아요' 실시간 검색 → 3곡 (75964 · 8313 · 13819)", nos == ['75964', '8313', '13819'], nos)
        rec('3곡 김목경 / 무 당 / 이현우 · 곡번호·곡명·가수 일치',
            len(metas) == 3 and all('멈추지 말아요' in m for m in metas) and '김목경' in metas[0] and '무 당' in metas[1] and '이현우' in metas[2], metas)
        head = page.inner_text('#gResults .fld-note').strip()
        rec("결과 머리말 '실시간 ELF-919 · 한국 · 3곡'", head.startswith('실시간 ELF-919 · 한국 · 3곡'), head)

        ok_hits = [h for h in fn_hits if h['status'] == 200]
        rec('Supabase elf-search 실제 호출 HTTP 200', len(ok_hits) >= 1 and len(fn_hits) == len(ok_hits), fn_hits)
        rec('배지가 fallback 이 아님 (실시간 연결 유지)', page.inner_text('#gElfMode').strip() == '실시간 ELF-919 전곡 연결됨', page.inner_text('#gElfMode').strip())

        page.wait_for_timeout(300)
        page.evaluate("() => { const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; }")
        page.wait_for_timeout(80)
        page.screenshot(path=str(SHOT), full_page=True)
        page.evaluate("() => { const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }")
        rec('스크린샷 live_elf_realtime.png 저장 (>10KB)', SHOT.exists() and SHOT.stat().st_size > 10000, SHOT.stat().st_size if SHOT.exists() else 0)
        rec('콘솔 JS 오류 0건', len(js_errors) == 0, js_errors)

        ctx.close()
        browser.close()

    out = {'url': LIVE, 'results': results, 'js_errors': js_errors, 'fn_hits': fn_hits,
           'screenshot': str(SHOT), 'all_pass': all(r['ok'] for r in results)}
    (ROOT / 'qa' / 'verify_live_elf_realtime_results.json').write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print('\nALL PASS' if out['all_pass'] else '\nSOME FAILED')
    raise SystemExit(0 if out['all_pass'] else 1)


if __name__ == '__main__':
    main()
