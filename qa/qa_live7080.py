#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브7080 음악신청 관리 플랫폼 — Playwright E2E QA (모바일 390px + TV 전광판 1280×720).

검증 항목 (brief + 현장 규칙 steering 반영)
  1) 본사 관리자 : 입점 협력사 3곳(존스뮤직라이브카페·A 7080·B 7080) · 월 예상 매출 · 활성/일시 정지 토글
  2) 정산·요금    : 3단계(미입금→확인요청→입금확정) · 요금 설정 수정 저장 · 월 예상 매출 재계산
  3) ELF-919 DB   : 1,553곡 · 최신 버전 26125-1 · 주 1회 신규 동기화 안내 · 검색 · 수동 추가
  4) 사장님/마스터 : NOW 큰 ELF 번호 · NEXT · 공평 순번(라운드로빈) ON/OFF · 마스터 화면 정산·요금·QR 숨김
  5) ✅ 완료 · 다음 곡! 원탭 → 완료 + NEXT→NOW 승격 + 5초 앵콜 토스트 · 가창 횟수 집계(오늘/주/월·TOP10·TOP5)
  6) 🔥 앵콜 즉시 추가 : NOW 테이블·닉네임 자동 입력 · 방금 곡 한 번 더 · 3곡 꽉 찬 테이블도 우회 등록 · 통계 포함
  7) 📺 무대 전광판  : ?mode=board&store=jones 1280×720 — NOW/NEXT/2~8번 리스트/순백색 QR/ENCORE 배지/실시간 동기화
  8) 테이블 정산     : 3곡 10,000원 프리셋 → 총 노래비·선불 차감·미수 자동 계산 → 전체 결제 완료
  9) 손님 QR 신청    : 무로그인 · ELF 검색 신청 · 체험(데모) 모드는 대기 제한 없이 자유 신청(‘신청 불가’ 없음) · 완료 후 재신청
 10) 일시 정지 차단  : 본사가 jones 일시 정지 → 손님 신청 버튼 비활성·안내 · 전광판 정지 안내 → 다시 활성
 11) 격리           : 사장님 이용료 화면에 다른 가게·본사 매출 없음
 12) 모바일 390px 가로 넘침 0 · 콘솔 에러 0 · 금지어 0 · 비밀키 0
"""
import datetime
import json
import os
import pathlib
import re
import sys
import time

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
QA_DIR = ROOT / 'qa'
SHOTS = ROOT / 'screenshots'
BASE = os.environ.get('LIVE7080_URL', 'http://127.0.0.1:8899/')
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'
BAD_WORD = '\ud53c\ud074'  # 금지어(검사용으로만 조립 — 소스에 직접 쓰지 않는다)

results = []
js_errors = []
overflow = []


def rec(step, ok, detail=''):
    results.append({'step': step, 'pass': bool(ok), 'detail': str(detail)[:600]})
    print(('PASS ' if ok else 'FAIL ') + step + ((' — ' + str(detail)[:260]) if detail != '' else ''), flush=True)


def txt(page, sel):
    loc = page.locator(sel)
    return loc.first.inner_text() if loc.count() else ''


def pick_role(page, role, store='jones'):
    page.click('.role-btn')
    page.wait_for_selector('.roleopt')
    page.click(f'.roleopt[data-role="{role}"][data-store="{store}"]')
    page.wait_for_timeout(450)


def tab(page, t):
    page.click(f'button.tab[data-tab="{t}"]')
    page.wait_for_timeout(350)


def demo_state(page):
    return page.evaluate("() => JSON.parse(localStorage.getItem('live7080_demo_v1') || 'null')")


def check_overflow(page, name, mobile=True):
    if not mobile:
        return
    try:
        sw = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        iw = page.evaluate("() => window.innerWidth")
        if sw > iw + 1:
            overflow.append(f'{name}: scrollWidth {sw} > {iw}')
    except Exception as e:  # noqa: BLE001
        overflow.append(f'{name}: eval error {e}')


def full_shot(page, path):
    """전체 페이지 스크린샷 — 고정 하단탭·토스트가 본문 중간에 찍히지 않게 잠시 숨긴다."""
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = 'hidden'); const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; }")
    page.wait_for_timeout(100)
    page.screenshot(path=str(path), full_page=True)
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = ''); const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }")


def main():
    SHOTS.mkdir(exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')

        page = ctx.new_page()

        def hook(pg, tag):
            def on_console(m):
                if m.type == 'error':
                    js_errors.append(f'[{tag}] console: {m.text}')
            pg.on('console', on_console)
            pg.on('pageerror', lambda e: js_errors.append(f'[{tag}] pageerror: {e}'))
        hook(page, 'app')

        # ══════════ 1. 본사 관리자 (입점 협력사) ══════════
        resp = page.goto(BASE, wait_until='load')
        page.wait_for_selector('.role-btn', timeout=15000)
        page.wait_for_timeout(700)
        rec('루트 접속 HTTP 200 · 자동 체험(데모) 모드', resp is not None and resp.status == 200 and '체험(데모) 모드' in txt(page, '#demoBar'), resp.status if resp else None)
        rec('제목 = 라이브7080 음악신청 관리 플랫폼', page.title() == '라이브7080 음악신청 관리 플랫폼', page.title())
        rec('config.js 빈 기본값(자동 데모 전환)', page.evaluate("() => window.LIVE7080_CONFIG.url === '' && window.LIVE7080_CONFIG.anonKey === ''"), page.evaluate("() => window.LIVE7080_CONFIG"))
        tabs0 = page.eval_on_selector_all('button.tab', 'els => els.map(e => e.dataset.tab)')
        rec('본사 관리자 3탭 (협력사·정산·요금·곡DB)', tabs0 == ['stores', 'billing', 'catalog'], tabs0)
        body = page.inner_text('body')
        rec('입점 협력사 3곳 등록 (존스뮤직라이브카페·A 7080·B 7080)', all(x in body for x in ['존스뮤직라이브카페', 'A 7080 (예시)', 'B 7080 (예시)']) and page.locator('[data-store-card]').count() == 3, page.locator('[data-store-card]').count())
        rec('월 예상 매출 합계 80,000원 (활성 2곳)', txt(page, '#monthlyTotal').replace(' ', '') == '80,000원', txt(page, '#monthlyTotal'))
        check_overflow(page, 'platform/stores')
        full_shot(page, SHOTS / 'owner_admin.png')
        rec('스크린샷 owner_admin.png 저장', (SHOTS / 'owner_admin.png').exists() and (SHOTS / 'owner_admin.png').stat().st_size > 10000)

        # ══════════ 2. 정산·요금 ══════════
        tab(page, 'billing')
        b = page.inner_text('#main')
        rec('요금 설정 기본값 (베이직 3만·프로 5만·셋업 10만+월 2만)',
            page.input_value('#p-basic') == '30000' and page.input_value('#p-pro') == '50000' and page.input_value('#p-setup') == '100000' and page.input_value('#p-setupm') == '20000',
            (page.input_value('#p-basic'), page.input_value('#p-pro'), page.input_value('#p-setup'), page.input_value('#p-setupm')))
        rec('3단계 입금 현황 표시 (입금 확정·확인 요청·미입금)',
            '입금 확정' in txt(page, '[data-pay-card="jones"]') and '확인 요청' in txt(page, '[data-pay-card="a7080"]') and '미입금' in txt(page, '[data-pay-card="b7080"]'),
            txt(page, '[data-pay-card="a7080"]').replace('\n', ' | '))
        page.click('[data-pay-card="b7080"] [data-act="pay-confirm"]')
        page.wait_for_timeout(350)
        rec('미입금 매장 [직접 입금 확정] → 입금 확정', '입금 확정' in txt(page, '[data-pay-card="b7080"]'), txt(page, '[data-pay-card="b7080"]').replace('\n', ' | '))
        page.click('[data-pay-card="b7080"] [data-act="pay-revert"]')
        page.wait_for_timeout(350)
        rec('입금 확정 되돌리기 → 미입금 복귀', '미입금' in txt(page, '[data-pay-card="b7080"]'), txt(page, '[data-pay-card="b7080"]').replace('\n', ' | '))
        # 요금 수정 → 월 예상 매출 재계산
        page.fill('#p-pro', '55000')
        page.click('[data-act="save-pricing"]')
        page.wait_for_timeout(400)
        rec('프로 요금 55,000원 저장 → 월 예상 매출 85,000원', txt(page, '#monthlyTotal').replace(' ', '') == '85,000원', txt(page, '#monthlyTotal'))
        page.fill('#p-pro', '50000')
        page.click('[data-act="save-pricing"]')
        page.wait_for_timeout(400)
        rec('프로 요금 50,000원 복원 → 월 예상 매출 80,000원', txt(page, '#monthlyTotal').replace(' ', '') == '80,000원', txt(page, '#monthlyTotal'))
        check_overflow(page, 'platform/billing')

        # ══════════ 3. ELF-919 곡 DB ══════════
        tab(page, 'catalog')
        ctext = page.inner_text('#main')
        rec('ELF-919 수록곡 1,553곡', '1,553곡' in ctext, ctext[:120].replace('\n', ' | '))
        rec('최신 버전 26125-1 · 다음 주간 동기화 2027-01-04', txt(page, '#catVersion') == '26125-1' and txt(page, '#catNext') == '2027-01-04', (txt(page, '#catVersion'), txt(page, '#catNext')))
        rec('주 1회 신곡 동기화 안내 문구', '주 1회' in ctext and '신곡' in ctext and '동시' in ctext)
        page.fill('#catSearch', '가로수')
        page.wait_for_timeout(300)
        rtext = page.inner_text('#catResults')
        rec('곡 DB 검색 "가로수" → 235 가로수 그늘 아래 서면(이문세)', '235' in rtext and '가로수 그늘 아래 서면' in rtext and '이문세' in rtext, rtext[:120].replace('\n', ' | '))
        page.click('[data-act="catalog-add-open"]')
        page.wait_for_selector('#ca-no')
        page.fill('#ca-no', '999001'); page.fill('#ca-title', 'QA 수동 추가곡'); page.fill('#ca-artist', '테스터')
        page.click('[data-act="save-catalog-add"]')
        page.wait_for_timeout(450)
        rec('수동 곡 추가 → 1,554곡', '1,554곡' in page.inner_text('#main'), txt(page, '#catCount'))
        page.fill('#catSearch', 'QA 수동')
        page.wait_for_timeout(300)
        rec('수동 추가곡 검색 확인', 'QA 수동 추가곡' in page.inner_text('#catResults'), page.inner_text('#catResults')[:100].replace('\n', ' | '))
        check_overflow(page, 'platform/catalog')

        # ══════════ 4. 사장님 · 공평 순번 · 격리 ══════════
        pick_role(page, 'store_owner', 'jones')
        rec('사장님 역할 전환 (존스뮤직라이브카페)', '사장님' in txt(page, '.role-btn') and '존스뮤직라이브카페' in txt(page, '.role-btn'), txt(page, '.role-btn'))
        tabs_owner = page.eval_on_selector_all('button.tab', 'els => els.map(e => e.dataset.tab)')
        rec('사장님 6탭 (진행·집계·정산·QR·이용료·설정)', tabs_owner == ['master', 'stats', 'settle', 'qr', 'billing', 'settings'], tabs_owner)
        rec('NOW 큰 ELF-919 곡번호 270 · 개똥벌레', txt(page, '#nowElfNo') == '270' and '개똥벌레' in txt(page, '#nowTitle'), (txt(page, '#nowElfNo'), txt(page, '#nowTitle')))
        rec('NEXT 1순번 ELF 131 · 아침 이슬 (준비해 주세요!)', txt(page, '#nextElfNo') == '131' and '아침 이슬' in txt(page, '#nextCard') and '준비해 주세요' in txt(page, '#nextCard'), txt(page, '#nextCard')[:120].replace('\n', ' | '))

        def queue_tables():
            return page.evaluate("() => Array.from(document.querySelectorAll('#queueList .qrow')).map(r => (r.querySelector('.q-s').innerText.match(/테이블 (\\S+)/) || [])[1])")
        q_fair = queue_tables()
        rec('공평 순번 ON → 테이블 라운드로빈 정렬 (2번 3연속 아님)', len(q_fair) == 6 and q_fair[:3] != ['2', '2', '2'] and q_fair[0] == '1' and q_fair[1] == '4' and q_fair[2] == '5', q_fair)
        page.click('[data-act="fair-toggle"]')
        page.wait_for_timeout(400)
        q_off = queue_tables()
        nxt_is_t2 = '테이블 2' in txt(page, '#nextCard')
        rec('공평 순번 OFF → 신청 순서(2번 테이블 3연속: NEXT+대기 2곡)', nxt_is_t2 and q_off[:2] == ['2', '2'], (nxt_is_t2, q_off))
        page.click('[data-act="fair-toggle"]')
        page.wait_for_timeout(400)
        q_on = queue_tables()
        rec('공평 순번 다시 ON → 라운드로빈 복귀', q_on[:3] == ['1', '4', '5'], q_on)

        # 사장님 이용료 화면 격리 확인
        tab(page, 'billing')
        our = page.inner_text('#main')
        rec('우리 가게 이용료만 표시 (50,000원 · 다른 가게/본사 매출 없음)', '50,000원' in our and 'A 7080' not in our and 'B 7080' not in our and '80,000' not in our and '85,000' not in our, our[:160].replace('\n', ' | '))
        # 사장님도 진행 콘솔 탭 사용 가능
        tab(page, 'master')
        rec('사장님 탭에서도 마스터 콘솔 그대로 사용', page.locator('[data-act="done-next"]').count() == 1 and page.locator('[data-act="encore-open"]').count() >= 1)

        # ══════════ 5. 마스터(직원) 화면 — 정산·요금·매출·QR 숨김 ══════════
        pick_role(page, 'staff', 'jones')
        rec('마스터 역할 전환 (진행 콘솔)', '마스터' in txt(page, '.role-btn'), txt(page, '.role-btn'))
        rec('마스터 화면 하단탭 0개', page.locator('button.tab').count() == 0, page.locator('button.tab').count())
        mt = page.inner_text('#main')
        rec('마스터 화면: NOW [완료·다음 곡!]+[🔥 앵콜] · NEXT [무대로 올리기] · [📺 전광판 열기]',
            page.locator('[data-act="done-next"]').count() == 1 and page.locator('[data-act="encore-open"]').count() >= 1 and page.locator('[data-act="queue-start"]').count() == 1 and page.locator('#openBoardBtn').count() == 1)
        rec('마스터 화면 정산·요금·매출·QR 없음 (격리)',
            all(x not in mt for x in ['전체 결제 완료', '우리 가게 노래비 기준', '월 이용료', '순백색 테이블 QR', '입금 확인 요청', '월 예상 매출']) and page.locator('[data-act="settle-pay"]').count() == 0 and page.locator('#qrPrintSheet').count() == 0)
        rec('전광판 링크 = ?mode=board&store=jones', page.locator('#openBoardBtn').get_attribute('href') == BASE + '?mode=board&store=jones', page.locator('#openBoardBtn').get_attribute('href'))

        # ══════════ 6. ✅ 완료 · 다음 곡! + 앵콜 토스트 ══════════
        page.click('[data-act="done-next"]')
        page.wait_for_timeout(500)
        rec('✅ 완료·다음 곡! → NOW 자동 승격 (아침 이슬 · ELF 131)', txt(page, '#nowElfNo') == '131' and '아침 이슬' in txt(page, '#nowTitle'), (txt(page, '#nowElfNo'), txt(page, '#nowTitle')))
        rec('완료 직후 5초 앵콜 토스트 [🔥 방금 분 앵콜] 표시', page.locator('#toast.show .toast-act').count() == 1 and '방금 분 앵콜' in txt(page, '#toast'), txt(page, '#toast'))
        rec('NEXT 자동 승격 = My way (ELF 1714 · 1번 테이블)', txt(page, '#nextElfNo') == '1714' and 'My way' in txt(page, '#nextCard'), txt(page, '#nextCard')[:90].replace('\n', ' | '))

        # 전광판 미리 열기 (1280×720)
        board = ctx.new_page()
        hook(board, 'board')
        board.set_viewport_size({'width': 1280, 'height': 720})
        board.goto(BASE + '?mode=board&store=jones', wait_until='load')
        board.wait_for_timeout(900)

        # ══════════ 7. 🔥 앵콜 즉시 추가 (3곡 꽉 찬 2번 테이블 우회) ══════════
        st_before = demo_state(page)
        t2_pending_before = len([r for r in st_before['requests'] if r['store_id'] == 'jones' and str(r['table_no']) == '2' and r['status'] in ('waiting', 'singing')])
        rec('앵콜 전 2번 테이블 대기 3/3 꽉 참', t2_pending_before == 3, t2_pending_before)
        page.click('#nowCard [data-act="encore-open"]')
        page.wait_for_selector('.sheet')
        sh = page.inner_text('.sheet')
        rec('🔥 앵콜 시트: 현재 가창 테이블·닉네임 자동 입력 (2 / 미소)', page.input_value('#enc-table') == '2' and page.input_value('#enc-nick') == '미소', (page.input_value('#enc-table'), page.input_value('#enc-nick')))
        rec('시트 안 [방금 곡 한 번 더] 원탭 버튼 (아침 이슬)', page.locator('[data-act="encore-again"]').count() == 1 and '아침 이슬' in txt(page, '[data-act="encore-again"]'), txt(page, '[data-act="encore-again"]'))
        page.click('[data-act="encore-again"]')
        page.wait_for_timeout(600)
        rec('방금 곡 한 번 더 → 앵콜 등록 완료 토스트', '앵콜 등록 완료' in txt(page, '#toast'), txt(page, '#toast'))
        rec('NEXT에 🔥 ENCORE 배지 (아침 이슬)', 'ENCORE' in txt(page, '#nextCard') and '아침 이슬' in txt(page, '#nextCard'), txt(page, '#nextCard')[:130].replace('\n', ' | '))
        st_after = demo_state(page)
        enc_rows = [r for r in st_after['requests'] if r['store_id'] == 'jones' and r.get('is_encore') and r['status'] == 'waiting']
        t2_pending_after = len([r for r in st_after['requests'] if r['store_id'] == 'jones' and str(r['table_no']) == '2' and r['status'] in ('waiting', 'singing')])
        rec('3곡 꽉 찬 테이블인데 앵콜로 4곡 등록(제한 우회) · is_encore=true', len(enc_rows) == 1 and t2_pending_after == 4, (len(enc_rows), t2_pending_after))
        # 앵콜도 ELF 검색으로 등록 가능한지 확인 (NOW 옵션)
        page.click('#nowCard [data-act="encore-open"]')
        page.wait_for_selector('#encQ')
        page.fill('#encQ', '어쩌다 마주친')
        # 실시간 ELF-919(elf-search) 연결 시 관련도 순서가 샘플 1,553곡 검색과 달라질 수 있어,
        # ‘어쩌다 마주친 그대’가 결과에 있으면 그 곡을, 없으면 첫 결과를 고른다.
        page.wait_for_selector('#encResults [data-act="enc-pick"]', timeout=15000)
        page.wait_for_timeout(450)
        pick_idx = page.evaluate("() => { const rs = Array.from(document.querySelectorAll('#encResults [data-act=\"enc-pick\"]')); const i = rs.findIndex(b => b.innerText.includes('어쩌다 마주친 그대')); return i >= 0 ? i : 0; }")
        picked_title = page.evaluate("(i) => { const rs = Array.from(document.querySelectorAll('#encResults [data-act=\"enc-pick\"]')); const b = rs[i]; if (!b) return ''; const t = b.querySelector('.res-title'); return (t ? t.innerText : b.innerText).trim(); }", pick_idx)
        page.locator('#encResults [data-act="enc-pick"]').nth(pick_idx).click()
        page.wait_for_timeout(300)
        rec('앵콜 시트 ELF-919 검색 → 곡 선택 카드', bool(picked_title) and picked_title in txt(page, '.sheet'), (picked_title, txt(page, '.sheet')[-160:].replace('\n', ' | ')))
        page.click('[data-act="encore-submit"][data-where="next"]')
        page.wait_for_timeout(500)
        enc_rows2 = [r for r in demo_state(page)['requests'] if r['store_id'] == 'jones' and r.get('is_encore') and r['status'] == 'waiting']
        rec('ELF 검색 앵콜 → 다음 1순위(NEXT) 등록', len(enc_rows2) == 2, len(enc_rows2))
        # 방금 NEXT로 넣은 검색 앵콜을 건너뛰기로 정리 → 방금 곡 한 번 더 앵콜이 NEXT로
        skip_id = [r for r in enc_rows2 if r['title'] == picked_title][0]['id']
        page.click(f'#nextCard [data-act="queue-skip"][data-id="{skip_id}"]')
        page.wait_for_timeout(500)
        rec('검색 앵콜 건너뛰기 후 NEXT = 방금 곡 한 번 더 앵콜 (ENCORE)', 'ENCORE' in txt(page, '#nextCard') and '아침 이슬' in txt(page, '#nextCard'), txt(page, '#nextCard')[:120].replace('\n', ' | '))

        # ══════════ 8. 전광판: NOW/NEXT/대기 2~8/QR/ENCORE/실시간 ══════════
        bt = board.inner_text('.board') if board.locator('.board').count() else board.inner_text('body')
        rec('전광판 NOW: ELF 131 · 아침 이슬 · 2번 테이블 · 미소', '131' in txt(board, '.b-now-no') and '아침 이슬' in txt(board, '.b-now') and '2번 테이블' in txt(board, '.b-now') and '미소' in txt(board, '.b-now'), txt(board, '.b-now')[:140].replace('\n', ' | '))
        rec('전광판 NEXT: 1순위 + "준비해 주세요!" + 🔥 ENCORE', '준비해 주세요' in txt(board, '.b-next') and 'ENCORE' in txt(board, '.b-next') and '아침 이슬' in txt(board, '.b-next'), txt(board, '.b-next')[:140].replace('\n', ' | '))
        rows_n = board.locator('.b-row').count()
        rec('전광판 대기 리스트 2번~8번 (최대 7행)', 1 <= rows_n <= 7 and '2번~8번' in txt(board, '.b-list-h'), rows_n)
        rec('전광판 오른쪽 순백색 QR 카드 (배경 흰색 · SVG QR)', board.evaluate("() => { const q = document.querySelector('.b-qr'); if (!q) return null; const cs = getComputedStyle(q); return [cs.backgroundColor, !!q.querySelector('svg'), q.querySelector('svg') ? q.querySelector('svg').getBoundingClientRect().width : 0]; }") and board.evaluate("() => getComputedStyle(document.querySelector('.b-qr')).backgroundColor") in ('rgb(255, 255, 255)', 'rgba(255, 255, 255, 1)') and board.locator('.b-qr svg').count() == 1,
            board.evaluate("() => { const q=document.querySelector('.b-qr'); const s=q&&q.querySelector('svg'); return [q?getComputedStyle(q).backgroundColor:null, s?s.getBoundingClientRect().width:0, s?s.getBoundingClientRect().height:0]; }"))
        rec('전광판 QR 문구 "핸드폰으로 찍어서 노래 신청하세요!"', '핸드폰으로 찍어서' in bt and '노래 신청하세요' in bt)
        # 완료·다음 곡 → 앵콜이 NOW로 승격 + 전광판 실시간 반영
        page.click('[data-act="done-next"]')
        page.wait_for_timeout(600)
        board.wait_for_timeout(1400)
        rec('완료·다음 곡! → 앵콜이 NOW 승격 (NOW에 🔥 ENCORE)', 'ENCORE' in txt(board, '.b-now') and '131' in txt(board, '.b-now-no'), txt(board, '.b-now')[:160].replace('\n', ' | '))
        rec('전광판 실시간 동기화 (마스터 완료 → 전광판 NOW 즉시 반영)', '아침 이슬' in txt(board, '.b-now') and 'ENCORE' in txt(board, '.b-now'))
        board.screenshot(path=str(SHOTS / 'stage_display_board.png'))
        sz = board.evaluate("() => [window.innerWidth, window.innerHeight]")
        rec('스크린샷 stage_display_board.png (1280×720) 저장', (SHOTS / 'stage_display_board.png').exists() and (SHOTS / 'stage_display_board.png').stat().st_size > 20000 and sz == [1280, 720], sz)
        # 앵콜 완료 → 가창 집계 포함 확인 준비
        page.click('[data-act="done-next"]')
        page.wait_for_timeout(600)
        board.wait_for_timeout(1400)
        rec('전광판 다음 곡 동기화 (My way · ELF 1714 NOW)', '1714' in txt(board, '.b-now-no') and 'My way' in txt(board, '.b-now'), txt(board, '.b-now-no') + ' ' + txt(board, '.b-now')[:80])
        rec('전광판에서 ENCORE 배지 사라짐(완료 후)', 'ENCORE' not in txt(board, '.b-now'))

        # ══════════ 9. 가창 횟수 집계 (오늘/주/월 · TOP10 · TOP5) ══════════
        pick_role(page, 'store_owner', 'jones')
        tab(page, 'master')
        check_overflow(page, 'owner/master')
        full_shot(page, SHOTS / '_master_full.png')
        tab(page, 'stats')
        st = page.inner_text('#main')
        rec('가창 집계 오늘 총 14곡 · 🔥 앵콜 1곡 포함', txt(page, '#statsTotal').replace(' ', '') == '14곡' and txt(page, '#statsEncore') == '1곡', (txt(page, '#statsTotal'), txt(page, '#statsEncore')))
        rec('집계 리포트: 테이블별·닉네임별·인기 애창곡 TOP 10·단골 TOP 5', all(x in st for x in ['테이블별 가창 횟수', '닉네임별 가창 횟수', '인기 애창곡 TOP 10', '단골 TOP 5']))
        page.click('[data-act="stats-period"][data-period="week"]')
        page.wait_for_timeout(350)
        wk = txt(page, '#statsTotal')
        page.click('[data-act="stats-period"][data-period="month"]')
        page.wait_for_timeout(350)
        mo = txt(page, '#statsTotal')
        rec('기간 전환: 이번 주 > 오늘 · 이번 달 > 0 (주/월 집계 동작)', wk != '0곡' and wk != '14곡' and mo != '0곡', (wk, mo))
        page.click('[data-act="stats-period"][data-period="today"]')
        page.wait_for_timeout(300)
        check_overflow(page, 'owner/stats')
        full_shot(page, SHOTS / '_stats_full.png')

        # ══════════ 10. 테이블 정산 · 노래비 기준 (3곡 10,000원) ══════════
        tab(page, 'settings')
        rec('매장 설정: 최대 대기 1~5곡 조절 · 기본 3곡 표시', page.locator('[data-act="set-max"]').count() == 5 and '현재 3곡' in txt(page, '#maxPendingLabel'), txt(page, '#maxPendingLabel'))
        page.click('[data-act="fee-preset"][data-n="3"]')
        page.wait_for_timeout(500)
        rec('노래비 프리셋 [3곡 10,000원] 저장 → 입력값 3 / 10000 / 4000', page.input_value('#set-bundle-n') == '3' and page.input_value('#set-bundle-price') == '10000' and page.input_value('#set-single-price') == '4000', (page.input_value('#set-bundle-n'), page.input_value('#set-bundle-price'), page.input_value('#set-single-price')))
        check_overflow(page, 'owner/settings')
        tab(page, 'settle')
        sc = page.inner_text('#main')
        rec('정산 화면 노래비 예시: 3곡 10,000원 + 낱곡 4,000원 → 5곡 18,000원', '5곡 완료 시 18,000원' in sc and '3곡 10,000원' in sc, sc[:180].replace('\n', ' | '))
        card3 = txt(page, '[data-table-card="3"]')
        rec('3번 테이블 3곡(결제완료 1·선불 1·후불 1): 총 10,000원 / 선불 8,000원 / 미수 2,000원',
            txt(page, '[data-table-card="3"] [data-f="total"]') == '10,000원' and txt(page, '[data-table-card="3"] [data-f="prepaid"]') == '8,000원' and txt(page, '[data-table-card="3"] [data-f="remain"]') == '2,000원',
            (txt(page, '[data-table-card="3"] [data-f="total"]'), txt(page, '[data-table-card="3"] [data-f="prepaid"]'), txt(page, '[data-table-card="3"] [data-f="remain"]')))
        stt = demo_state(page)
        sg275 = [r for r in stt['requests'] if r['store_id'] == 'jones' and r['status'] == 'done' and str(r['table_no']) == '3' and '상록수' in r['title']][0]
        page.click(f'[data-act="settle-pay"][data-id="{sg275["id"]}"][data-pay="prepaid"]')
        page.wait_for_timeout(400)
        rec('후불 곡을 [선불(현금)] 원탭 → 선불 10,000원 · 미수 0원 자동 재계산',
            txt(page, '[data-table-card="3"] [data-f="prepaid"]') == '10,000원' and txt(page, '[data-table-card="3"] [data-f="remain"]') == '0원',
            (txt(page, '[data-table-card="3"] [data-f="prepaid"]'), txt(page, '[data-table-card="3"] [data-f="remain"]')))
        # 전체 결제 완료 버튼 존재 확인 (다른 테이블에서 원탭 마감)
        rec('[전체 결제 완료] 원탭 버튼 테이블별 표시', page.locator('[data-act="settle-table-paid"]').count() >= 3, page.locator('[data-act="settle-table-paid"]').count())
        check_overflow(page, 'owner/settle')

        # ══════════ 11. 순백색 테이블 QR ══════════
        tab(page, 'qr')
        qr_info = page.evaluate("() => { const b = document.querySelector('.qrbox'); const s = b && b.querySelector('svg'); const cs = b ? getComputedStyle(b) : null; return [cs ? cs.backgroundColor : null, !!s, s ? Math.round(s.getBoundingClientRect().width) : 0, document.querySelectorAll('#qrPrintSheet .qrmini').length]; }")
        rec('순백색 테이블 QR (흰 배경 · SVG · 15개 테이블 인쇄 시트)', qr_info[0] in ('rgb(255, 255, 255)', 'rgba(255, 255, 255, 1)') and qr_info[1] and qr_info[2] > 100 and qr_info[3] == 15, qr_info)
        page.click('[data-act="qr-table"][data-table="3"]')
        page.wait_for_timeout(350)
        rec('테이블 3번 선택 → QR 주소 ?store=jones&table=3', 'table=3' in txt(page, '.qrurl') and page.locator('.qrbox[data-qr-table="3"]').count() == 1, txt(page, '.qrurl'))
        check_overflow(page, 'owner/qr')

        # ══════════ 12. 가창 집계 스크린샷 (합성 재료) ══════════
        # ══════════ 13. 손님 QR 신청 · 체험(데모) 모드 자유 신청(‘신청 불가’ 없음) → 완료 후 재신청 ══════════
        guest = ctx.new_page()
        hook(guest, 'guest')
        guest.goto(BASE + '?store=jones&table=3', wait_until='load')
        guest.wait_for_selector('#gQ', timeout=10000)
        guest.wait_for_timeout(700)
        gt = guest.inner_text('body')
        rec('손님 화면 무로그인 진입 · 매장명·3번 테이블 표시', '존스뮤직라이브카페' in gt and '3번 테이블' in gt and '로그인' not in gt, gt[:120].replace('\n', ' | '))
        rec('손님 화면: ELF-919 전곡(실시간 연결) · 우리 테이블 대기 0곡 · 체험(데모) 모드 안내', ('ELF-919 전곡' in gt or '1,554곡' in gt) and txt(guest, '#guestPendingBadge') == '0곡' and guest.locator('#demoFreeNotice').count() == 1 and '대기 제한 없이' in guest.inner_text('#demoFreeNotice'), (txt(guest, '#guestSearchCard').split('\n')[0][:40], txt(guest, '#guestPendingBadge'), guest.inner_text('#demoFreeNotice')[:70] if guest.locator('#demoFreeNotice').count() else ''))
        rec('체험(데모) 모드 = 대기 제한 해제(guestLimitOn false) · 실서비스 기준 최대 3곡 유지', guest.evaluate("() => window.Live7080.guestLimitOn() === false && window.Live7080.maxPending(window.Live7080.state.stores.find(s => s.id === 'jones')) === 3"), guest.evaluate("() => [window.Live7080.guestLimitOn(), window.Live7080.maxPending(window.Live7080.state.stores.find(s => s.id === 'jones'))]"))
        rec('손님 화면: 오늘 우리 테이블·내가 부른 곡·대기 중 표시', all(x in gt for x in ['3번 테이블 오늘', '내가 오늘 부른 곡', '내가 대기 중']))

        def guest_request(term, nick='QA손님'):
            guest.fill('#gQ', term)
            guest.wait_for_timeout(300)
            guest.click('#gResults .res')
            guest.wait_for_selector('#gSubmitBtn')
            guest.fill('#g-nick', nick)
            guest.click('#gSubmitBtn')
            guest.wait_for_timeout(600)

        guest_request('가로수')
        rec('손님 신청 1곡째 성공 → 우리 테이블 대기 1곡', txt(guest, '#guestPendingBadge') == '1곡', txt(guest, '#guestPendingBadge'))
        guest_request('어쩌다')
        rec('손님 신청 2곡째 성공 → 2곡', txt(guest, '#guestPendingBadge') == '2곡', txt(guest, '#guestPendingBadge'))
        guest_request('사랑했어요')
        rec('손님 신청 3곡째 성공 → 3곡', txt(guest, '#guestPendingBadge') == '3곡', txt(guest, '#guestPendingBadge'))
        rec('3곡을 채워도 체험 모드에서는 차단 안내 없이 자유 신청 안내', guest.locator('#limitFullNotice').count() == 0 and guest.locator('#demoFreeNotice').count() == 1 and '3곡' in guest.inner_text('#demoFreeNotice'), guest.inner_text('#demoFreeNotice')[:80].replace('\n', ' | ') if guest.locator('#demoFreeNotice').count() else '')
        guest.fill('#gQ', '개똥벌레')
        guest.wait_for_selector('#gResults .res', timeout=15000)
        guest.wait_for_timeout(250)
        res_count = guest.locator('#gResults .res').count()
        res_disabled = guest.evaluate("() => Array.from(document.querySelectorAll('#gResults .res')).some(b => b.disabled)")
        res_text = guest.inner_text('#gResults')
        rec('3곡 이후에도 검색 결과는 ‘신청 불가’ 없이 모두 신청 가능 (버튼 활성 · 직접 입력 활성)', res_count > 0 and not res_disabled and '신청 불가' not in res_text and guest.locator('#gDirectBtn').is_enabled(), (res_count, res_disabled, '신청 불가' in res_text, guest.locator('#gDirectBtn').is_enabled()))
        guest_request('개똥벌레')
        rec('4번째 곡도 신청 성공 → 우리 테이블 대기 4곡 (데모 자유 신청)', txt(guest, '#guestPendingBadge') == '4곡', txt(guest, '#guestPendingBadge'))
        st_g = demo_state(guest)
        g_pending = len([r for r in st_g['requests'] if r['store_id'] == 'jones' and str(r['table_no']) == '3' and r['status'] in ('waiting', 'singing')])
        rec('전산 확인: 3번 테이블 대기 4곡 저장됨 (제한으로 막히지 않음)', g_pending == 4, g_pending)
        guest.fill('#gQ', '가로수')
        guest.wait_for_timeout(450)
        check_overflow(guest, 'guest')
        full_shot(guest, SHOTS / 'guest_qr_apply.png')
        rec('스크린샷 guest_qr_apply.png 저장', (SHOTS / 'guest_qr_apply.png').exists() and (SHOTS / 'guest_qr_apply.png').stat().st_size > 10000)

        # 1곡 완료 처리 → 대기 4곡 → 3곡 → 재신청 가능
        tab(page, 'master')
        st_x = demo_state(page)
        t3_first = sorted([r for r in st_x['requests'] if r['store_id'] == 'jones' and str(r['table_no']) == '3' and r['status'] == 'waiting'], key=lambda r: r['sort_no'])[0]
        tid = t3_first['id']
        ok_next = False
        for _ in range(18):
            if page.locator(f'#nextCard [data-act="queue-start"][data-id="{tid}"]').count():
                ok_next = True
                break
            up = page.locator(f'[data-act="queue-up"][data-id="{tid}"]')
            if up.count() == 0:
                break
            up.click()
            page.wait_for_timeout(180)
        rec('대기 순서 ▲ 조정으로 3번 테이블 곡을 NEXT까지 이동', ok_next)
        page.click(f'#nextCard [data-act="queue-start"][data-id="{tid}"]')
        page.wait_for_timeout(500)
        rec('무대로 올리기 → NOW = 손님 3번 테이블 곡', txt(page, '#nowTitle') == t3_first['title'] and '3' in txt(page, '#nowCard'), (txt(page, '#nowTitle'), txt(page, '#nowElfNo')))
        page.click('[data-act="done-next"]')
        page.wait_for_timeout(700)
        guest.wait_for_timeout(1600)
        rec('가창 완료 → 손님 화면 대기 3곡 (4→3) · 차단 없음', txt(guest, '#guestPendingBadge') == '3곡' and guest.locator('#limitFullNotice').count() == 0, txt(guest, '#guestPendingBadge'))
        # 내가 오늘 부른 곡 1곡 반영
        rec('손님 화면 "내가 오늘 부른 곡" 1곡 자동 반영', '내가 오늘 부른 곡' in guest.inner_text('body') and guest.evaluate("() => { const st = Array.from(document.querySelectorAll('#guestLive .stat')).find(x => x.innerText.includes('내가 오늘 부른 곡')); return st ? st.innerText.replace(/\\s+/g, ' ') : ''; }") .endswith('1곡'), guest.evaluate("() => { const st = Array.from(document.querySelectorAll('#guestLive .stat')).find(x => x.innerText.includes('내가 오늘 부른 곡')); return st ? st.innerText.replace(/\\s+/g, ' ') : ''; }"))
        guest.fill('#gQ', '개똥벌레')
        guest.wait_for_selector('#gResults .res', timeout=15000)
        guest.wait_for_timeout(250)
        rec('완료 후 검색 결과 신청 버튼 활성화 (신청 불가 없음)', guest.evaluate("() => Array.from(document.querySelectorAll('#gResults .res')).length > 0 && Array.from(document.querySelectorAll('#gResults .res')).every(b => !b.disabled)") and '신청 불가' not in guest.inner_text('#gResults'))
        guest.click('#gResults .res')
        guest.wait_for_selector('#gSubmitBtn')
        guest.fill('#g-nick', 'QA손님')
        guest.click('#gSubmitBtn')
        guest.wait_for_timeout(650)
        rec('완료 후 재신청 성공 → 다시 4곡', txt(guest, '#guestPendingBadge') == '4곡', txt(guest, '#guestPendingBadge'))

        # ══════════ 14. 본사 일시 정지 → 손님 신청 차단 · 전광판 정지 → 재활성 ══════════
        pick_role(page, 'platform_owner', '')
        page.click('[data-act="store-toggle"][data-id="jones"]')
        page.wait_for_timeout(500)
        rec('본사 [⏸ 일시 정지] → 존스뮤직라이브카페 일시 정지', '일시 정지' in txt(page, '[data-store-card="jones"]') and '다시 활성' in txt(page, '[data-store-card="jones"]'), txt(page, '[data-store-card="jones"]')[:100].replace('\n', ' | '))
        guest.reload(wait_until='load')
        guest.wait_for_selector('#gQ', timeout=10000)
        guest.wait_for_timeout(600)
        rec('일시 정지 매장 손님 화면: 친절 안내 + 신청 버튼 비활성', guest.locator('#pausedNotice').count() == 1 and '지금은 노래 신청을 받을 수 없어요' in guest.inner_text('#pausedNotice') and guest.locator('#gDirectBtn').is_disabled(), guest.inner_text('#pausedNotice')[:120].replace('\n', ' | ') if guest.locator('#pausedNotice').count() else '')
        guest.fill('#gQ', '가로수')
        guest.wait_for_selector('#gResults .res', timeout=15000)
        guest.wait_for_timeout(250)
        rec('일시 정지 중 검색 결과 신청 버튼 모두 비활성', guest.locator('#gResults .res').count() > 0 and guest.evaluate("() => Array.from(document.querySelectorAll('#gResults .res')).every(b => b.disabled)"))
        board.wait_for_timeout(1600)
        rec('전광판: 일시 정지 매장 안내 오버레이', board.locator('.b-paused').count() == 1 and '일시 정지된 매장' in board.inner_text('.b-paused'), board.inner_text('.b-paused')[:80].replace('\n', ' | ') if board.locator('.b-paused').count() else '')
        # 다시 활성
        page.click('[data-act="store-toggle"][data-id="jones"]')
        page.wait_for_timeout(500)
        rec('본사 [▶ 다시 활성] → 영업 중 복귀 · 월 예상 매출 복구', '영업 중' in txt(page, '[data-store-card="jones"]') and txt(page, '#monthlyTotal').replace(' ', '') == '80,000원', (txt(page, '[data-store-card="jones"]')[:60].replace('\n', ' | '), txt(page, '#monthlyTotal')))
        guest.reload(wait_until='load')
        guest.wait_for_timeout(700)
        rec('재활성 후 손님 화면 정상 복귀 (정지 안내 사라짐 · 대기 4곡 유지)', guest.locator('#pausedNotice').count() == 0 and '일시 정지' not in guest.inner_text('body') and txt(guest, '#guestPendingBadge') == '4곡', (txt(guest, '#guestPendingBadge'), guest.locator('#pausedNotice').count()))
        board.wait_for_timeout(1600)
        rec('전광판 정지 오버레이 해제', board.locator('.b-paused').count() == 0)

        # ══════════ 15. 모바일 390px 가로 넘침 전수 점검 ══════════
        pick_role(page, 'store_owner', 'jones')
        for t_ in ['master', 'stats', 'settle', 'qr', 'billing', 'settings']:
            tab(page, t_)
            check_overflow(page, f'owner/{t_}')
        pick_role(page, 'platform_owner', '')
        for t_ in ['stores', 'billing', 'catalog']:
            tab(page, t_)
            check_overflow(page, f'platform/{t_}')
        pick_role(page, 'staff', 'jones')
        check_overflow(page, 'staff/master')
        # 전광판 모바일(세로)도 확인
        board.set_viewport_size({'width': 390, 'height': 844})
        board.wait_for_timeout(900)
        try:
            bsw = board.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
            rec('전광판 모바일 390px 깨짐 없음 (가로 넘침 0)', bsw <= 391, bsw)
            board.screenshot(path=str(SHOTS / 'stage_display_board_mobile.png'))
        except Exception as e:  # noqa: BLE001
            rec('전광판 모바일 390px 깨짐 없음 (가로 넘침 0)', False, str(e))
        board.set_viewport_size({'width': 1280, 'height': 720})

        # ══════════ 16. 정적 보안 점검 ══════════
        files = ['index.html', 'app.js', 'config.js', 'styles.css', 'manifest.json', 'supabase/schema.sql', 'data/elf919-songs.js']
        texts = {}
        for f in files:
            texts[f] = (ROOT / f).read_text(encoding='utf-8', errors='ignore')
        all_src = '\n'.join(texts.values())
        rec('금지어 0건 (전체 공개 소스)', BAD_WORD not in all_src, all_src.count(BAD_WORD))
        secret_pat = re.compile(r'sb_secret_[A-Za-z0-9_-]{12,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}')
        rec('비밀 키(service_role JWT·sb_secret_ 실키) 0건', len(secret_pat.findall(all_src)) == 0, secret_pat.findall(all_src)[:2])
        phone_pat = re.compile(r'01[016789][-. ]?\d{3,4}[-. ]?\d{4}')
        rec('실제 전화번호·계좌번호 0건 (더미 전화 없음)', len(phone_pat.findall(all_src)) == 0, phone_pat.findall(all_src)[:3])
        rec('데모 데이터: 1호점 존스뮤직라이브카페 + A/B 7080 (예시만)', '존스뮤직라이브카페' in texts['app.js'] and 'A 7080 (예시)' in texts['app.js'] and 'B 7080 (예시)' in texts['app.js'])
        # schema 정적 점검
        sql = texts['supabase/schema.sql']
        tables = ['stores', 'live7080_profiles', 'songs_catalog', 'song_requests', 'store_payments', 'live7080_pricing_config']
        rec('스키마 6개 핵심 테이블 + RLS 활성화', all(('create table if not exists public.' + t) in sql for t in tables) and sql.count('enable row level security') == 6, sql.count('enable row level security'))
        rec('스키마: store_id 격리 RLS · authenticated GRANT · max_pending_per_table · is_encore · 주간 동기화 필드',
            'live7080_manages_store' in sql and 'grant select, insert on public.song_requests to anon' in sql and 'max_pending_per_table' in sql and 'is_encore' in sql and 'sync_batch' in sql and 'bundle_songs' in sql and 'pay_status' in sql)
        rec('스키마: 대기 3곡 제한 트리거 + 앵콜 우회', 'trg_song_requests_pending_limit' in sql and 'if new.is_encore then' in sql)

        # ══════════ 17. 콘솔 에러 · 넘침 ══════════
        rec('콘솔·페이지 JS 오류 0', len(js_errors) == 0, js_errors[:5])
        rec('모바일 390px 가로 넘침 0 (전 화면)', len(overflow) == 0, overflow[:5])

        # 스크린샷: 매장 신청곡 큐 + 가창 집계 (2단 합성)
        try:
            from PIL import Image
            im1 = Image.open(SHOTS / '_master_full.png')
            im2 = Image.open(SHOTS / '_stats_full.png')
            h = max(im1.height, im2.height)
            canvas = Image.new('RGB', (im1.width + im2.width + 24, h), '#F6F7F9')
            canvas.paste(im1, (0, 0)); canvas.paste(im2, (im1.width + 24, 0))
            canvas.save(SHOTS / 'store_queue_stats.png')
            rec('스크린샷 store_queue_stats.png 저장 (신청곡 큐 + 가창 집계)', (SHOTS / 'store_queue_stats.png').exists() and (SHOTS / 'store_queue_stats.png').stat().st_size > 20000)
            for tmp in ['_master_full.png', '_stats_full.png']:
                try:
                    os.remove(SHOTS / tmp)
                except OSError:
                    pass
        except Exception as e:  # noqa: BLE001
            rec('스크린샷 store_queue_stats.png 저장 (신청곡 큐 + 가창 집계)', False, str(e))

        browser.close()

    fails = [r for r in results if not r['pass']]
    out = {
        'url': BASE, 'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails),
        'js_errors': js_errors, 'overflow': overflow, 'results': results,
        'screenshots': ['screenshots/owner_admin.png', 'screenshots/store_queue_stats.png', 'screenshots/guest_qr_apply.png', 'screenshots/stage_display_board.png'],
    }
    (QA_DIR / 'qa_live7080_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"\n=== LIVE7080 QA TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
    for f in fails:
        print('FAILED:', f['step'], '—', f['detail'])
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
