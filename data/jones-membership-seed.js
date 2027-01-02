/* ══════════════════════════════════════════════════════════════════════════
 * 라이브7080 — 존스뮤직라이브카페 멤버십 & 내 노래 보관함 체험용 예시 데이터 (data/jones-membership-seed.js)
 * - 모든 인물 이름·전화번호·소속은 가상(예시)이며 실제 개인정보가 아닙니다.
 * - 매장 식별자: store_id = 'jones-live-cafe' / store_name = '존스뮤직라이브카페'
 *   (향후 Live7080 본사 → 입점 매장 구조의 1호 매장 키와 동일하게 사용)
 * ══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var STORE_ID = 'jones-live-cafe';
  var STORE_NAME = '존스뮤직라이브카페';

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymd(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  /* now 기준 days일 전 날짜(YYYY-MM-DD). 음수면 미래. */
  function daysAgo(now, days) {
    var d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days, 12, 0, 0);
    return ymd(d);
  }

  window.JONES_STORE = { store_id: STORE_ID, store_name: STORE_NAME };

  window.jonesSeedData = function (now) {
    now = now || new Date();
    var today = ymd(now);

    function v(mid, idx, days, song, memo, table) {
      return { id: 'v_' + mid + '_' + idx, store_id: STORE_ID, date: daysAgo(now, days), song: song, memo: memo, table: String(table || '') };
    }
    function x(mid, idx, title, kind, days, melody) {
      return { id: 'x_' + mid + '_' + idx, store_id: STORE_ID, title: title, kind: kind, date: daysAgo(now, days), fileName: '', size: 0, mime: '', isDemo: true, melody: melody || idx };
    }
    function m(id, name, phone, org, fav, memo, consent, visits, media, createdDaysAgo, nick) {
      return {
        id: id, store_id: STORE_ID, store_name: STORE_NAME,
        name: name, phone: phone, org: org, fav: fav, memo: memo, nick: nick || '',
        consent: consent, cardDataUrl: null, createdAt: daysAgo(now, createdDaysAgo),
        visits: visits, media: media
      };
    }

    /* ── 예시 회원 7명 ───────────────────────────────────────────────────
     * 등급 자동 산정: 방문 5회 이상 VIP · 2회 이상 단골 · 0~1회 신규
     * 김민수(예시) 7회 → VIP / 최영희(예시) 6회 → VIP
     * 정다은(예시) 4회 → 단골 / 이서연(예시) 3회 → 단골 / 한상우(예시) 2회 → 단골
     * 박지훈(예시) 1회 → 신규 / 오지은(예시) 0회 → 신규
     */
    var members = [
      m('m_jm01', '김민수(예시)', '010-0000-0101', '인천 서구 자영업', '이등병의 편지', '주말 저녁 단골 · 앵콜 자주 신청', true, [
        v('m_jm01', 1, 0, '이등병의 편지', '오늘 1부 마지막 곡', 3),
        v('m_jm01', 2, 1, '어느 60대 노부부 이야기', '앵콜 요청', 2),
        v('m_jm01', 3, 3, '가로수 그늘 아래 서면', '', 3),
        v('m_jm01', 4, 6, '이등병의 편지', '', 1),
        v('m_jm01', 5, 9, '붉은 노을', '2부 오프닝', 4),
        v('m_jm01', 6, 13, '님과 함께', '', 3),
        v('m_jm01', 7, 20, '이등병의 편지', '첫 방문', 2)
      ], [
        x('m_jm01', 1, '이등병의 편지 (ELF 반주기 녹음)', 'mp3', 0, 1),
        x('m_jm01', 2, '무대 앵콜 공연 영상 — 어느 60대 노부부 이야기', 'video', 1, 2),
        x('m_jm01', 3, '어느 60대 노부부 이야기 (ELF 반주기 녹음)', 'mp3', 3, 3)
      ], 210, '첫잔'),

      m('m_cyh', '최영희(예시)', '010-0000-0104', '검단 라이브 동호회', '님과 함께', '동호회 단체 방문 · 회장', true, [
        v('m_cyh', 1, 0, '님과 함께', '동호회 정모', 5),
        v('m_cyh', 2, 2, '아름다운 강산', '', 4),
        v('m_cyh', 3, 5, '님과 함께', '', 5),
        v('m_cyh', 4, 11, '잊혀진 계절', '', 4),
        v('m_cyh', 5, 16, '님과 함께', '', 5),
        v('m_cyh', 6, 25, '가로수 그늘 아래 서면', '', 4)
      ], [
        x('m_cyh', 1, '님과 함께 (ELF 반주기 녹음)', 'mp3', 0, 2),
        x('m_cyh', 2, '아름다운 강산 — 동호회 합창 영상', 'video', 2, 1),
        x('m_cyh', 3, '잊혀진 계절 (ELF 반주기 녹음)', 'mp3', 11, 3)
      ], 190, '미소'),

      m('m_jde', '정다은(예시)', '010-0000-0105', '인천 시민합창단', '아름다운 강산', '평일 저녁 방문', true, [
        v('m_jde', 1, 1, '아름다운 강산', '합창단 연습 뒤', 2),
        v('m_jde', 2, 4, '어느 60대 노부부 이야기', '', 3),
        v('m_jde', 3, 10, '아름다운 강산', '', 2),
        v('m_jde', 4, 18, '가로수 그늘 아래 서면', '', 1)
      ], [
        x('m_jde', 1, '아름다운 강산 (ELF 반주기 녹음)', 'mp3', 1, 1),
        x('m_jde', 2, '무대 공연 영상 — 어느 60대 노부부 이야기', 'video', 4, 2)
      ], 120, '노래하는 별'),

      m('m_isy', '이서연(예시)', '010-0000-0102', '서구 음악학원', '어느 60대 노부부 이야기', '음악학원 원장', true, [
        v('m_isy', 1, 2, '어느 60대 노부부 이야기', '', 1),
        v('m_isy', 2, 8, '잊혀진 계절', '', 3),
        v('m_isy', 3, 15, '어느 60대 노부부 이야기', '첫 방문', 1)
      ], [
        x('m_isy', 1, '어느 60대 노부부 이야기 (ELF 반주기 녹음)', 'mp3', 2, 3)
      ], 90, '7080팬'),

      m('m_hsw', '한상우(예시)', '010-0000-0106', '서구 상인회', '붉은 노을', '', true, [
        v('m_hsw', 1, 5, '붉은 노을', '', 6),
        v('m_hsw', 2, 12, '님과 함께', '', 6)
      ], [
        x('m_hsw', 1, '붉은 노을 (ELF 반주기 녹음)', 'mp3', 5, 2)
      ], 60, '주말밤'),

      m('m_pjh', '박지훈(예시)', '010-0000-0103', '프리랜서 디자이너', '가로수 그늘 아래 서면', 'SNS 보고 방문', true, [
        v('m_pjh', 1, 0, '가로수 그늘 아래 서면', '첫 방문', 6)
      ], [], 1, '손님A'),

      m('m_oje', '오지은(예시)', '010-0000-0107', '인천 서구', '잊혀진 계절', '현장 QR로 가입', true, [], [], 0, '')
    ];

    var log = [
      { at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 12, 0).toISOString(), type: 'login', store_id: STORE_ID, store_name: STORE_NAME, memberId: 'm_jm01', table: '3' },
      { at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 4, 0).toISOString(), type: 'login', store_id: STORE_ID, store_name: STORE_NAME, memberId: 'm_cyh', table: '5' },
      { at: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 41, 0).toISOString(), type: 'register', store_id: STORE_ID, store_name: STORE_NAME, memberId: 'm_oje', table: '1' }
    ];

    return {
      version: 1,
      store_id: STORE_ID,
      store_name: STORE_NAME,
      members: members,
      log: log
    };
  };
})();
