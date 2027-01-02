#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""라이브7080 — 멤버십·보관함 통합 + 전광판 화면 항상 켜짐(Wake Lock) Playwright QA (390px · 1280×720).

검증 항목
  1) 사장님 멤버십 현황판 진입(기존 6탭 유지 + 메뉴 진입) · 요약 지표 4개 · 검색 · 등급 필터
  2) 고객 상세 시트(명함·메모·날짜별 방문 이력 & 테이블 번호·+방문 기록·+MP3/영상 업로드·실제 파일 재생/다운로드·명함 사진)
  3) + 새 고객·명함 등록(중복·동의 검증) · CSV 내보내기(UTF-8 BOM)
  4) 일괄 MP3 → Live7080 가창 로그 자동 매칭(파일명 파싱 · 곡명/순번 매칭 · 미매칭 수동 배정 · 보관함 배정)
  5) 테이블 6개(TABLE 1~6) 개별 QR 카드 + 인쇄 시트 — URL ?store=jones-live-cafe&table=1~6 (라이브 기준 URL 형식)
  6) 손님 QR 접속: 상단 배지 "📍 존스뮤직라이브카페 · N번 테이블" · 존스라이브 멤버십 등록(이름+전화번호, PIN 없음)
     · 내 노래 보관함(MP3·영상 재생/다운로드, 타 고객 비공개 격리) ↔ 노래 신청(ELF-919) 전환
  7) 공기계 TV 전광판 "🔆 화면 항상 켜짐": navigator.wakeLock.request('screen') · 상태 배지(켜짐 유지 중/기본)
     · visibilitychange 자동 재요청 · 권한 거부/미지원 시 "설정 → 화면 꺼짐 시간을 늘려 주세요" 안내
  8) 브랜드·보안: 금지어 0 · 실제 전화번호 0(가상 010-0000-xxxx만) · sql 초안 포함(라이브 DB 미적용 = config.js 빈 값)
  9) 390px 가로 넘침 0 · 콘솔 오류 0 · 대표 스크린샷 3장
"""
import base64
import datetime
import functools
import http.server
import json
import os
import pathlib
import re
import socketserver
import sys
import tempfile
import threading
import wave

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
QA_DIR = ROOT / 'qa'
SHOTS = ROOT / 'screenshots'
PORT = 8911
LD_LIB = '/workspace/.cache/sysroot/usr/lib/x86_64-linux-gnu'
BAD_WORD = '\ud53c\ud074'  # 금지어(검사용으로만 조립)
BAD_NAME = '\uc815\uc7ac\uc624'  # 담당자 실명(검사용으로만 조립)
BAD_BIZ = '\ub2e4\ub098\uc874\uc2a4'  # 사업자 상호(검사용으로만 조립)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class Srv(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


threading.Thread(target=lambda: Srv(('127.0.0.1', PORT), functools.partial(Quiet, directory=str(ROOT))).serve_forever(), daemon=True).start()
BASE = f'http://127.0.0.1:{PORT}/'
MB_KEY = 'live7080_membership_v1_jones-live-cafe'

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
    page.wait_for_timeout(500)


def check_overflow(page, name):
    try:
        sw = page.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        iw = page.evaluate("() => window.innerWidth")
        if sw > iw + 1:
            overflow.append(f'{name}: scrollWidth {sw} > {iw}')
    except Exception as e:  # noqa: BLE001
        overflow.append(f'{name}: eval error {e}')


def full_shot(page, path):
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = 'hidden'); const t = document.getElementById('toast'); if (t) t.style.visibility = 'hidden'; }")
    page.wait_for_timeout(120)
    page.screenshot(path=str(path), full_page=True)
    page.evaluate("() => { document.querySelectorAll('.nav').forEach(e => e.style.visibility = ''); const t = document.getElementById('toast'); if (t) t.style.visibility = ''; }")


WAKE_STUB = """
(() => {
  window.__wl = { requests: 0, releases: 0, mode: 'ok', lastType: '' };
  try {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: {
      request: function (type) {
        window.__wl.requests++; window.__wl.lastType = type;
        if (window.__wl.mode === 'fail') return Promise.reject(new Error('denied'));
        var lock = {
          released: false, listeners: {},
          addEventListener: function (ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
          release: function () { this.released = true; window.__wl.releases++; return Promise.resolve(); },
          _fire: function (ev) { (this.listeners[ev] || []).forEach(function (f) { try { f(); } catch (e) {} }); }
        };
        window.__wl.lock = lock;
        return Promise.resolve(lock);
      }
    } });
  } catch (e) { window.__wl.err = String(e); }
})();
"""

WAKE_NONE = """
(() => { try { Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined }); } catch (e) {} })();
"""


def make_files(tmp):
    wav_path = os.path.join(tmp, 'qa_tone.wav')
    with wave.open(wav_path, 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b''.join(int(6000 * (1 if (i // 40) % 2 else -1)).to_bytes(2, 'little', signed=True) for i in range(16000)))
    png_path = os.path.join(tmp, 'qa_card.png')
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKUlEQVR4nO3NMQEAAAjDMMC/52HALSCQdtIAAAAAAAAAAAAAAAAAAAAAAAB4A2kAAQHf1kYAAAAASUVORK5CYII=')
    with open(png_path, 'wb') as f:
        f.write(png)
    return wav_path, png_path


def main():
    SHOTS.mkdir(exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='qa_l7080_')
    WAV, PNG = make_files(tmp)

    with sync_playwright() as p:
        browser = p.chromium.launch(env={**os.environ, 'LD_LIBRARY_PATH': LD_LIB})
        ctx = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, locale='ko-KR')
        page = ctx.new_page()

        def hook(pg, tag):
            pg.on('console', lambda m: js_errors.append(f'[{tag}] console: {m.text}') if m.type == 'error' else None)
            pg.on('pageerror', lambda e: js_errors.append(f'[{tag}] pageerror: {e}'))
        hook(page, 'app')

        # ══════════════ 1. 사장님 — 멤버십 현황판 진입 ══════════════
        page.goto(BASE, wait_until='load')
        page.wait_for_selector('.role-btn', timeout=15000)
        page.wait_for_timeout(600)
        pick_role(page, 'store_owner', 'jones')
        tabs_owner = page.eval_on_selector_all('button.tab', 'els => els.map(e => e.dataset.tab)')
        rec('기존 사장님 6탭 그대로 (멤버십은 메뉴로 진입 — 기존 QA 유지)', tabs_owner == ['master', 'stats', 'settle', 'qr', 'billing', 'settings'], tabs_owner)
        rec('진행 콘솔에 🎊 멤버십·단골 CRM 현황판 진입 버튼', page.locator('#mbEntryBtn').count() == 1 and '멤버십' in txt(page, '#mbEntryBtn'), txt(page, '#mbEntryBtn')[:60])
        check_overflow(page, 'owner/master+mbEntry')
        page.click('#mbEntryBtn')
        page.wait_for_timeout(500)
        rec('멤버십 현황판 열림 (data-mb-view=admin)', page.locator('[data-mb-view="admin"]').count() == 1 and page.evaluate("() => window.Live7080.state.mb && window.Live7080.state.mb.view") == 'admin', page.evaluate("() => window.Live7080.state.mb"))
        rec('제목 = 🎊 멤버십 · 단골 CRM · 부제에 존스뮤직라이브카페', '멤버십 · 단골 CRM' in page.inner_text('#main') and '존스뮤직라이브카페' in page.inner_text('#main'))
        rec('요약 지표 4개: 멤버 7명 · 이번 달 방문>0 · 보관 10개 · VIP·단골 5명',
            txt(page, '#mbStatMembers') == '7명' and txt(page, '#mbStatVisits').endswith('회') and txt(page, '#mbStatVisits') != '0회' and txt(page, '#mbStatMedia') == '10개' and txt(page, '#mbStatFam') == '5명',
            (txt(page, '#mbStatMembers'), txt(page, '#mbStatVisits'), txt(page, '#mbStatMedia'), txt(page, '#mbStatFam')))
        rec('검색창 + 등급 필터 4개(전체·신규·단골·VIP) · 전체 선택', page.locator('#mbSearch').count() == 1 and page.locator('[data-act="mb-filter"]').count() == 4 and page.get_attribute('[data-act="mb-filter"][data-grade="all"]', 'aria-pressed') == 'true')
        rec('고객 카드 7명 · 각 카드 이름·등급·전화번호·방문·최근방문·MP3/영상', page.locator('#mbMemberList .mb-mcard').count() == 7 and '김민수(예시)' in txt(page, '#mbMemberList') and 'VIP' in txt(page, '#mbMemberList') and '방문 7회' in txt(page, '#mbMemberList') and 'MP3 2 · 영상 1' in txt(page, '#mbMemberList'), txt(page, '#mbMemberList')[:120].replace('\n', ' | '))
        rec('하단 일괄 MP3 자동 매칭 카드(#batchMatchCard) + 파일 선택 + 예시 체험 버튼', page.locator('#batchMatchCard').count() == 1 and page.locator('#mbBatchFiles').count() == 1 and page.locator('#mbBatchDemoBtn').count() == 1 and page.get_attribute('#mbBatchFiles', 'multiple') is not None)
        check_overflow(page, 'mb/admin')
        full_shot(page, SHOTS / 'integrated_membership.png')
        rec('스크린샷 integrated_membership.png 저장', (SHOTS / 'integrated_membership.png').exists() and (SHOTS / 'integrated_membership.png').stat().st_size > 20000)

        # ══════════════ 2. 검색 · 등급 필터 ══════════════
        page.fill('#mbSearch', '이등병')
        page.wait_for_timeout(250)
        rec('검색 "이등병"(애창곡) → 1명 김민수(예시)', page.locator('#mbMemberList .mb-mcard').count() == 1 and '김민수(예시)' in txt(page, '#mbMemberList') and txt(page, '#mbListCount') == '1명', txt(page, '#mbListCount'))
        page.fill('#mbSearch', '010-0000-0104')
        page.wait_for_timeout(250)
        rec('전화번호 검색 "010-0000-0104" → 최영희(예시)', page.locator('#mbMemberList .mb-mcard').count() == 1 and '최영희(예시)' in txt(page, '#mbMemberList'))
        page.fill('#mbSearch', '합창단')
        page.wait_for_timeout(2800)  # 2.4초 자동 갱신(폴링) 중에도 입력 포커스·결과 유지
        rec('검색 중 자동 갱신(2.4초)에도 입력 포커스 유지 · 소속 검색 "합창단" → 정다은(예시)',
            page.evaluate("() => document.activeElement && document.activeElement.id") == 'mbSearch' and page.locator('#mbMemberList .mb-mcard').count() == 1 and '정다은(예시)' in txt(page, '#mbMemberList'),
            page.evaluate("() => document.activeElement && document.activeElement.id"))
        page.fill('#mbSearch', '없는고객xyz')
        page.wait_for_timeout(250)
        rec('검색 결과 없음 → 빈 상태 안내 · 0명', page.locator('#mbMemberList .mb-empty').count() == 1 and txt(page, '#mbListCount') == '0명', txt(page, '#mbListCount'))
        page.fill('#mbSearch', '')
        page.wait_for_timeout(250)
        rec('검색어 지우면 7명 복귀', page.locator('#mbMemberList .mb-mcard').count() == 7)
        page.click('[data-act="mb-filter"][data-grade="VIP"]')
        page.wait_for_timeout(300)
        rec('VIP 필터 → 2명(김민수·최영희)', page.locator('#mbMemberList .mb-mcard').count() == 2 and '김민수(예시)' in txt(page, '#mbMemberList') and '최영희(예시)' in txt(page, '#mbMemberList'))
        page.click('[data-act="mb-filter"][data-grade="단골"]')
        page.wait_for_timeout(300)
        rec('단골 필터 → 3명', page.locator('#mbMemberList .mb-mcard').count() == 3)
        page.click('[data-act="mb-filter"][data-grade="신규"]')
        page.wait_for_timeout(300)
        rec('신규 필터 → 2명', page.locator('#mbMemberList .mb-mcard').count() == 2)
        page.click('[data-act="mb-filter"][data-grade="all"]')
        page.wait_for_timeout(300)
        rec('전체 필터 → 7명', page.locator('#mbMemberList .mb-mcard').count() == 7)

        # ══════════════ 3. 고객 상세 시트 ══════════════
        page.click('#mbMemberList .mb-mcard[data-id="m_jm01"]')
        page.wait_for_timeout(500)
        sh = page.inner_text('.sheet')
        rec('김민수 카드 탭 → 고객 상세 시트 열림 (👤 김민수(예시) · VIP)', page.locator('.sheet [data-mb-sheet="member"][data-member-id="m_jm01"]').count() == 1 and '김민수(예시)' in txt(page, '#sheetTitle') and 'VIP' in txt(page, '#sheetTitle'), txt(page, '#sheetTitle'))
        rec('가상 명함 SVG · 전화번호 · 매장(jones-live-cafe) · 방문 7회 · 보관함 3개',
            page.locator('.sheet .mb-bizcard svg.bizcard-svg').count() == 1 and '010-0000-0101' in sh and 'jones-live-cafe' in sh and txt(page, '#mbVisitCount') == '7회' and txt(page, '#mbMemberMediaCount') == '3개')
        rec('방문 기록 날짜별 테이블 번호 표시 (3번 테이블 · 2번 테이블)', page.locator('#visitRows li').count() == 7 and '3번 테이블' in txt(page, '#visitRows') and '2번 테이블' in txt(page, '#visitRows'))
        rec('시트 열림 = 히스토리 깊이 증가 · [← 이전] 표시', page.evaluate("() => (history.state && history.state.depth) || 0") >= 2 and page.locator('[data-act="nav-back"]').first.is_visible())
        # + 방문 기록 추가
        page.click('#mbVisitToggle')
        page.wait_for_timeout(400)
        rec('+ 방문 기록 추가 → 인라인 폼(날짜·노래·메모·테이블)', page.locator('#visitForm').count() == 1 and page.locator('#vf-date').count() == 1 and page.locator('#vf-table').count() == 1)
        page.fill('#vf-song', 'QA 테스트곡'); page.fill('#vf-memo', '검증 메모'); page.select_option('#vf-table', '5')
        page.click('#visitForm button[type="submit"]')
        page.wait_for_timeout(500)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        rec('방문 기록 저장 → 8회 · 5번 테이블 · QA 테스트곡이 목록/DB 반영',
            txt(page, '#mbVisitCount') == '8회' and page.locator('#visitRows li').count() == 8 and 'QA 테스트곡' in txt(page, '#visitRows') and '5번 테이블' in txt(page, '#visitRows') and len(mj['visits']) == 8 and mj['visits'][-1]['table'] == '5',
            (txt(page, '#mbVisitCount'), mj['visits'][-1]))
        # + MP3/영상 업로드 (데모 음원)
        page.click('#mbMediaToggle')
        page.wait_for_timeout(400)
        page.fill('#mf-title', 'QA 데모곡'); page.select_option('#mf-kind', 'mp3')
        page.click('#mediaForm button[type="submit"]')
        page.wait_for_timeout(500)
        rec('파일 없이 업로드 → 데모 음원 추가(보관함 4개)', txt(page, '#mbMemberMediaCount') == '4개' and page.locator('#memberMedia .mb-media').count() == 4 and '데모 음원' in txt(page, '#memberMedia'))
        # 실제 파일 첨부 업로드
        page.click('#mbMediaToggle')
        page.wait_for_timeout(400)
        page.set_input_files('#mf-file', WAV)
        page.wait_for_timeout(300)
        rec('실제 파일 첨부 → 파일명 표시', 'qa_tone.wav' in txt(page, '#mfName'), txt(page, '#mfName'))
        page.fill('#mf-title', 'QA 실제 파일곡'); page.select_option('#mf-kind', 'mp3')
        page.click('#mediaForm button[type="submit"]')
        page.wait_for_timeout(500)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        file_item = [x for x in mj['media'] if x['title'] == 'QA 실제 파일곡']
        rec('실제 파일 업로드 → 메타 저장(파일명 qa_tone.wav·크기) + 보관함 5개',
            txt(page, '#mbMemberMediaCount') == '5개' and len(file_item) == 1 and file_item[0]['fileName'] == 'qa_tone.wav' and file_item[0]['size'] > 0 and file_item[0]['isDemo'] is False,
            (len(file_item), file_item[0]['fileName'] if file_item else '', file_item[0]['size'] if file_item else 0))
        # 실제 파일 재생 → ObjectURL 오디오 엘리먼트 · 정지
        fid = file_item[0]['id'] if file_item else ''
        page.click(f'[data-act="mb-media-play"][data-id="{fid}"]')
        page.wait_for_timeout(500)
        rec('첨부한 실제 파일 ▶ 재생 → 재생 상태 + <audio> 플레이어 표시',
            page.evaluate("() => window.Live7080.membership().playing") == fid and page.locator(f'#mplayer-{fid} audio').count() == 1 and page.get_attribute(f'[data-act="mb-media-play"][data-id="{fid}"]', 'aria-pressed') == 'true')
        page.click(f'[data-act="mb-media-play"][data-id="{fid}"]')
        page.wait_for_timeout(400)
        rec('재생 중 다시 누르면 정지', page.evaluate("() => window.Live7080.membership().playing") is None and page.locator(f'#mplayer-{fid}').inner_text().strip() == '')
        # 데모 음원 재생
        demo_id = 'x_m_jm01_1'
        page.click(f'[data-act="mb-media-play"][data-id="{demo_id}"]')
        page.wait_for_timeout(400)
        rec('데모 음원 ▶ 재생 → playing 설정 · 파형 표시 · ⏹ 정지 버튼',
            page.evaluate("() => window.Live7080.membership().playing") == demo_id and page.locator(f'#mplayer-{demo_id} .mb-wave').count() == 1 and '정지' in txt(page, f'[data-act="mb-media-play"][data-id="{demo_id}"]'))
        page.click(f'[data-act="mb-media-play"][data-id="{demo_id}"]')
        page.wait_for_timeout(300)
        rec('데모 음원 다시 누르면 정지', page.evaluate("() => window.Live7080.membership().playing") is None)
        check_overflow(page, 'mb/member-sheet')
        # 명함 사진 첨부 → JPEG dataURL · 되돌리기
        page.set_input_files('#md-card', PNG)
        page.wait_for_timeout(900)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        rec('새 명함 사진 첨부 → JPEG dataURL 저장 + 시트에 이미지 표시',
            bool(mj.get('cardDataUrl')) and mj['cardDataUrl'].startswith('data:image/jpeg') and page.locator('.sheet .mb-bizcard img').count() == 1)
        page.click('[data-act="mb-card-reset"]')
        page.wait_for_timeout(400)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        rec('기본 가상 명함으로 되돌리기', not mj.get('cardDataUrl') and page.locator('.sheet .mb-bizcard svg.bizcard-svg').count() == 1)
        # 정보 저장
        page.fill('#md-org', 'QA소속'); page.fill('#md-fav', 'QA애창곡'); page.fill('#md-memo', 'QA메모')
        page.click('#mbInfoSaveBtn')
        page.wait_for_timeout(400)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        rec('소속/애창곡/메모 저장 → DB 반영 · 시트 값 유지', mj['org'] == 'QA소속' and mj['fav'] == 'QA애창곡' and mj['memo'] == 'QA메모' and page.input_value('#md-org') == 'QA소속')
        # 뒤로가기: 시트만 닫힘 → 앞으로가기: 시트 다시 열림
        page.go_back()
        page.wait_for_timeout(450)
        rec('브라우저 뒤로가기 → 시트만 닫힘 (멤버십 현황판 유지)', page.locator('.sheet').count() == 0 and page.locator('[data-mb-view="admin"]').count() == 1)
        page.go_forward()
        page.wait_for_timeout(500)
        rec('브라우저 앞으로가기 → 닫았던 고객 상세 시트 다시 열림', page.locator('.sheet [data-mb-sheet="member"]').count() == 1 and '김민수(예시)' in txt(page, '#sheetTitle'))
        page.keyboard.press('Escape')
        page.wait_for_timeout(400)
        rec('Escape → 고객 시트 닫기 (현황판 유지 · 6개 보관함 표시 전)', page.locator('.sheet').count() == 0 and page.locator('[data-mb-view="admin"]').count() == 1 and txt(page, '#mbMemberList .mb-mcard[data-id="m_jm01"]').find('MP3 4 · 영상 1') >= 0,
            txt(page, '#mbMemberList .mb-mcard[data-id="m_jm01"]').replace('\n', ' | ')[:120])

        # ══════════════ 4. + 새 고객·명함 등록 ══════════════
        page.click('#mbAddBtn')
        page.wait_for_timeout(450)
        rec('+ 새 고객·명함 등록 → 시트 열림', page.locator('.sheet [data-mb-sheet="addMember"]').count() == 1)
        page.fill('#am-name', '중복테스트'); page.fill('#am-phone', '010-0000-0101'); page.check('#am-consent')
        page.click('#amSubmitBtn')
        page.wait_for_timeout(400)
        rec('중복 전화번호 → 에러 메시지 · 등록 안 됨', '이미 등록된 전화번호' in txt(page, '#am-err') and len(page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)['members']) == 7, txt(page, '#am-err'))
        page.fill('#am-name', 'QA신규(예시)'); page.fill('#am-phone', '010-0000-0199'); page.fill('#am-org', 'QA소속')
        page.fill('#am-fav', 'QA애창곡'); page.fill('#am-memo', '명함으로 등록')
        page.uncheck('#am-consent')
        page.click('#amSubmitBtn')
        page.wait_for_timeout(350)
        rec('동의 미체크 → 에러 메시지', '동의' in txt(page, '#am-err'), txt(page, '#am-err'))
        page.set_input_files('#am-card', PNG)
        page.wait_for_timeout(900)
        rec('명함 사진 첨부 미리보기(폼 값 유지)', page.locator('#amCardPrev img').count() == 1 and page.input_value('#am-name') == 'QA신규(예시)', page.input_value('#am-name'))
        page.check('#am-consent')
        page.click('#amSubmitBtn')
        page.wait_for_timeout(600)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        newm = [m for m in db['members'] if m['name'] == 'QA신규(예시)']
        rec('등록 완료 → 시트 닫힘 · 멤버 8명 · store_id/방문/명함 사진 저장',
            page.locator('.sheet').count() == 0 and len(db['members']) == 8 and len(newm) == 1 and newm[0]['store_id'] == 'jones-live-cafe' and len(newm[0]['visits']) == 1 and newm[0]['visits'][0]['memo'] == '명함 등록' and bool(newm[0].get('cardDataUrl')),
            (len(db['members']), newm[0]['visits'] if newm else None))
        rec('등록 후 목록 8명 · QA신규 카드 표시 · 요약 지표 8명 · 토스트', txt(page, '#mbListCount') == '8명' and 'QA신규(예시)' in txt(page, '#mbMemberList') and txt(page, '#mbStatMembers') == '8명' and '등록' in txt(page, '#toast'), (txt(page, '#mbListCount'), txt(page, '#toast')[:40]))

        # ══════════════ 5. CSV 내보내기 ══════════════
        try:
            with page.expect_download(timeout=8000) as dl_info:
                page.click('#mbCsvBtn')
            dl = dl_info.value
            csv_path = os.path.join(tmp, 'membership.csv')
            dl.save_as(csv_path)
            raw = open(csv_path, 'rb').read()
            text = raw.decode('utf-8-sig')
            lines = [x for x in text.replace('\r\n', '\n').split('\n') if x.strip()]
            rec('CSV 내보내기 → UTF-8 BOM(EF BB BF) + 파일명에 매장명·.csv', raw[:3] == b'\xef\xbb\xbf' and dl.suggested_filename.endswith('.csv') and '존스뮤직라이브카페' in dl.suggested_filename, (dl.suggested_filename, raw[:3]))
            rec('CSV 헤더(이름·전화번호·등급…매장ID·매장명) + 8명 행 · QA신규·jones-live-cafe 포함',
                lines[0].startswith('이름,전화번호,소속/직함,등급,방문 횟수,최근 방문일,애창곡,MP3 수,영상 수,개인정보 동의,메모,등록일,매장ID,매장명') and len(lines) == 9 and 'QA신규(예시)' in text and 'jones-live-cafe' in text,
                (lines[0][:60], len(lines)))
        except Exception as e:  # noqa: BLE001
            rec('CSV 내보내기 → UTF-8 BOM + .csv', False, str(e))

        # ══════════════ 6. 일괄 MP3 → 가창 로그 자동 매칭 ══════════════
        today_comp = datetime.date.today().strftime('%Y%m%d')
        page.click('#mbBatchDemoBtn')
        page.wait_for_timeout(600)
        bsum = txt(page, '#mbBatchSummary').replace('\n', ' ').replace(' ', '')
        rec('일괄 매칭 시트 열림 · 요약 "파일 4개 · 자동 매칭 3개 · 미매칭 1개"', page.locator('.sheet [data-mb-sheet="batch"]').count() == 1 and '파일4개' in bsum and '자동매칭3개' in bsum and '미매칭1개' in bsum, txt(page, '#mbBatchSummary'))
        rec('파일명 파싱: 날짜·순번·곡명 (YYYYMMDD_001_곡명.mp3)', f'{today_comp}_001_' in txt(page, '#mbBatchList') and f'{today_comp}_099_아직부르지않은곡.mp3' in txt(page, '#mbBatchList'))
        n_high = page.locator('.mb-brow[data-conf="high"]').count()
        n_none = page.locator('.mb-brow[data-conf="none"]').count()
        rec('곡명 일치 자동 매칭 3건(신뢰도 높음) · 미매칭 1건', n_high == 3 and n_none == 1, (n_high, n_none))
        r0 = page.inner_text('.mb-brow[data-brow="0"]')
        r1 = page.inner_text('.mb-brow[data-brow="1"]')
        r2 = page.inner_text('.mb-brow[data-brow="2"]')
        rec('매칭 결과: 1번 3번 테이블·첫잔·가로수 그늘 아래 서면 / 2번 3번 테이블·첫잔·그때 그 사람',
            '3번 테이블' in r0 and '첫잔' in r0 and '가로수 그늘 아래 서면' in r0 and '높음' in r0 and '3번 테이블' in r1 and '그때 그 사람' in r1, (r0.replace('\n', ' | ')[:140], r1.replace('\n', ' | ')[:100]))
        rec('매칭 결과: 3번 1번 테이블·7080팬·어쩌다 마주친 그대 / 4번 미매칭 안내',
            '1번 테이블' in r2 and '7080팬' in r2 and '어쩌다 마주친 그대' in r2 and page.locator('.mb-brow[data-brow="3"] .mb-bm.no').count() == 1 and '미매칭' in txt(page, '.mb-brow[data-brow="3"] .mb-bm'))
        sel0 = page.evaluate("() => { const s = document.querySelector('[data-batch-member=\"0\"]'); return s ? s.options[s.selectedIndex].textContent : ''; }")
        sel2 = page.evaluate("() => { const s = document.querySelector('[data-batch-member=\"2\"]'); return s ? s.options[s.selectedIndex].textContent : ''; }")
        sel3 = page.evaluate("() => { const s = document.querySelector('[data-batch-member=\"3\"]'); return s ? s.value : 'x'; }")
        rec('닉네임↔회원 자동 귀속 (첫잔→김민수, 7080팬→이서연) · 미매칭은 회원 미선택', '김민수(예시)' in sel0 and '이서연(예시)' in sel2 and sel3 == '', (sel0, sel2, sel3))
        check_overflow(page, 'mb/batch-sheet')
        # 미매칭 행: 회원 선택(오지은) + 곡명은 파일명에서 자동 채움 → 일괄 배정
        page.select_option('[data-batch-member="3"]', 'm_oje')
        page.click('#mbBatchAssignBtn')
        page.wait_for_timeout(800)
        rec('✅ 보관함에 일괄 배정 → 시트 닫힘 · 토스트 "4곡"', page.locator('.sheet').count() == 0 and '4곡을 보관함에 일괄 배정' in txt(page, '#toast'), txt(page, '#toast'))
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        allm = [x for m in db['members'] for x in m['media']]
        matched = [x for x in allm if x.get('source') == 'live7080_match']
        rec('cafe_media 상당 4건 배정(source=live7080_match · logKey 기록 · 파일명 보존)',
            len(matched) == 4 and sum(1 for x in matched if x.get('logKey')) == 3 and all(x['fileName'].endswith('.mp3') for x in matched),
            (len(matched), sum(1 for x in matched if x.get('logKey'))))
        mj = [m for m in db['members'] if m['id'] == 'm_jm01'][0]
        oje = [m for m in db['members'] if m['id'] == 'm_oje'][0]
        m_isy = [m for m in db['members'] if m['id'] == 'm_isy'][0]
        rec('김민수 보관함에 가로수·그때 그 사람 / 이서연에 어쩌다 마주친 그대 / 오지은에 아직부르지않은곡',
            any(x['title'] == '가로수 그늘 아래 서면' and x.get('source') == 'live7080_match' for x in mj['media']) and any(x['title'] == '그때 그 사람' for x in mj['media'])
            and any(x['title'] == '어쩌다 마주친 그대' for x in m_isy['media']) and any(x['title'] == '아직부르지않은곡' for x in oje['media']),
            ([x['title'] for x in mj['media']][-3:], [x['title'] for x in oje['media']]))
        rec('배정 후 요약 지표 보관 MP3·영상 16개 · 김민수 카드 MP3 6 · 영상 1', txt(page, '#mbStatMedia') == '16개' and 'MP3 6 · 영상 1' in txt(page, '#mbMemberList .mb-mcard[data-id="m_jm01"]'), (txt(page, '#mbStatMedia'), txt(page, '#mbMemberList .mb-mcard[data-id="m_jm01"]').replace('\n', ' | ')[-40:]))

        # ══════════════ 7. 테이블 6개 멤버십 QR 카드 + 인쇄 시트 ══════════════
        page.click('[data-act="mb-view"][data-view="qr"]')
        page.wait_for_timeout(600)
        cards = page.locator('#mbQrPrintSheet .mb-qrcard')
        urls = page.eval_on_selector_all('#mbQrPrintSheet .mb-qrcard', 'els => els.map(e => e.getAttribute("data-url"))')
        titles = page.eval_on_selector_all('#mbQrPrintSheet .mb-qrcard .mq-table', 'els => els.map(e => e.innerText.trim())')
        qr_svgs = page.locator('#mbQrPrintSheet .mb-qrcard .mq-qr svg').count()
        uniq = page.evaluate("() => new Set(Array.from(document.querySelectorAll('#mbQrPrintSheet .mq-qr')).map(e => e.innerHTML)).size")
        rec('테이블 1~6번 QR 카드 6장 · TABLE 1~6 · 존스뮤직라이브카페', cards.count() == 6 and titles == ['TABLE 1', 'TABLE 2', 'TABLE 3', 'TABLE 4', 'TABLE 5', 'TABLE 6'] and '존스뮤직라이브카페' in txt(page, '#mbQrPrintSheet'))
        rec('카드마다 다른 실제 QR SVG 6개', qr_svgs == 6 and uniq == 6, (qr_svgs, uniq))
        expect_urls = [f'{BASE}?store=jones-live-cafe&table={i}' for i in range(1, 7)]
        rec('QR URL = ?store=jones-live-cafe&table=1~6 (6개 모두 일치)', urls == expect_urls, urls[:2] + ['…'])
        rec('QR 카드 본문에 URL 표기 · store=jones-live-cafe&table=1 포함', 'store=jones-live-cafe&table=1' in txt(page, '#mbQrPrintSheet').replace('\n', ' ') and 'store=jones-live-cafe&table=6' in txt(page, '#mbQrPrintSheet').replace('\n', ' '))
        rec('QR 화면 인쇄 모드 body.mb-qr-print', page.evaluate("() => document.body.className") == 'mb-qr-print', page.evaluate("() => document.body.className"))
        page.evaluate("() => { window.__printed = 0; window.print = function () { window.__printed++; }; }")
        page.click('#mbQrPrintBtn')
        page.wait_for_timeout(250)
        rec('🖨 QR 카드 6장 인쇄하기 → window.print() 호출', page.evaluate("() => window.__printed") == 1, page.evaluate("() => window.__printed"))
        css_txt = (ROOT / 'styles.css').read_text(encoding='utf-8')
        rec('인쇄 규칙: body.mb-qr-print #mbQrPrintSheet(2열 그리드) + @media print', '@media print' in css_txt and 'body.mb-qr-print #mbQrPrintSheet' in css_txt and 'grid-template-columns:repeat(2,minmax(0,1fr)) !important' in css_txt)
        check_overflow(page, 'mb/qr6')
        full_shot(page, SHOTS / 'integrated_qr6.png')
        rec('스크린샷 integrated_qr6.png 저장', (SHOTS / 'integrated_qr6.png').exists() and (SHOTS / 'integrated_qr6.png').stat().st_size > 20000)

        # ══════════════ 8. 내보내기 화면 ══════════════
        page.click('[data-act="mb-view"][data-view="export"]')
        page.wait_for_timeout(450)
        ex = page.inner_text('#main')
        rec('내보내기 화면: Supabase 초안 안내(migration_jones_membership.sql · 라이브 DB 미적용) + CSV 버튼',
            'migration_jones_membership.sql' in ex and '라이브 DB에는 아직 적용하지 않음' in ex and 'cafe_member_login' in ex and page.locator('#mbCsvBtn2').count() == 1 and page.locator('#mbResetBtn').count() == 1)
        rec('QR 화면을 벗어나면 인쇄 모드 해제(body class 비움)', page.evaluate("() => document.body.className") == '', page.evaluate("() => document.body.className"))

        # ══════════════ 9. 손님 QR 접속 (테이블 3번) ══════════════
        guest = ctx.new_page()
        hook(guest, 'guest')
        guest.goto(BASE + '?store=jones-live-cafe&table=3', wait_until='load')
        guest.wait_for_selector('#gQ', timeout=10000)
        guest.wait_for_timeout(700)
        rec('QR 접속 주소 ?store=jones-live-cafe&table=3 유지', 'store=jones-live-cafe' in guest.url and 'table=3' in guest.url, guest.url.replace(BASE, ''))
        rec('상단 배지 = "📍 존스뮤직라이브카페 · 3번 테이블"', txt(guest, '#guestTableBadge').strip() == '📍 존스뮤직라이브카페 · 3번 테이블', txt(guest, '#guestTableBadge'))
        gt = guest.inner_text('body')
        rec('손님 화면 첫 진입: 무로그인 노래 신청(ELF-919) · 기존 대기/무제한 안내 유지 · "로그인" 문구 없음',
            guest.locator('#gQ').count() == 1 and guest.locator('#guestPendingBadge').count() == 1 and guest.locator('#demoFreeNotice').count() == 1 and '로그인' not in gt, gt[:80].replace('\n', ' | '))
        rec('한 화면 전환 탭 [🎤 노래 신청]/[🎧 내 노래 보관함] 2개 (기본 노래 신청 선택)', guest.locator('#guestPaneSeg button').count() == 2 and guest.get_attribute('#guestSingTab', 'aria-pressed') == 'true' and guest.get_attribute('#guestVaultTab', 'aria-pressed') == 'false')
        guest.fill('#gQ', '가로수')
        guest.wait_for_selector('#gResults .res', timeout=15000)
        guest.wait_for_timeout(300)
        rec('노래 신청(ELF-919) 검색 그대로 동작 (가로수 결과 표시)', guest.locator('#gResults .res').count() > 0 and '가로수' in guest.inner_text('#gResults'))
        check_overflow(guest, 'guest/sing')

        # ══════════════ 10. 손님 — 🎧 내 노래 보관함 (존스라이브 멤버십 등록) ══════════════
        guest.click('#guestVaultTab')
        guest.wait_for_timeout(600)
        rec('🎧 내 노래 보관함 탭 → 제목 "존스라이브 멤버십 등록"', txt(guest, '#gvTitle') == '존스라이브 멤버십 등록' and guest.get_attribute('#guestVaultTab', 'aria-pressed') == 'true', txt(guest, '#gvTitle'))
        rec('이름 + 전화번호 입력 2개만 (별도 PIN 없음) · 3번 테이블 안내',
            guest.locator('#gvForm input').count() == 2 and guest.locator('#gv-name').count() == 1 and guest.locator('#gv-phone').count() == 1 and guest.locator('#gvForm input[type="password"]').count() == 0 and '3번 테이블' in guest.inner_text('#guestMain'))
        # 격리: 전화번호는 맞지만 이름이 다른 경우
        guest.fill('#gv-name', '다른사람'); guest.fill('#gv-phone', '010-0000-0101')
        guest.click('#gvLoginBtn')
        guest.wait_for_timeout(450)
        rec('격리: 전화번호가 같아도 이름이 다르면 거부 ("이름과 전화번호가 일치하지 않아요") · 보관함 안 열림',
            '일치하지 않아요' in txt(guest, '#gv-err') and guest.locator('#vaultTitle').count() == 0 and guest.evaluate("() => window.Live7080.membership().vault") is None, txt(guest, '#gv-err'))
        guest.fill('#gv-name', '아무개'); guest.fill('#gv-phone', '010-0000-0199')
        guest.click('#gvLoginBtn')
        guest.wait_for_timeout(450)
        rec('격리: 다른 전화번호(이름 불일치)도 같은 안내 · 타 고객 파일 노출 없음', '일치하지 않아요' in txt(guest, '#gv-err') and guest.locator('#vaultList').count() == 0)
        # 김민수 로그인 (예시 체험 버튼)
        guest.click('#gvDemoBtn')
        guest.wait_for_timeout(700)
        rec('이름+전화번호 일치 → 김민수(예시) 님의 보관함 열림 (VIP · 전화번호 표시)',
            '김민수(예시) 님의 보관함' in txt(guest, '#vaultTitle') and 'VIP' in txt(guest, '.mb-vh-sub') and '010-0000-0101' in txt(guest, '.mb-vh-sub'), txt(guest, '#vaultTitle'))
        rec('보관함 7개 표시(기존 3 + 사장님 업로드 2 + 일괄 매칭 2) · 일괄 매칭 곡 포함',
            txt(guest, '#vaultCount').startswith('7개') and guest.locator('#vaultList .mb-media').count() == 7 and '가로수 그늘 아래 서면' in txt(guest, '#vaultList') and 'Live7080 가창 로그 자동 매칭' in txt(guest, '#vaultList'),
            (txt(guest, '#vaultCount'), guest.locator('#vaultList .mb-media').count()))
        rec('비공개 격리: 다른 고객(최영희)의 곡 "잊혀진 계절"은 김민수 보관함에 없음', '잊혀진 계절' not in txt(guest, '#vaultList') and '아름다운 강산' not in txt(guest, '#vaultList'))
        guess = guest.evaluate("() => window.Live7080.membership().vault")
        rec('보관함 세션 = 김민수 회원 id', guess == 'm_jm01', guess)
        # 재생 / 다운로드
        first_play = guest.locator('#vaultList [data-act="mb-media-play"]').first
        first_play.click()
        guest.wait_for_timeout(450)
        rec('보관함 MP3 ▶ 재생 → 재생 상태 · 파형 · ⏹ 정지 버튼', guest.evaluate("() => window.Live7080.membership().playing") is not None and guest.locator('#vaultList .mb-wave').count() == 1 and '정지' in guest.inner_text('#vaultList'))
        first_play.click()
        guest.wait_for_timeout(350)
        rec('정지 → 재생 상태 해제', guest.evaluate("() => window.Live7080.membership().playing") is None)
        guest.locator('#vaultList [data-act="mb-media-dl"]').first.click()
        guest.wait_for_timeout(350)
        rec('⬇ 다운로드(데모 음원) → 안내 토스트', '예시(데모) 음원' in txt(guest, '#toast'), txt(guest, '#toast')[:50])
        check_overflow(guest, 'guest/vault-lib')
        # ↔ 노래 신청 전환
        guest.click('#vaultToSingBtn')
        guest.wait_for_timeout(550)
        rec('🎤 노래 신청하러 가기 → 노래 신청 화면으로 전환 (#gQ · 매장·테이블 유지)', guest.locator('#gQ').count() == 1 and guest.get_attribute('#guestSingTab', 'aria-pressed') == 'true' and txt(guest, '#guestTableBadge').strip() == '📍 존스뮤직라이브카페 · 3번 테이블' and guest.evaluate("() => window.Live7080.membership().pane") == 'sing')
        guest.click('#guestVaultTab')
        guest.wait_for_timeout(550)
        rec('다시 🎧 보관함 → 재로그인 없이 김민수 보관함 유지', '김민수(예시) 님의 보관함' in txt(guest, '#vaultTitle') and guest.locator('#vaultList .mb-media').count() == 7)
        # 로그아웃 → 처음 보는 이름·전화번호 → 자동 등록
        guest.click('#vaultLogoutBtn')
        guest.wait_for_timeout(500)
        rec('로그아웃 → "존스라이브 멤버십 등록" 폼으로 복귀', txt(guest, '#gvTitle') == '존스라이브 멤버십 등록')
        before = len(guest.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)['members'])
        guest.fill('#gv-name', 'QA손님(예시)'); guest.fill('#gv-phone', '010-0000-0188')
        guest.click('#gvLoginBtn')
        guest.wait_for_timeout(700)
        after_db = guest.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        qa_g = [m for m in after_db['members'] if m['name'] == 'QA손님(예시)']
        rec('처음 보는 이름+전화번호 → 멤버십 자동 등록 + 빈 보관함 + 환영 안내',
            'QA손님(예시) 님의 보관함' in txt(guest, '#vaultTitle') and guest.locator('#vaultEmpty').count() == 1 and '자동 등록' in txt(guest, '#vaultWelcome') and len(after_db['members']) == before + 1 and len(qa_g) == 1,
            (txt(guest, '#vaultTitle'), txt(guest, '#vaultWelcome')[:50]))
        rec('자동 등록 회원: store_id=jones-live-cafe · 오늘 방문 기록에 3번 테이블 · 접속 로그 auto_register',
            qa_g[0]['store_id'] == 'jones-live-cafe' and qa_g[0]['phone'] == '010-0000-0188' and qa_g[0]['visits'][0]['table'] == '3' and any(l['type'] == 'auto_register' and l['memberId'] == qa_g[0]['id'] and l['table'] == '3' for l in after_db['log']),
            (qa_g[0]['phone'], qa_g[0]['visits'][:1]))
        rec('새 손님 보관함은 비어 있음 (김민수 파일 비노출)', guest.locator('#vaultList .mb-media').count() == 0 and '가로수' not in txt(guest, '#guestMain'))
        # 뒤로가기: 이전에 열었던 김민수 보관함 → 노래 신청
        guest.go_back()
        guest.wait_for_timeout(550)
        rec('브라우저 뒤로가기 → 직전에 열었던 김민수 보관함', '김민수(예시) 님의 보관함' in txt(guest, '#vaultTitle'), txt(guest, '#vaultTitle'))
        guest.go_back()
        guest.wait_for_timeout(550)
        rec('한 번 더 뒤로가기 → 노래 신청 첫 화면 (앱 밖으로 나가지 않음)', guest.locator('#gQ').count() == 1 and guest.get_attribute('#guestSingTab', 'aria-pressed') == 'true')

        # ══════════════ 11. TV 전광판 — 🔆 화면 항상 켜짐 (Screen Wake Lock) ══════════════
        board = ctx.new_page()
        hook(board, 'board')
        board.add_init_script(WAKE_STUB)
        board.set_viewport_size({'width': 1280, 'height': 720})
        board.goto(BASE + '?mode=board&store=jones', wait_until='load')
        board.wait_for_timeout(900)
        rec('전광판 상단 🔆 화면 항상 켜짐 버튼 · 초기 배지 "기본" · aria-pressed=false',
            txt(board, '#wakeLockBtn').strip() == '🔆 화면 항상 켜짐' and txt(board, '#wakeLockBadge').strip() == '기본' and board.get_attribute('#wakeLockBtn', 'aria-pressed') == 'false',
            (txt(board, '#wakeLockBtn'), txt(board, '#wakeLockBadge')))
        board.click('#wakeLockBtn')
        board.wait_for_timeout(500)
        wl = board.evaluate("() => window.__wl")
        rec('버튼 클릭 → navigator.wakeLock.request("screen") 호출 · 배지 "켜짐 유지 중" · aria-pressed=true',
            wl['requests'] == 1 and wl['lastType'] == 'screen' and txt(board, '#wakeLockBadge').strip() == '켜짐 유지 중' and board.get_attribute('#wakeLockBtn', 'aria-pressed') == 'true' and board.evaluate("() => window.Live7080.wake().state") == 'on',
            (wl['requests'], wl['lastType'], txt(board, '#wakeLockBadge')))
        rec('토스트 안내 표시', '화면 항상 켜짐' in txt(board, '#toast'), txt(board, '#toast')[:50])
        # 시스템이 lock 을 해제 → visibilitychange(visible) 복귀 시 자동 재요청
        board.evaluate("() => { window.__wl.lock._fire('release'); document.dispatchEvent(new Event('visibilitychange')); }")
        board.wait_for_timeout(500)
        wl2 = board.evaluate("() => window.__wl")
        rec('visibilitychange 복귀 시 활성 상태면 자동 재요청 (requests 2 · 다시 켜짐 유지 중)',
            wl2['requests'] == 2 and board.evaluate("() => window.Live7080.wake().state") == 'on' and txt(board, '#wakeLockBadge').strip() == '켜짐 유지 중',
            (wl2['requests'], board.evaluate("() => window.Live7080.wake().state")))
        rec('전광판 기존 요소 그대로 (NOW/NEXT/대기 리스트/순백색 QR)', board.locator('.b-now').count() == 1 and board.locator('.b-next').count() == 1 and board.locator('.b-row').count() >= 1 and board.locator('.b-qr svg').count() == 1 and '준비해 주세요' in txt(board, '.b-next'))
        board.click('#wakeLockBtn')
        board.wait_for_timeout(450)
        wl3 = board.evaluate("() => window.__wl")
        rec('다시 클릭 → 끄기(release) · 배지 "기본" · aria-pressed=false', wl3['releases'] == 1 and txt(board, '#wakeLockBadge').strip() == '기본' and board.get_attribute('#wakeLockBtn', 'aria-pressed') == 'false' and board.evaluate("() => window.Live7080.wake().state") == 'off', (wl3['releases'], txt(board, '#wakeLockBadge')))
        # 권한 거부
        board.evaluate("() => { window.__wl.mode = 'fail'; }")
        board.click('#wakeLockBtn')
        board.wait_for_timeout(500)
        rec('권한 거부 → 오류 없이 "설정 → 화면 꺼짐 시간을 늘려 주세요" 안내(노트·토스트) · 배지 기본',
            '화면 꺼짐 시간을 늘려 주세요' in txt(board, '#wakeLockNote') and board.locator('#wakeLockNote').is_visible() and '화면 꺼짐 시간을 늘려 주세요' in txt(board, '#toast') and txt(board, '#wakeLockBadge').strip() == '기본' and board.evaluate("() => window.Live7080.wake().state") == 'off',
            txt(board, '#wakeLockNote'))
        # 다시 켜서 대표 스크린샷
        board.evaluate("() => { window.__wl.mode = 'ok'; }")
        board.click('#wakeLockBtn')
        board.wait_for_timeout(500)
        rec('다시 켜기 → 켜짐 유지 중', txt(board, '#wakeLockBadge').strip() == '켜짐 유지 중' and board.evaluate("() => window.Live7080.wake().state") == 'on')
        board.screenshot(path=str(SHOTS / 'integrated_tv_wakelock.png'))
        rec('스크린샷 integrated_tv_wakelock.png (1280×720) 저장',
            (SHOTS / 'integrated_tv_wakelock.png').exists() and (SHOTS / 'integrated_tv_wakelock.png').stat().st_size > 20000 and board.evaluate("() => [window.innerWidth, window.innerHeight]") == [1280, 720])
        board.set_viewport_size({'width': 390, 'height': 844})
        board.wait_for_timeout(900)
        bsw = board.evaluate("() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)")
        rec('전광판 모바일 390px에서도 화면 항상 켜짐 버튼 포함 가로 넘침 0', bsw <= 391 and board.locator('#wakeLockBtn').count() == 1, bsw)
        board.close()

        # 미지원 브라우저
        ctx2 = browser.new_context(viewport={'width': 1280, 'height': 720}, locale='ko-KR')
        pg_none = ctx2.new_page()
        errs_none = []
        pg_none.on('pageerror', lambda e: errs_none.append(str(e)))
        pg_none.on('console', lambda m: errs_none.append(m.text) if m.type == 'error' else None)
        pg_none.add_init_script(WAKE_NONE)
        pg_none.goto(BASE + '?mode=board&store=jones', wait_until='load')
        pg_none.wait_for_timeout(800)
        pg_none.click('#wakeLockBtn')
        pg_none.wait_for_timeout(450)
        rec('Wake Lock 미지원 브라우저 → 예외 없이 친절 안내("설정 → 화면 꺼짐 시간을 늘려 주세요") · 배지 기본',
            pg_none.evaluate("() => window.Live7080.wake().supported") is False and '화면 꺼짐 시간을 늘려 주세요' in txt(pg_none, '#wakeLockNote') and '화면 꺼짐 시간을 늘려 주세요' in txt(pg_none, '#toast') and txt(pg_none, '#wakeLockBadge').strip() == '기본' and len(errs_none) == 0,
            (txt(pg_none, '#wakeLockNote'), errs_none[:2]))
        ctx2.close()

        # 실제 브라우저 Wake Lock API (스텁 없이) — 예외 없이 켜지거나 친절 안내
        pg_real = ctx.new_page()
        errs_real = []
        pg_real.on('pageerror', lambda e: errs_real.append(str(e)))
        pg_real.on('console', lambda m: errs_real.append(m.text) if m.type == 'error' else None)
        pg_real.set_viewport_size({'width': 1280, 'height': 720})
        pg_real.goto(BASE + '?mode=board&store=jones', wait_until='load')
        pg_real.wait_for_timeout(800)
        pg_real.click('#wakeLockBtn')
        pg_real.wait_for_timeout(700)
        st_real = pg_real.evaluate("() => window.Live7080.wake()")
        ok_real = len(errs_real) == 0 and ((st_real['state'] == 'on' and txt(pg_real, '#wakeLockBadge').strip() == '켜짐 유지 중') or (st_real['state'] == 'off' and '화면 꺼짐 시간을 늘려 주세요' in (st_real['note'] or '')))
        rec('실제 브라우저 Wake Lock API 호출 — 예외 없음 (상태=' + st_real['state'] + ', 지원=' + str(st_real['supported']) + ')', ok_real, st_real)
        pg_real.close()

        # ══════════════ 12. 예시 데이터 초기화 (두 번 확인) ══════════════
        page.click('#mbResetBtn')
        page.wait_for_timeout(400)
        rec('예시 데이터 초기화 → 첫 클릭은 무장만 ("한 번 더 누르면 초기화") · 멤버 8명 유지',
            '한 번 더 누르면 초기화' in txt(page, '#mbResetBtn') and len(page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)['members']) == 9, txt(page, '#mbResetBtn'))
        page.click('#mbResetBtn')
        page.wait_for_timeout(600)
        db = page.evaluate("(k) => JSON.parse(localStorage.getItem(k) || 'null')", MB_KEY)
        rec('두 번째 클릭 → 초기화 (7명 · 보관 10개 복귀 · 토스트)', len(db['members']) == 7 and sum(len(m['media']) for m in db['members']) == 10 and '초기화' in txt(page, '#toast'), (len(db['members']), txt(page, '#toast')[:40]))
        page.click('[data-act="mb-view"][data-view="admin"]')
        page.wait_for_timeout(400)
        rec('초기화 후 현황판 7명 · 10개 복귀', txt(page, '#mbStatMembers') == '7명' and txt(page, '#mbStatMedia') == '10개')
        page.click('#mbExitBtn') if page.locator('#mbExitBtn').count() else None
        page.wait_for_timeout(400)

        # ══════════════ 13. 브랜드·보안 정적 점검 ══════════════
        exts = {'.html', '.js', '.css', '.json', '.md', '.sql', '.ts'}
        skip_dirs = {'.git', 'screenshots', 'qa', 'icons', 'vendor'}
        src_all = []
        for dirpath, dirnames, filenames in os.walk(ROOT):
            dirnames[:] = [d for d in dirnames if d not in skip_dirs]
            for fn in filenames:
                if os.path.splitext(fn)[1] in exts:
                    fp = os.path.join(dirpath, fn)
                    rel = os.path.relpath(fp, ROOT)
                    try:
                        src_all.append((rel, open(fp, encoding='utf-8', errors='ignore').read()))
                    except Exception:  # noqa: BLE001
                        pass
        # data/*.js 포함
        for fn in os.listdir(ROOT / 'data'):
            if fn.endswith('.js'):
                src_all.append((f'data/{fn}', (ROOT / 'data' / fn).read_text(encoding='utf-8', errors='ignore')))
        joined = '\n'.join(t for _, t in src_all)
        bad_hits = []
        for w in (BAD_WORD, BAD_NAME, BAD_BIZ):
            c = joined.count(w)
            if c:
                bad_hits.append((w, c))
        rec('금지어 0건 (전체 공개 소스: 앱·시드·SQL 초안·문서)', len(bad_hits) == 0, bad_hits)
        phone_pat = re.compile(r'01[016789][-. ]?\d{3,4}[-. ]?\d{4}')
        bad_phones = []
        virt = 0
        for rel, t in src_all:
            for m in phone_pat.findall(t):
                if re.fullmatch(r'010-0000-\d{4}', m):
                    virt += 1
                else:
                    bad_phones.append((rel, m))
        rec('실제 전화번호 0건 — 가상 번호 010-0000-xxxx만 (' + str(virt) + '건, 시드 데이터)', len(bad_phones) == 0, bad_phones[:3])
        sec = (ROOT / 'supabase' / 'migration_jones_membership.sql')
        sec_t = sec.read_text(encoding='utf-8') if sec.exists() else ''
        rec('sql 초안 공개 저장소 포함(cafe_members/cafe_visits/cafe_media/cafe_member_login RPC) · 라이브 DB 미적용 안내',
            'create table if not exists public.cafe_members' in sec_t and 'create table if not exists public.cafe_visits' in sec_t and 'create table if not exists public.cafe_media' in sec_t and 'cafe_member_login' in sec_t and '라이브 DB에는 아직 적용하지 않음' in sec_t)
        cfg_t = (ROOT / 'config.js').read_text(encoding='utf-8')
        rec('라이브 DB 미적용 확인: config.js url/anonKey 빈 값 (체험 모드)', "url: ''" in cfg_t and "anonKey: ''" in cfg_t)
        rec('매장 매핑: jones-live-cafe ↔ jones (STORE_ID_BY_SLUG)', "STORE_ID_BY_SLUG = { 'jones': 'jones-live-cafe' }" in (ROOT / 'app.js').read_text(encoding='utf-8'))

        # ══════════════ 14. 콘솔 오류 · 넘침 ══════════════
        rec('콘솔·페이지 JS 오류 0', len(js_errors) == 0, js_errors[:5])
        rec('모바일 390px 가로 넘침 0 (멤버십·시트·손님 보관함·전광판)', len(overflow) == 0, overflow[:5])

        browser.close()

    fails = [r for r in results if not r['pass']]
    out = {
        'url': BASE, 'tested_at': datetime.datetime.now().astimezone().isoformat(timespec='seconds'),
        'total': len(results), 'pass': len(results) - len(fails), 'fail': len(fails),
        'js_errors': js_errors, 'overflow': overflow, 'results': results,
        'screenshots': ['screenshots/integrated_membership.png', 'screenshots/integrated_qr6.png', 'screenshots/integrated_tv_wakelock.png'],
    }
    (QA_DIR / 'qa_integration_membership_results.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f"\n=== LIVE7080 INTEGRATION QA TOTAL {len(results)} · PASS {len(results) - len(fails)} · FAIL {len(fails)} ===")
    for f in fails:
        print('FAILED:', f['step'], '—', f['detail'])
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
