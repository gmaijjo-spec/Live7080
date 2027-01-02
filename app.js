/* ═══════════════════════════════════════════════════════════════════════════
 * 라이브7080 음악신청 관리 플랫폼 — app.js (단일 파일 바닐라 JS SPA)
 *
 *  · 본사 관리자(platform_owner) : 입점 협력사 관리 · 정산·요금 · ELF-919 곡 DB
 *  · 협력사 매장(store_owner)     : 마스터 콘솔 · 가창 집계 · 테이블 정산 · QR · 이용료 · 설정
 *  · 마스터(staff)                : NOW/NEXT/대기/🔥 앵콜/📺 전광판 만 (정산·요금·매출·QR 숨김)
 *  · 손님(guest, 무로그인)        : ?store=jones&table=3 — ELF-919 검색·신청 · 대기 순번 · 오늘 내 가창
 *  · 무대 전광판(board, TV 16:9)  : ?mode=board&store=jones — NOW/NEXT/대기 2~8번/순백색 QR
 *
 *  데이터: Supabase(config.js 가 비어 있으면 자동 체험(데모) 모드, localStorage 동기화)
 *  디자인: JDrum-admin 검증 시스템 복제(라이트/다크 자동 · 모바일 퍼스트 390px · 하단 탭 · 시트)
 * ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  'use strict';

  var ELF_SONGS = Array.isArray(window.ELF919_SONGS) ? window.ELF919_SONGS : [];
  var ELF_META = window.ELF919_META || { version: '26125-1', count: ELF_SONGS.length, next_sync: '2027-01-04', harvested_at: '' };
  var ELF_MAP = {};
  for (var _i = 0; _i < ELF_SONGS.length; _i++) { ELF_MAP[String(ELF_SONGS[_i].elf_no)] = ELF_SONGS[_i]; }
  var CFG = window.LIVE7080_CONFIG || { url: '', anonKey: '' };
  var LS = { FORCE_DEMO: 'live7080_demo_force', DEMO: 'live7080_demo_v1', GUEST_ID: 'live7080_guest_id', NICK: 'live7080_nick' };
  /* 1호 입점 매장 존스뮤직라이브카페 — Live7080 기존 slug 'jones' 와 store_id 'jones-live-cafe' 1:1 매핑 (INTEGRATION.md)
   * 멤버십·테이블 QR 링크는 ?store=jones-live-cafe&table=N 을 쓰고, 기존 ?store=jones&table=N 도 그대로 열린다. */
  var STORE_ID_BY_SLUG = { 'jones': 'jones-live-cafe' };
  var STORE_SLUG_BY_ID = { 'jones-live-cafe': 'jones' };
  var SUPABASE_CDN = [
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js',
    'https://unpkg.com/@supabase/supabase-js@2/dist/umd/supabase.min.js'
  ];

  var TABS = {
    platform_owner: [
      { id: 'stores', label: '협력사', icon: '🏪' },
      { id: 'billing', label: '정산·요금', icon: '💳' },
      { id: 'catalog', label: 'ELF 곡DB', icon: '🎵' }
    ],
    store_owner: [
      { id: 'master', label: '진행', icon: '🎤' },
      { id: 'stats', label: '집계', icon: '📊' },
      { id: 'settle', label: '정산', icon: '💰' },
      { id: 'qr', label: 'QR', icon: '📱' },
      { id: 'billing', label: '이용료', icon: '🧾' },
      { id: 'settings', label: '설정', icon: '⚙️' }
    ],
    staff: [{ id: 'master', label: '진행', icon: '🎤' }]
  };
  var PLAN_LABEL = { basic: '월 정액제 베이직', pro: '월 정액제 프로', setup: '초기 셋업비 + 월 관리비' };
  var PAY_LABEL = { postpaid: '후불(미결제)', prepaid: '선불(현금)', paid: '결제 완료', service: '서비스(무료)' };
  var PAY_ORDER = ['postpaid', 'prepaid', 'paid', 'service'];
  var STATUS_LABEL = { waiting: '대기', singing: '가창 중', done: '완료', skip: '건너뜀' };
  var PAY_STATUS_LABEL = { unpaid: '미입금', requested: '확인 요청', paid: '입금 확정' };

  var S = {
    mode: 'demo', ready: false, view: 'app', role: 'platform_owner', storeId: null, tab: 'stores',
    profile: null, supa: null, supaCfg: null, demoForced: false, dbNotReady: false, fatal: '', loginError: '',
    stores: [], requests: [], payments: [], pricing: {}, catalogExtra: [], catalogMeta: {},
    demoState: null, month: '', statsPeriod: 'today', qrTable: '1',
    guest: null, guestStore: null, boardSlug: 'jones', boardSig: '', boardStore: null,
    encoreDraft: null, lastDone: null, toastAction: null, toastTimer: null,
    consoleAsPlatform: false, scrollReset: false, _rendered: false, _qrCache: {}, _pollTimer: null,
    elfLiveState: '', elfCache: {},
    sheetKey: null,
    /* 멤버십 · 단골 CRM (사장님) · 손님 보관함 · 전광판 화면 항상 켜짐 */
    mb: null, mbStoreId: null, mbSearch: '', mbFilter: 'all', mbForm: '', mbPlaying: null, mbResetArmed: false,
    guestPane: 'sing', guestVault: null, guestVaultErr: '', guestWelcome: ''
  };
  /* 공기계 TV 전광판 — 화면 항상 켜짐 (Screen Wake Lock API) 상태 */
  var WL = { want: false, lock: null, state: 'off', note: '', requests: 0, releases: 0 };
  var ELF_LIVE = { TTL: 5 * 60 * 1000, DEBOUNCE: 300, CACHE_MAX: 150, CLIENT_TIMEOUT: 12000 };

  /* ───────────────────────────── 공통 유틸 ───────────────────────────── */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function uid(p) { return (p || 'id') + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function ymd(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function ym(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad2(d.getMonth() + 1); }
  function monthOf(d) { return ym(d || new Date()); }
  function fmtMonth(mk) { var p = String(mk || '').split('-'); return p[0] + '년 ' + Number(p[1]) + '월'; }
  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function startOfWeek(d) { var x = startOfDay(d); var dow = (x.getDay() + 6) % 7; x.setDate(x.getDate() - dow); return x; }
  function nowIso() { return new Date().toISOString(); }
  function isoAgoMs(ms) { return new Date(Date.now() - ms).toISOString(); }
  function isoDaysAgo(n) { var d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); }
  function money(n) { return Number(n || 0).toLocaleString('ko-KR') + '원'; }
  function num(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function fmtDT(iso) {
    if (!iso) return '—';
    var d = new Date(iso); if (isNaN(d)) return String(iso);
    return pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function fmtDate(iso) {
    if (!iso) return '—';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(iso))) return String(iso);
    var d = new Date(iso); if (isNaN(d)) return String(iso);
    return ymd(d);
  }
  function hhmm(iso) {
    if (!iso) return ''; var d = new Date(iso); if (isNaN(d)) return '';
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }
  function keyLabel(k) { k = Number(k || 0); return k === 0 ? '원키' : (k > 0 ? '+' + k : '' + k); }
  function baseUrl() { return location.origin + location.pathname; }
  function query(name) { try { return new URLSearchParams(location.search).get(name); } catch (e) { return null; } }
  function toast(msg, action, ms) {
    var el = $('toast'); if (!el) return;
    clearTimeout(S.toastTimer);
    el.innerHTML = '<span>' + msg + '</span>' + (action ? ' <button class="toast-act" data-act="toast-act">' + esc(action.label) + '</button>' : '');
    el.classList.add('show');
    S.toastTimer = setTimeout(function () { el.classList.remove('show'); S.toastAction = null; }, ms || (action ? 5200 : 2600));
    S.toastAction = action || null;
  }
  function toastHide() { var el = $('toast'); if (el) el.classList.remove('show'); S.toastAction = null; }
  function navClone(o) { return o == null ? null : JSON.parse(JSON.stringify(o)); }
  function sheetOpenNow() { var r = $('sheetRoot'); return !!(r && r.innerHTML); }
  /* silent=true: 곧바로 화면(pickRole·탭 전환 등)을 바꿔 같은 렌더에서 히스토리를 맞출 때 */
  function closeSheet(silent) {
    var r = $('sheetRoot'); if (r) r.innerHTML = '';
    document.documentElement.classList.remove('sheet-open');
    S.sheetKey = null;
    if (!silent) navSyncAfterRender();
  }
  function openSheet(html, key) {
    var r = $('sheetRoot'); r.innerHTML = '<div class="backdrop" data-act="close-sheet"></div><div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    document.documentElement.classList.add('sheet-open');
    S.sheetKey = key || null;
    navSyncAfterRender();
  }
  function sheetHead(title) {
    return '<div class="sheet-h"><h2>' + title + '</h2><button class="x" type="button" data-act="close-sheet" aria-label="닫기">✕</button></div>';
  }
  function val(id) { var el = $(id); return el ? String(el.value == null ? '' : el.value).trim() : ''; }
  function numVal(id) { var v = val(id).replace(/[^0-9-]/g, ''); return v === '' ? 0 : Number(v); }

  /* ───────────────────────────── 카탈로그 ───────────────────────────── */
  function catalog() { return S.catalogExtra && S.catalogExtra.length ? ELF_SONGS.concat(S.catalogExtra) : ELF_SONGS; }
  function elfSampleCount() { return Number(ELF_META.count) || ELF_SONGS.length; }
  function catalogMeta() {
    var m = S.catalogMeta || {};
    return {
      version: m.version || ELF_META.version || '26125-1',
      synced_at: m.synced_at || ELF_META.harvested_at || '',
      next_sync: m.next_sync || ELF_META.next_sync || '2027-01-04'
    };
  }
  function searchCatalog(q, field, limit) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return [];
    var out = [], cat = catalog();
    for (var i = 0; i < cat.length; i++) {
      var s = cat[i], ok = false;
      if (field === 'no') ok = String(s.elf_no).toLowerCase().indexOf(q) === 0;
      else if (field === 'artist') ok = String(s.artist).toLowerCase().indexOf(q) >= 0;
      else ok = String(s.title).toLowerCase().indexOf(q) >= 0;
      if (ok) { out.push(s); if (out.length >= (limit || 40)) break; }
    }
    return out;
  }

  /* ─────────────────── ELF-919 실시간 전곡 검색 (Supabase Edge Function: elf-search) ───────────────────
   * config.js 의 elfSearchUrl 이 비어 있으면 이 코드는 전혀 동작하지 않고 위 로컬 1,553곡 검색만 쓴다.
   * 주소가 설정되면 → 디바운스 300ms + 로딩 표시 + 인메모리 캐시(5분)로 실시간 전곡 검색,
   * 실패·타임아웃이면 같은 검색어를 샘플 1,553곡에서 다시 찾아 부드럽게 대체한다. */
  function elfSearchUrl() { return String(CFG.elfSearchUrl || '').trim(); }
  function elfLiveOn() { return !!elfSearchUrl(); }
  function elfApiKey(field) { return field === 'artist' ? 'singer' : (field === 'no' ? 'number' : 'title'); }
  function elfKindLabel(kind) { return kind === '3' ? '팝송' : kind === '9' ? '찬송가' : '한국'; }
  function elfErr(msg) { var e = new Error(msg); e.userFacing = true; return e; }
  function elfCacheKey(q, key, kind, page) { return [String(q || '').trim().toLowerCase(), key, kind, page].join('|'); }
  function elfCacheGet(k) {
    var c = S.elfCache[k]; if (!c) return null;
    if (Date.now() - c.t > ELF_LIVE.TTL) { delete S.elfCache[k]; return null; }
    return c.data;
  }
  function elfCacheSet(k, data) {
    var keys = Object.keys(S.elfCache);
    if (keys.length >= ELF_LIVE.CACHE_MAX) delete S.elfCache[keys[0]];
    S.elfCache[k] = { t: Date.now(), data: data };
  }
  function elfKindSegHtml(kind, act) {
    return '<div class="seg mini kind" role="group" aria-label="곡 구분">' + [['0', '한국'], ['3', '팝송'], ['9', '찬송가']].map(function (k) {
      return '<button type="button" data-act="' + (act || 'g-kind') + '" data-kind="' + k[0] + '" aria-pressed="' + ((kind || '0') === k[0] ? 'true' : 'false') + '">' + k[1] + '</button>';
    }).join('') + '</div>';
  }
  function elfModeBadgeHtml() {
    var sample = '샘플 ' + num(elfSampleCount()) + '곡 모드';
    if (!elfLiveOn()) return '<span class="elf-badge sample" id="elfModeBadge">' + sample + '</span>';
    if (S.elfLiveState === 'fail') return '<span class="elf-badge fallback" id="elfModeBadge">실시간 연결 실패 — ' + sample + '</span>';
    return '<span class="elf-badge live" id="elfModeBadge"><i class="dot" aria-hidden="true"></i>실시간 ELF-919 전곡 연결됨</span>';
  }
  function searchCatalogKind(q, field, limit, kind) {
    var label = elfKindLabel(kind);
    q = String(q || '').trim().toLowerCase();
    if (!q) return [];
    var out = [], cat = catalog();
    for (var i = 0; i < cat.length; i++) {
      var s = cat[i]; if (String(s.kind || '한국') !== label) continue;
      var ok = false;
      if (field === 'no') ok = String(s.elf_no).toLowerCase().indexOf(q) === 0;
      else if (field === 'artist') ok = String(s.artist).toLowerCase().indexOf(q) >= 0;
      else ok = String(s.title).toLowerCase().indexOf(q) >= 0;
      if (ok) { out.push(s); if (out.length >= (limit || 40)) break; }
    }
    return out;
  }
  async function elfSearchFetch(q, field, kind, page) {
    var base = elfSearchUrl();
    if (!base) throw elfErr('실시간 검색 주소가 설정되지 않았어요.');
    var key = elfApiKey(field);
    var kd = (kind === '3' || kind === '9') ? kind : '0';
    var pg = Math.max(1, Number(page) || 1);
    var ck = elfCacheKey(q, key, kd, pg);
    var hit = elfCacheGet(ck);
    if (hit) return hit;
    var url = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'q=' + encodeURIComponent(q) + '&key=' + key + '&kind=' + kd + '&page=' + pg;
    var ctl = null, timer = null;
    try {
      if (typeof AbortController === 'function') { ctl = new AbortController(); timer = setTimeout(function () { try { ctl.abort(); } catch (e) { } }, ELF_LIVE.CLIENT_TIMEOUT); }
      var res = await fetch(url, { method: 'GET', headers: { 'Accept': 'application/json' }, signal: ctl ? ctl.signal : undefined });
      var body = null; try { body = await res.json(); } catch (e2) { body = null; }
      if (!body) throw elfErr('실시간 검색 응답을 읽지 못했어요. (HTTP ' + res.status + ')');
      if (!res.ok || body.ok !== true) throw elfErr(body.error || ('실시간 검색 오류 (HTTP ' + res.status + ')'));
      var data = {
        songs: Array.isArray(body.songs) ? body.songs : [],
        count: Number(body.count) || 0,
        has_next: !!body.has_next,
        page: Number(body.page) || pg,
        query: body.query != null ? String(body.query) : q,
        kind: String(body.kind != null ? body.kind : kd)
      };
      elfCacheSet(ck, data);
      return data;
    } catch (err) {
      if (err && err.userFacing) throw err;
      if (err && err.name === 'AbortError') throw elfErr('실시간 검색 응답이 12초 안에 오지 않았어요.');
      throw elfErr('실시간 검색 서버에 연결하지 못했어요.');
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /* ───────────────────────────── 데모 데이터 ───────────────────────────── */
  function demoLoad() {
    try { var raw = localStorage.getItem(LS.DEMO); if (raw) { var o = JSON.parse(raw); if (o && o.v === 1 && Array.isArray(o.stores)) return o; } } catch (e) { }
    return null;
  }
  function seedSong(no) {
    var s = ELF_MAP[String(no)];
    if (s) return s;
    return { elf_no: String(no || ''), title: '직접 신청곡', artist: '미상', genre: '7080', kind: '한국' };
  }
  function seedDemoState() {
    var now = new Date(), mk = monthOf(now);
    var pricing = { basic_fee: 30000, pro_fee: 50000, setup_fee: 100000, setup_monthly_fee: 20000 };
    var stores = [
      { id: 'jones', slug: 'jones', name: '존스뮤직라이브카페', plan: 'pro', monthly_fee: 50000, setup_fee: 0, status: 'active', fair_mode: true, max_pending_per_table: 3, table_count: 15, bundle_songs: 2, bundle_price: 10000, single_price: 4000, created_at: isoDaysAgo(40) },
      { id: 'a7080', slug: 'a7080', name: 'A 7080 (예시)', plan: 'basic', monthly_fee: 30000, setup_fee: 0, status: 'active', fair_mode: true, max_pending_per_table: 3, table_count: 12, bundle_songs: 3, bundle_price: 10000, single_price: 4000, created_at: isoDaysAgo(20) },
      { id: 'b7080', slug: 'b7080', name: 'B 7080 (예시)', plan: 'setup', monthly_fee: 20000, setup_fee: 100000, status: 'paused', fair_mode: true, max_pending_per_table: 3, table_count: 10, bundle_songs: 2, bundle_price: 10000, single_price: 4000, created_at: isoDaysAgo(10) }
    ];
    var reqs = [];
    function dayAt(min) { var d = new Date(); d.setHours(0, min, 0, 0); return d.toISOString(); }
    function agoAt(days, hh, mm) { var d = new Date(); d.setDate(d.getDate() - days); d.setHours(hh, mm, 0, 0); return d.toISOString(); }
    function add(storeId, table, nick, no, status, whenIso, opts) {
      opts = opts || {};
      var s = seedSong(no);
      reqs.push({
        id: uid('r'), store_id: storeId, table_no: String(table), guest_id: opts.guest_id || ('seed-' + table + '-' + (nick || '손님')),
        nickname: nick || '손님', elf_no: s.elf_no, title: s.title, artist: s.artist, genre: s.genre || '7080',
        key_shift: opts.key_shift || 0, memo: opts.memo || '', status: status, is_encore: !!opts.encore,
        pay_status: opts.pay || 'postpaid', pay_method: opts.method || '',
        requested_at: whenIso, started_at: opts.started_at || null, done_at: opts.done_at || null,
        sort_no: opts.sort_no == null ? 100 : opts.sort_no
      });
    }
    // ── 존스뮤직라이브카페 · 오늘 완료 11곡 ──
    var JT = [
      [3, '첫잔', 235, 'paid', '현금', 10], [3, '첫잔', 348, 'prepaid', '현금', 25], [1, '7080팬', 1856, 'paid', '카드', 40],
      [2, '미소', 37, 'postpaid', '', 55], [2, '미소', 109, 'postpaid', '', 65], [4, '노래하는 별', 106, 'prepaid', '현금', 75],
      [5, '주말밤', 554, 'paid', '계좌이체', 85], [6, '손님A', 1998, 'service', '', 95], [3, '첫잔', 275, 'postpaid', '', 105],
      [1, '7080팬', 2008, 'paid', '현금', 115], [4, '노래하는 별', 1946, 'prepaid', '현금', 125]
    ];
    JT.forEach(function (x, i) {
      add('jones', x[0], x[1], x[2], 'done', dayAt(Math.max(1, x[5] - 4)), { pay: x[3], method: x[4], done_at: dayAt(x[5]), sort_no: 0, key_shift: i % 3 === 0 ? -1 : 0, memo: i === 0 ? '신청합니다!' : '' });
    });
    // ── 오늘 가창 중 1곡 (5번 테이블) ──
    add('jones', 5, '주말밤', 270, 'singing', dayAt(138), { started_at: dayAt(140), sort_no: 0, key_shift: 0 });
    // ── 오늘 대기 7곡 (2번 테이블은 이미 3곡 꽉 참) ──
    var JW = [
      [2, '미소', 131, 10], [2, '미소', 4635, 20], [2, '미소', 1759, 30], [1, '7080팬', 1714, 40],
      [4, '노래하는 별', 1700, 50], [4, '첫사랑', 7370, 60], [5, '주말밤', 1, 70]
    ];
    JW.forEach(function (x, i) {
      add('jones', x[0], x[1], x[2], 'waiting', dayAt(145 + i), { sort_no: x[3], memo: i === 0 ? '한 곡 부탁해요~' : '', key_shift: i === 3 ? 1 : 0 });
    });
    // ── 이번 주(어제~4일 전) 완료 기록 ──
    var JPAST = [
      [1, 20, 10, 1, '7080팬', 131, 'paid', 0], [1, 20, 20, 2, '미소', 4635, 'postpaid', 0], [1, 20, 30, 3, '첫잔', 1700, 'prepaid', 0],
      [1, 20, 40, 4, '노래하는 별', 1759, 'paid', 0], [1, 20, 50, 5, '주말밤', 978, 'postpaid', 0], [1, 21, 0, 6, '손님A', 1714, 'service', 0],
      [2, 21, 0, 1, '7080팬', 37, 'paid', 0], [2, 21, 10, 2, '미소', 106, 'prepaid', 0], [2, 21, 20, 3, '첫잔', 554, 'postpaid', 0],
      [2, 21, 30, 4, '노래하는 별', 7370, 'paid', 1],
      [3, 22, 0, 1, '7080팬', 235, 'paid', 0], [3, 22, 10, 2, '미소', 1856, 'postpaid', 0], [3, 22, 20, 3, '첫잔', 109, 'prepaid', 0],
      [4, 19, 30, 1, '7080팬', 348, 'paid', 0], [4, 19, 40, 2, '미소', 275, 'paid', 0]
    ];
    JPAST.forEach(function (x) {
      var d = agoAt(x[0], x[1], x[2]);
      add('jones', x[3], x[4], x[5], 'done', d, { pay: x[6], method: '', done_at: d, sort_no: 0, encore: !!x[7], memo: x[7] ? '앵콜!' : '' });
    });
    // ── A 7080 (예시) ──
    add('a7080', 1, '에이손님', 37, 'done', dayAt(40), { pay: 'paid', method: '현금', done_at: dayAt(45), sort_no: 0 });
    add('a7080', 2, '에이손님2', 235, 'done', dayAt(60), { pay: 'postpaid', done_at: dayAt(65), sort_no: 0 });
    add('a7080', 1, '에이팬', 554, 'waiting', dayAt(70), { sort_no: 10 });
    // ── B 7080 (예시 · 일시 정지) ──
    var y = agoAt(1, 21, 30);
    add('b7080', 1, '비손님', 106, 'done', y, { pay: 'paid', done_at: y, sort_no: 0 });

    var payments = [
      { id: 'pay-jones-' + mk, store_id: 'jones', month: mk, amount: 50000, status: 'paid', requested_at: isoAgoMs(86400000 * 2), confirmed_at: isoAgoMs(86400000), confirmed_by: '본사 관리자' },
      { id: 'pay-a7080-' + mk, store_id: 'a7080', month: mk, amount: 30000, status: 'requested', requested_at: isoAgoMs(3600000 * 3), requested_by: 'A 7080 (예시)' },
      { id: 'pay-b7080-' + mk, store_id: 'b7080', month: mk, amount: 20000, status: 'unpaid' }
    ];
    return {
      v: 1, pricing: pricing, stores: stores, requests: reqs, payments: payments, catalogExtra: [],
      catalogMeta: { version: ELF_META.version || '26125-1', synced_at: ELF_META.harvested_at || nowIso(), next_sync: '2027-01-04' }
    };
  }
  function refreshDemo() {
    var st = demoLoad();
    if (!st) { st = seedDemoState(); try { localStorage.setItem(LS.DEMO, JSON.stringify(st)); } catch (e) { } }
    S.demoState = st;
    S.stores = st.stores || []; S.requests = st.requests || []; S.payments = st.payments || [];
    S.pricing = st.pricing || {}; S.catalogExtra = st.catalogExtra || []; S.catalogMeta = st.catalogMeta || {};
  }
  function persistDemo() {
    if (!S.demoState) return;
    try { localStorage.setItem(LS.DEMO, JSON.stringify(S.demoState)); } catch (e) { }
    S.stores = S.demoState.stores; S.requests = S.demoState.requests; S.payments = S.demoState.payments;
    S.catalogExtra = S.demoState.catalogExtra || []; S.catalogMeta = S.demoState.catalogMeta || {};
  }
  function resetDemo() { try { localStorage.removeItem(LS.DEMO); } catch (e) { } refreshDemo(); S.lastDone = null; render(); toast('데모 데이터를 처음 상태로 되돌렸어요.'); }

  /* ───────────────────────────── 조회 도우미 ───────────────────────────── */
  function storeById(id) { for (var i = 0; i < S.stores.length; i++) if (String(S.stores[i].id) === String(id)) return S.stores[i]; return null; }
  function storeBySlug(slug) { for (var i = 0; i < S.stores.length; i++) if (S.stores[i].slug === slug) return S.stores[i]; return null; }
  /* ?store= 파라미터 → Live7080 매장 slug (멤버십 store_id 'jones-live-cafe' 는 'jones' 로 해석) */
  function resolveStoreSlug(p) { p = String(p == null ? '' : p).trim(); return STORE_SLUG_BY_ID[p] || p; }
  /* 매장 slug → 손님 링크·QR 에 쓰는 공개 store 파라미터 (존스뮤직라이브카페 = 'jones-live-cafe') */
  function storeParamOf(slug) { slug = String(slug == null ? '' : slug); return STORE_ID_BY_SLUG[slug] || slug; }
  function currentStore() {
    if (S.view === 'guest') return S.guestStore || storeBySlug(S.guest ? S.guest.slug : '');
    if (S.view === 'board') return S.boardStore || storeBySlug(S.boardSlug);
    return S.storeId ? storeById(S.storeId) : null;
  }
  function requestsOf(storeId) { return (S.requests || []).filter(function (r) { return String(r.store_id) === String(storeId); }); }
  function findReq(id) { for (var i = 0; i < S.requests.length; i++) if (String(S.requests[i].id) === String(id)) return S.requests[i]; return null; }
  function pendingOf(storeId, tableNo) {
    return requestsOf(storeId).filter(function (r) {
      if (r.status !== 'waiting' && r.status !== 'singing') return false;
      return tableNo == null || String(r.table_no) === String(tableNo);
    });
  }
  function maxPending(store) { var n = Number(store && store.max_pending_per_table); return (n >= 1 && n <= 5) ? n : 3; }
  function orderedWaiting(storeId, fair) {
    var store = storeById(storeId) || S.guestStore || S.boardStore;
    var isFair = fair == null ? !!(store && store.fair_mode) : !!fair;
    var waiting = requestsOf(storeId).filter(function (r) { return r.status === 'waiting'; });
    waiting.sort(function (a, b) { return (Number(a.sort_no) || 0) - (Number(b.sort_no) || 0); });
    if (!isFair) return waiting;
    var groups = {}, order = [];
    waiting.forEach(function (r) { var k = String(r.table_no); if (!groups[k]) { groups[k] = []; order.push(k); } groups[k].push(r); });
    var out = [], used = {}, active = order.slice();
    while (active.length) {
      var next = [];
      for (var i = 0; i < active.length; i++) {
        var k = active[i], g = groups[k], j = used[k] || 0;
        if (j < g.length) { out.push(g[j]); used[k] = j + 1; if (used[k] < g.length) next.push(k); }
      }
      active = next;
    }
    return out;
  }
  function applyFairOrder(storeId) {
    var store = storeById(storeId); if (!store || !store.fair_mode) return;
    var list = orderedWaiting(storeId, true);
    list.forEach(function (r, i) { r.sort_no = (i + 1) * 10; });
  }
  function paymentOf(storeId, month) {
    for (var i = 0; i < S.payments.length; i++) if (String(S.payments[i].store_id) === String(storeId) && S.payments[i].month === month) return S.payments[i];
    var st = storeById(storeId) || {};
    return { id: null, store_id: storeId, month: month, amount: Number(st.monthly_fee) || 0, status: 'unpaid' };
  }
  function calcFee(n, store) {
    n = Math.max(0, Number(n) || 0); if (!n) return 0;
    var b = Math.max(1, Number(store.bundle_songs) || 2), bp = Number(store.bundle_price);
    if (!isFinite(bp)) bp = 10000;
    var sp = Number(store.single_price); if (!isFinite(sp)) sp = 4000;
    return Math.floor(n / b) * bp + (n % b) * sp;
  }
  function marginalFees(n, store) {
    var arr = [], prev = 0;
    for (var k = 1; k <= n; k++) { var cur = calcFee(k, store); arr.push(cur - prev); prev = cur; }
    return arr;
  }
  function feeExampleText(n, store) {
    var b = Math.max(1, Number(store.bundle_songs) || 2), bp = Number(store.bundle_price) || 0, sp = Number(store.single_price) || 0;
    var q = Math.floor(n / b), r = n % b;
    var parts = [];
    if (q) parts.push(money(q * bp));
    if (r) parts.push(money(sp) + '×' + r);
    return money(calcFee(n, store)) + (parts.length > 1 ? ' (' + parts.join(' + ') + ')' : '');
  }
  function priceSettingsOf(store) {
    return {
      bundle_songs: Math.max(1, Number(store && store.bundle_songs) || 2),
      bundle_price: isFinite(Number(store && store.bundle_price)) ? Number(store.bundle_price) : 10000,
      single_price: isFinite(Number(store && store.single_price)) ? Number(store.single_price) : 4000
    };
  }

  /* ───────────────────────────── Supabase ───────────────────────────── */
  function readCfg() {
    try { if (localStorage.getItem(LS.FORCE_DEMO) === '1') return null; } catch (e) { }
    var u = String(CFG.url || '').trim(), k = String(CFG.anonKey || '').trim();
    if (u && k) return { url: u.replace(/\/+$/, ''), anonKey: k };
    return null;
  }
  function ensureSupabaseLib() {
    if (window.supabase && typeof window.supabase.createClient === 'function') return Promise.resolve();
    return new Promise(function (resolve, reject) {
      var idx = 0;
      function tryLoad() {
        if (idx >= SUPABASE_CDN.length) { reject(new Error('Supabase 라이브러리를 불러오지 못했습니다. 네트워크 연결을 확인해 주세요.')); return; }
        var s = document.createElement('script'); s.src = SUPABASE_CDN[idx++]; s.async = true;
        s.onload = function () { if (window.supabase) resolve(); else tryLoad(); };
        s.onerror = function () { s.remove(); tryLoad(); };
        document.head.appendChild(s);
      }
      tryLoad();
    });
  }
  function isServiceRoleKey(k) {
    if (typeof k !== 'string') return false;
    if (/^\s*sb_secret_/i.test(k)) return true;
    if (k.indexOf('service_role') >= 0) return true;
    var parts = k.split('.');
    if (parts.length === 3) {
      try {
        var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/'); while (b64.length % 4) b64 += '=';
        var payload = JSON.parse(atob(b64)); if (payload && payload.role === 'service_role') return true;
      } catch (e) { }
    }
    return false;
  }
  async function initSupa() {
    var cfg = S.supaCfg;
    S.mode = 'supa';
    try {
      if (isServiceRoleKey(cfg.anonKey)) throw new Error('공개 키(anon 또는 sb_publishable_…)만 사용할 수 있습니다. service_role·sb_secret_ 키는 브라우저에 넣을 수 없습니다.');
      await ensureSupabaseLib();
      S.supa = window.supabase.createClient(cfg.url, cfg.anonKey);
      try {
        var probe = await S.supa.from('live7080_profiles').select('id').limit(1);
        if (probe && probe.error && /does not exist|schema cache|Could not find the table/i.test(probe.error.message)) S.dbNotReady = true;
      } catch (pe) { }
      var sess = await S.supa.auth.getSession();
      if (sess && sess.data && sess.data.session) { await enterSupaSession(sess.data.session); }
      else { S.ready = true; render(); }
      S.supa.auth.onAuthStateChange(function (evt) { if (evt === 'SIGNED_OUT') { S.profile = null; S.ready = true; render(); } });
    } catch (e) { S.fatal = (e && e.message) ? e.message : String(e); S.ready = true; render(); }
  }
  async function enterSupaSession(session) {
    S.userId = session && session.user ? session.user.id : null;
    S.authEmail = (session && session.user && session.user.email) || '';
    S.loginError = '';
    var r = await S.supa.from('live7080_profiles').select('*').eq('id', S.userId).maybeSingle();
    if (r.error) { S.loginError = '권한 정보를 불러오지 못했습니다: ' + r.error.message; S.profile = null; S.ready = true; render(); return; }
    var prof = r.data;
    if (!prof || !prof.active || !TABS[prof.role]) { S.loginError = '이 계정에는 활성화된 역할이 없습니다. 본사 관리자에게 문의하세요.'; S.profile = null; S.ready = true; render(); return; }
    S.profile = prof; S.role = prof.role; S.storeId = prof.store_id || null;
    S.tab = (TABS[prof.role] && TABS[prof.role][0].id) || 'stores';
    await reloadSupa();
  }
  async function reloadSupa() {
    if (S.mode === 'demo') { refreshDemo(); render(); return; }
    if (!S.supa || !S.profile) { S.ready = true; render(); return; }
    var sb = S.supa, role = S.role, month = monthOf(new Date());
    try {
      var storeQ = sb.from('stores').select('*').order('created_at', { ascending: true });
      if (role !== 'platform_owner') storeQ = storeQ.eq('id', S.profile.store_id);
      var reqQ = sb.from('song_requests').select('*').order('requested_at', { ascending: false }).limit(2000);
      if (role !== 'platform_owner') reqQ = reqQ.eq('store_id', S.profile.store_id);
      var payQ = sb.from('store_payments').select('*').eq('month', month);
      if (role !== 'platform_owner') payQ = payQ.eq('store_id', S.profile.store_id);
      var jobs = [storeQ, reqQ, payQ, sb.from('live7080_pricing_config').select('*').eq('id', 1).maybeSingle()];
      if (role === 'platform_owner') jobs.push(sb.from('songs_catalog').select('*').eq('is_custom', true).limit(1000));
      var res = await Promise.all(jobs);
      var firstErr = null; res.forEach(function (x) { if (x && x.error && !firstErr) firstErr = x.error; });
      if (firstErr) { console.warn('[live7080] load:', firstErr.message); if (/does not exist|schema cache|Could not find the table/i.test(firstErr.message)) S.dbNotReady = true; toast('일부 데이터를 불러오지 못했습니다: ' + esc(firstErr.message)); }
      S.stores = res[0].data || []; S.requests = res[1].data || []; S.payments = res[2].data || [];
      S.pricing = res[3].data || { basic_fee: 30000, pro_fee: 50000, setup_fee: 100000, setup_monthly_fee: 20000 };
      S.catalogExtra = (res[4] && res[4].data) ? res[4].data : [];
      S.catalogMeta = catalogMeta();
      S.ready = true; render();
    } catch (e) { console.error(e); S.ready = true; toast('불러오기 실패: ' + esc(e.message)); render(); }
  }
  async function supaLoadPublic(slug) {
    var sb = S.supa;
    try {
      var rs = await sb.from('stores').select('*').eq('slug', slug).maybeSingle();
      if (rs.error || !rs.data) return false;
      var store = rs.data;
      var rq = await sb.from('song_requests').select('*').eq('store_id', store.id).order('sort_no', { ascending: true }).limit(1000);
      S.stores = [store]; S.requests = rq.data || []; S.payments = []; S.pricing = {};
      return true;
    } catch (e) { console.warn('[live7080] public load', e); return false; }
  }

  /* ───────────────────────────── 데이터 변경 op ───────────────────────────── */
  async function opUpdateStore(id, patch) {
    if (S.mode === 'demo') {
      var st = storeById(id); if (!st) return false;
      Object.keys(patch).forEach(function (k) { st[k] = patch[k]; });
      persistDemo(); return true;
    }
    var r = await S.supa.from('stores').update(patch).eq('id', id);
    if (r.error) { toast('저장 실패: ' + esc(r.error.message)); return false; }
    await reloadSupa(); return true;
  }
  async function opSavePricing(patch) {
    if (S.mode === 'demo') {
      var old = S.pricing || {};
      // 요금제 금액을 바꾸면, 그 요금제를 쓰는 매장의 이용료도 함께 바뀐다(직접 수정한 매장은 유지).
      (S.stores || []).forEach(function (s) {
        if (s.plan === 'basic' && Number(s.monthly_fee) === Number(old.basic_fee != null ? old.basic_fee : 30000)) s.monthly_fee = patch.basic_fee;
        if (s.plan === 'pro' && Number(s.monthly_fee) === Number(old.pro_fee != null ? old.pro_fee : 50000)) s.monthly_fee = patch.pro_fee;
        if (s.plan === 'setup') {
          if (Number(s.monthly_fee) === Number(old.setup_monthly_fee != null ? old.setup_monthly_fee : 20000)) s.monthly_fee = patch.setup_monthly_fee;
          if (Number(s.setup_fee) === Number(old.setup_fee != null ? old.setup_fee : 100000)) s.setup_fee = patch.setup_fee;
        }
      });
      S.pricing = Object.assign({}, old, patch); S.demoState.pricing = S.pricing; persistDemo(); render(); toast('요금 설정을 저장했어요.'); return true;
    }
    var r = await S.supa.from('live7080_pricing_config').update(patch).eq('id', 1);
    if (r.error) { toast('저장 실패: ' + esc(r.error.message)); return false; }
    await reloadSupa(); toast('요금 설정을 저장했어요.'); return true;
  }
  async function opSetPayment(storeId, month, status, actor) {
    var store = storeById(storeId) || {};
    var cur = paymentOf(storeId, month);
    var patch = { status: status };
    if (status === 'requested') { patch.requested_at = nowIso(); patch.requested_by = actor || store.name || ''; patch.confirmed_at = null; patch.confirmed_by = null; }
    if (status === 'paid') { patch.confirmed_at = nowIso(); patch.confirmed_by = actor || '본사 관리자'; }
    if (status === 'unpaid') { patch.requested_at = null; patch.requested_by = null; patch.confirmed_at = null; patch.confirmed_by = null; }
    if (S.mode === 'demo') {
      var row = null;
      for (var i = 0; i < S.payments.length; i++) if (String(S.payments[i].store_id) === String(storeId) && S.payments[i].month === month) row = S.payments[i];
      if (!row) { row = { id: uid('pay'), store_id: storeId, month: month, amount: Number(store.monthly_fee) || 0, status: 'unpaid' }; S.payments.push(row); }
      Object.assign(row, patch); if (!row.amount) row.amount = Number(store.monthly_fee) || 0;
      persistDemo(); render();
      toast(status === 'requested' ? '본사에 입금 확인을 요청했어요.' : status === 'paid' ? '입금 확정! 정산이 완료되었습니다.' : '미입금 상태로 되돌렸어요.');
      return true;
    }
    var up = await S.supa.from('store_payments').upsert(Object.assign({ store_id: storeId, month: month, amount: Number(store.monthly_fee) || 0 }, patch), { onConflict: 'store_id,month' });
    if (up.error) { toast('저장 실패: ' + esc(up.error.message)); return false; }
    await reloadSupa(); return true;
  }
  async function opInsertRequest(row) {
    if (S.mode === 'demo') { S.demoState.requests.push(row); persistDemo(); return { ok: true, row: row }; }
    var r2 = Object.assign({}, row); delete r2.id;
    var r = await S.supa.from('song_requests').insert(r2).select().single();
    if (r.error) return { ok: false, error: r.error.message || String(r.error) };
    await reloadSupa();
    return { ok: true, row: r.data };
  }
  async function opUpdateRequest(req, patch) {
    if (S.mode === 'demo') { Object.assign(req, patch); persistDemo(); return true; }
    var r = await S.supa.from('song_requests').update(patch).eq('id', req.id);
    if (r.error) { toast('저장 실패: ' + esc(r.error.message)); return false; }
    return true;
  }
  async function opDeleteRequest(req) {
    if (S.mode === 'demo') { S.demoState.requests = S.demoState.requests.filter(function (x) { return x.id !== req.id; }); S.requests = S.demoState.requests; persistDemo(); return true; }
    var r = await S.supa.from('song_requests').delete().eq('id', req.id);
    if (r.error) { toast('삭제 실패: ' + esc(r.error.message)); return false; }
    return true;
  }

  /* ───────────────────────────── 라우팅·부트 ───────────────────────────── */
  function applyDemoQuery() {
    var d = query('demo');
    try {
      if (d === '1') localStorage.setItem(LS.FORCE_DEMO, '1');
      else if (d === '0') localStorage.removeItem(LS.FORCE_DEMO);
    } catch (e) { }
    if (d === '1' || d === '0') {
      try {
        var u = new URL(location.href); u.searchParams.delete('demo');
        history.replaceState(history.state, '', u.pathname + (u.search ? u.search : '') + u.hash);
      } catch (e) { }
    }
  }
  function guestUrl(slug, table) {
    var u = baseUrl() + '?store=' + encodeURIComponent(storeParamOf(slug));
    if (table) u += '&table=' + encodeURIComponent(table);
    if (S.demoForced) u += '&demo=1';
    return u;
  }
  function boardUrl(slug) {
    var u = baseUrl() + '?mode=board&store=' + encodeURIComponent(slug);
    if (S.demoForced) u += '&demo=1';
    return u;
  }
  function guestId() {
    try {
      var g = localStorage.getItem(LS.GUEST_ID); if (g) return g;
      g = 'g_' + Math.random().toString(36).slice(2, 10); localStorage.setItem(LS.GUEST_ID, g); return g;
    } catch (e) { return 'g_local'; }
  }
  function newGuestState(slug, table) {
    // kind: 0 한국 · 3 팝송 · 9 찬송가 (실시간 ELF-919 검색에서만 사용)
    return { slug: slug, table: table ? String(table) : '', guestId: guestId(), field: 'title', q: '', results: null, kind: '0', loading: false, live: false, hasNext: false, page: 1, error: '', moreLoading: false, seq: 0 };
  }

  async function boot() {
    S.month = monthOf(new Date());
    applyDemoQuery();
    var cfg = readCfg();
    S.supaCfg = cfg;
    S.mode = cfg ? 'supa' : 'demo';
    S.demoForced = !!cfg && query('demo') === '1';
    if (cfg && !S.demoForced && query('demo') === '1') S.demoForced = true;

    var mode = query('mode');
    if (mode === 'board') {
      S.view = 'board'; S.boardSlug = resolveStoreSlug(query('store') || 'jones');
      if (S.mode === 'demo') refreshDemo(); else await initSupaPublicOnly();
      S.ready = true; render(); startBoardTicker(); return;
    }
    if (query('store') && mode !== 'board') {
      S.view = 'guest'; S.guestSlug = resolveStoreSlug(query('store')); S.guestTable = query('table') || '';
      S.guestPane = 'sing'; S.guestVault = null; S.guestVaultErr = ''; S.guestWelcome = '';
      if (S.mode === 'demo') { refreshDemo(); S.guestStore = storeBySlug(S.guestSlug); }
      else { await initSupaPublicOnly(); await supaLoadPublic(S.guestSlug); S.guestStore = storeBySlug(S.guestSlug); }
      S.guest = newGuestState(S.guestSlug, S.guestTable);
      S.ready = true; render(); startPoll(); return;
    }
    if (S.mode === 'supa') { await initSupa(); return; }
    refreshDemo();
    S.role = 'platform_owner'; S.storeId = null; S.tab = 'stores'; S.view = 'app';
    S.ready = true; render();
  }
  async function initSupaPublicOnly() {
    try {
      await ensureSupabaseLib();
      S.supa = window.supabase.createClient(S.supaCfg.url, S.supaCfg.anonKey);
    } catch (e) { S.fatal = e.message; }
  }

  /* ═════════════════════════ 뒤로가기 내비게이션 (히스토리 스택) ═════════════════════════
   * - 탭 전환·역할 전환·시트 열기/닫기마다 history.pushState로 화면 상태를 쌓고,
   *   브라우저/안드로이드 뒤로가기(popstate) · 헤더 [← 이전] · Esc · Ctrl+B 로 돌아옵니다.
   * - Backspace는 삭제 키이므로 뒤로가기 단축키로 쓰지 않습니다.
   * - 무대 전광판(?mode=board)·로그인 화면은 내비게이션 대상에서 제외합니다. */
  var NAV = {
    on: false, bootId: 'l70' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    depth: 0, sig: '', stack: [], applying: false, ignorePop: 0, replaceNext: false, pushNext: false
  };
  function navCanTrack() {
    if (!S.ready) return false;
    if (S.view === 'board') return false;
    if (S.mode === 'supa' && !S.profile) return false;
    return true;
  }
  function navView() {
    if (S.view === 'guest') return { view: 'guest', guestSlug: S.guestSlug || 'jones', guestTable: S.guestTable || '', pane: S.guestPane === 'vault' ? 'vault' : 'sing', vault: (S.guestPane === 'vault' && S.guestVault) ? S.guestVault : null, sheet: S.sheetKey ? navClone(S.sheetKey) : null };
    return { view: 'app', role: S.role, storeId: S.storeId || null, tab: S.tab, consoleAsPlatform: !!S.consoleAsPlatform, mb: (S.role === 'store_owner' && S.mb) ? { view: (S.mb && S.mb.view) || 'admin' } : null, sheet: S.sheetKey ? navClone(S.sheetKey) : null };
  }
  function navSnap() { var v = navView(); return { sig: JSON.stringify(v), view: v }; }
  function navUrlFor(v) { return (v && v.view === 'guest') ? guestUrl(v.guestSlug, v.guestTable) : baseUrl(); }
  function navState(snap) { return { __liveNav: true, boot: NAV.bootId, depth: NAV.depth, sig: snap.sig, view: snap.view }; }
  function navCanBack() { return NAV.on && (NAV.depth > 0 || !!S.sheetKey || sheetOpenNow()); }
  function navBackBtnHtml() {
    var hide = navCanBack() ? '' : ' hidden';
    return '<button class="navback" type="button" data-act="nav-back" aria-label="이전 화면으로 돌아가기" title="이전 화면 (Esc / Ctrl+B)"' + hide + '><span class="nb-a" aria-hidden="true">←</span><span>이전</span></button>';
  }
  /* 헤더 맨 윗줄 왼쪽에 [← 이전] 을 두어, 역할 버튼이 긴 모바일 390px에서도 브랜드가 찌그러지지 않게 함 */
  function navBackRowHtml() {
    var hide = navCanBack() ? '' : ' hidden';
    return '<div class="hd-back" data-nav-row' + hide + '>' + navBackBtnHtml() + '</div>';
  }
  function navUpdateBackBtn() {
    var show = navCanBack();
    var i, list = document.querySelectorAll('[data-act="nav-back"]');
    for (i = 0; i < list.length; i++) list[i].hidden = !show;
    var rows = document.querySelectorAll('[data-nav-row]');
    for (i = 0; i < rows.length; i++) rows[i].hidden = !show;
    var hds = document.querySelectorAll('header.hd');
    for (i = 0; i < hds.length; i++) { if (show) hds[i].classList.add('has-back'); else hds[i].classList.remove('has-back'); }
  }
  function navDisable() {
    if (NAV.on || NAV.depth) { NAV.on = false; NAV.depth = 0; NAV.sig = ''; NAV.stack = []; NAV.ignorePop = 0; }
    try { history.replaceState({ __liveNav: true, boot: NAV.bootId, depth: 0, sig: 'login', view: null }, ''); } catch (e) { }
    navUpdateBackBtn();
  }
  function navEnsureInit() {
    if (NAV.on || !navCanTrack()) return;
    NAV.on = true; NAV.depth = 0; NAV.stack = []; NAV.ignorePop = 0;
    var snap = navSnap();
    NAV.sig = snap.sig; NAV.stack[0] = snap;
    try { history.replaceState(navState(snap), '', navUrlFor(snap.view)); } catch (e) { }
    navUpdateBackBtn();
  }
  function navResetBase() {
    if (!navCanTrack()) return;
    NAV.on = true; NAV.depth = 0; NAV.stack = []; NAV.ignorePop = 0;
    var snap = navSnap();
    NAV.sig = snap.sig; NAV.stack[0] = snap;
    try { history.replaceState(navState(snap), '', navUrlFor(snap.view)); } catch (e) { }
    navUpdateBackBtn();
  }
  function navSyncAfterRender() {
    if (!navCanTrack()) { navDisable(); return; }
    if (!NAV.on) { navEnsureInit(); return; }
    if (NAV.applying) return;
    var snap = navSnap();
    if (snap.sig === NAV.sig) { NAV.pushNext = false; NAV.replaceNext = false; navUpdateBackBtn(); return; }
    if (NAV.replaceNext) {
      NAV.replaceNext = false; NAV.pushNext = false;
      NAV.sig = snap.sig; NAV.stack.length = NAV.depth; NAV.stack[NAV.depth] = snap;
      try { history.replaceState(navState(snap), '', navUrlFor(snap.view)); } catch (e) { }
      navUpdateBackBtn(); return;
    }
    var forcePush = NAV.pushNext; NAV.pushNext = false;
    if (!forcePush) {
      for (var i = NAV.depth - 1; i >= 0; i--) {
        if (NAV.stack[i] && NAV.stack[i].sig === snap.sig) {
          var delta = NAV.depth - i;
          NAV.depth = i; NAV.sig = snap.sig; NAV.stack.length = i + 1; NAV.stack[i] = snap;
          NAV.ignorePop += 1;
          try { history.go(-delta); } catch (e) { NAV.ignorePop -= 1; }
          navUpdateBackBtn(); return;
        }
      }
    }
    NAV.depth += 1; NAV.sig = snap.sig;
    NAV.stack.length = NAV.depth; NAV.stack[NAV.depth] = snap;
    try { history.pushState(navState(snap), '', navUrlFor(snap.view)); } catch (e) { }
    navUpdateBackBtn();
  }
  /* 주소·상태만 현재 항목에서 교체 (손님 테이블 선택처럼 히스토리를 새로 쌓지 않는 변화) */
  function navReplaceCurrent() {
    if (!NAV.on || NAV.applying) return;
    var snap = navSnap();
    NAV.sig = snap.sig; NAV.stack.length = NAV.depth; NAV.stack[NAV.depth] = snap;
    try { history.replaceState(navState(snap), '', navUrlFor(snap.view)); } catch (e) { }
    navUpdateBackBtn();
  }
  function navBack(fallback) {
    if (NAV.on && NAV.depth > 0) { try { history.back(); return true; } catch (e) { } }
    if (typeof fallback === 'function') fallback();
    return false;
  }
  function restoreSheet(key) {
    if (!key || !key.t) return;
    if (key.t === 'role') { if (S.mode === 'demo') openRoleSheet(); return; }
    if (key.t === 'storeEdit') { openStoreEditSheet(key.id); return; }
    if (key.t === 'storeAdd') { openStoreAddSheet(); return; }
    if (key.t === 'catalogAdd') { openCatalogAddSheet(); return; }
    if (key.t === 'encore') { openEncoreSheet(key.from || 'none'); return; }
    if (key.t === 'guest') { openGuestSheet(key.song || null); return; }
    if (key.t === 'mbMember') { openMbMemberSheet(key.id); return; }
    if (key.t === 'mbAddMember') { openMbAddSheet(); return; }
    if (key.t === 'mbBatch') { if (MB_BATCH) drawMbBatchSheet(); return; }
  }
  function navApplyView(v) {
    if (!v) return;
    NAV.applying = true;
    try {
      closeSheet(true);
      S.guestDraft = null; S.encoreDraft = null;
      if (v.view === 'guest') {
        S.view = 'guest'; S.guestSlug = v.guestSlug || 'jones'; S.guestTable = v.guestTable || '';
        S.guestStore = storeBySlug(S.guestSlug);
        if (!S.guest || S.guest.slug !== S.guestSlug) S.guest = newGuestState(S.guestSlug, S.guestTable);
        else S.guest.table = S.guestTable;
        mbStopPlayback();
        S.guestPane = v.pane === 'vault' ? 'vault' : 'sing';
        S.guestVault = S.guestPane === 'vault' ? (v.vault || null) : null;
        S.guestVaultErr = ''; S.guestWelcome = ''; S.mb = null;
        S.scrollReset = true;
        render();
        if (v.sheet) restoreSheet(v.sheet);
        startPoll();
      } else {
        S.view = 'app';
        var role = v.role || 'platform_owner';
        if (S.mode === 'supa' && S.profile && S.profile.role) role = S.profile.role;
        S.role = role; S.storeId = v.storeId || null; S.consoleAsPlatform = !!v.consoleAsPlatform;
        var tabs = TABS[role] || [];
        S.tab = tabs.some(function (t) { return t.id === v.tab; }) ? v.tab : (tabs[0] ? tabs[0].id : 'stores');
        S.guest = null; S.guestStore = null;
        mbStopPlayback();
        S.mb = (role === 'store_owner' && v.mb && v.mb.view) ? { view: v.mb.view } : null;
        S.mbForm = ''; S.mbResetArmed = false; S.guestPane = 'sing'; S.guestVault = null; S.guestVaultErr = ''; S.guestWelcome = '';
        if (S.mode === 'demo' && S.role !== 'platform_owner') refreshDemo();
        S.scrollReset = true;
        render();
        if (v.sheet) restoreSheet(v.sheet);
      }
    } finally { NAV.applying = false; navUpdateBackBtn(); }
  }
  function navIsEditing(el) {
    if (!el) return false;
    var tag = String(el.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
  }

  /* ───────────────────────────── 렌더: 공통 조각 ───────────────────────────── */
  function demoBarHtml() {
    if (S.mode !== 'demo') return '';
    var btn = S.demoForced
      ? '<button class="demo-exit" type="button" data-act="exit-demo">실제 로그인 모드로 돌아가기</button>'
      : '<button class="demo-exit" type="button" data-act="demo-reset">데모 초기화</button>';
    return '<div class="demo-bar" id="demoBar" role="region" aria-label="체험(데모) 모드 안내"><div class="demo-bar-in">' +
      '<span class="demo-bar-t">🧪 <b>체험(데모) 모드</b> · 실제 DB에는 저장되지 않아요</span>' + btn + '</div></div>';
  }
  function roleButtonText() {
    var store = currentStore();
    if (S.view === 'guest') return '손님' + (S.guest && S.guest.table ? ' · ' + S.guest.table + '번 테이블' : '');
    var base = S.role === 'platform_owner' ? '본사 관리자' : S.role === 'store_owner' ? '사장님' : S.role === 'staff' ? '마스터' : '손님';
    if (S.role === 'staff' && S.consoleAsPlatform) base = '본사 관리자(콘솔)';
    return base + (store ? ' · ' + store.name : '');
  }
  function headerHtml(sub) {
    return '<header class="hd' + (navCanBack() ? ' has-back' : '') + '">' + navBackRowHtml() + '<div class="hd-in">' +
      '<div class="brand"><span class="logo">7080</span><span class="bt">라이브7080</span>' + (S.mode === 'demo' ? '<span class="demo-pill">데모</span>' : '') + '</div>' +
      '<div class="hd-r"><button class="role-btn" type="button" data-act="role-open" aria-label="역할 바꾸기"><span>' + esc(roleButtonText()) + '</span>' +
      '<svg class="chev-d" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button></div>' +
      '</div>' + (sub ? '<div class="hd-sub">' + sub + '</div>' : '') + '</header>';
  }
  function navHtml() {
    var tabs = TABS[S.view === 'guest' ? 'guest' : S.role] || [];
    if (!tabs.length || tabs.length === 1 && S.role === 'staff') return '';
    return '<nav class="nav" role="tablist" aria-label="주요 메뉴"><div class="nav-in">' + tabs.map(function (t) {
      return '<button class="tab" type="button" role="tab" data-act="tab" data-tab="' + t.id + '" aria-selected="' + (S.tab === t.id ? 'true' : 'false') + '" aria-label="' + t.label + '"><span class="ticon" aria-hidden="true">' + t.icon + '</span>' + t.label + '</button>';
    }).join('') + '</div></nav>';
  }

  function render() {
    var app = $('app'); if (!app) return;
    if (S.view === 'board') { document.body.className = 'board-body'; renderBoard(app); navDisable(); return; }
    if (S.view === 'guest') { document.body.className = 'no-nav'; renderGuest(app); navSyncAfterRender(); return; }
    if (S.mode === 'supa' && !S.profile) { document.body.className = 'no-nav'; renderLogin(app); navDisable(); return; }
    if (!S.ready) { app.innerHTML = '<div class="splash">불러오는 중…</div>'; return; }
    var sy = window.scrollY || 0;
    if (S.scrollReset) { sy = 0; S.scrollReset = false; }
    document.body.className = (S.role === 'staff') ? 'no-nav' : '';
    var role = S.role;
    if (!TABS[role]) { role = 'platform_owner'; S.role = role; }
    if (!TABS[role].some(function (t) { return t.id === S.tab; })) S.tab = TABS[role][0].id;
    if (role !== 'store_owner') S.mb = null;
    var store = currentStore();
    if (role === 'store_owner' && S.mb && S.mb.view === 'qr') document.body.className = 'mb-qr-print';
    var sub = '';
    if (role === 'platform_owner') sub = '본사 관리자 — 입점 협력사 · 정산 · ELF-919 공통 곡 DB';
    else if (store) sub = (role === 'staff' ? '마스터(진행 콘솔)' : '사장님') + ' · ' + esc(store.name) + (store.status !== 'active' ? ' · <b style="color:var(--red)">⏸ 일시 정지됨(본사)</b>' : '') + (S.mb ? ' · 🎊 멤버십 현황판' : '');
    var content = '';
    if (role === 'platform_owner') content = platformScreen();
    else content = storeScreen(store);
    app.innerHTML = demoBarHtml() + headerHtml(sub) + '<main class="wrap" id="main">' + content + '</main>' + navHtml();
    try { window.scrollTo(0, sy); } catch (e) { }
    S._rendered = true;
    bindMainInputs();
    navSyncAfterRender();
  }

  function renderLogin(app) {
    var err = S.loginError ? '<div class="err">' + esc(S.loginError) + '</div>' : '';
    var fatal = S.fatal ? '<div class="err">' + esc(S.fatal) + '</div>' : '';
    var dbNote = S.dbNotReady ? '<div class="hintbox warn"><b>DB 초기화(schema.sql) 실행 필요</b><br>Supabase SQL Editor에서 <b>supabase/schema.sql</b> 전체를 실행한 뒤 새로고침해 주세요.</div>' : '';
    app.innerHTML = '<div class="center-wrap"><div class="center-card">' +
      '<div class="logo big">7080</div><h1>라이브7080</h1><p class="ps">음악신청 관리 플랫폼 — 이메일과 비밀번호로 로그인하세요.</p>' +
      err + fatal + dbNote +
      '<label class="fld"><span>이메일</span><input id="f-email" type="email" autocomplete="username" placeholder="name@example.com"></label>' +
      '<label class="fld"><span>비밀번호</span><input id="f-pass" type="password" autocomplete="current-password" placeholder="비밀번호"></label>' +
      '<button class="btn wide lg" type="button" data-act="login-submit">로그인</button>' +
      '<button class="linkbtn" type="button" data-act="supa-demo">체험(데모) 모드로 둘러보기 →</button>' +
      '<p class="foot">본사·매장 계정은 Supabase <b>profiles</b> 테이블에서 발급합니다.<br>매장별 데이터는 RLS(store_id)로 완전히 분리됩니다.</p>' +
      '</div></div>';
  }

  /* ══════════════════════════ 본사 관리자 화면 ══════════════════════════ */
  function platformScreen() {
    if (S.tab === 'billing') return platformBillingHtml();
    if (S.tab === 'catalog') return platformCatalogHtml();
    return platformStoresHtml();
  }
  function platformStoresHtml() {
    var stores = S.stores;
    var active = stores.filter(function (s) { return s.status === 'active'; });
    var paused = stores.filter(function (s) { return s.status !== 'active'; });
    var expected = active.reduce(function (a, s) { return a + (Number(s.monthly_fee) || 0); }, 0);
    return '<div class="pt">입점 협력사 관리</div>' +
      '<p class="ps">1호점 <b>존스뮤직라이브카페</b> · 체험용 A/B 7080. <b>일시 정지</b>하면 그 매장 손님 QR 신청이 즉시 차단됩니다.</p>' +
      '<div class="card"><div class="hero-lbl">월 예상 매출 합계 (활성 매장 ' + active.length + '곳)</div>' +
      '<div class="hero-num" id="monthlyTotal">' + money(expected) + '</div>' +
      '<div class="hero-row"><div><span class="q">전체 매장</span><b>' + stores.length + '곳</b></div><div><span class="q">영업 중</span><b>' + active.length + '곳</b></div><div><span class="q">일시 정지</span><b>' + paused.length + '곳</b></div></div></div>' +
      '<button class="btn plus" type="button" data-act="store-add">＋ 입점 협력사 추가</button>' +
      (stores.length ? stores.map(platformStoreCard).join('') : '<div class="empty">아직 등록된 협력사가 없어요.</div>') +
      '<p class="foot">일시 정지된 매장은 손님 화면에서 “지금은 신청을 받을 수 없어요” 안내와 함께 신청 버튼이 잠깁니다.</p>';
  }
  function platformStoreCard(s) {
    var active = s.status === 'active';
    return '<div class="pcard" data-store-card="' + esc(s.slug) + '">' +
      '<div class="pc-top"><span class="pc-name">' + esc(s.name) + '</span>' +
      '<span class="badge ' + (active ? 'b-active' : 'b-pause') + '">' + (active ? '영업 중' : '일시 정지') + '</span>' +
      '<span class="tag t-fill">' + esc(PLAN_LABEL[s.plan] || s.plan) + '</span></div>' +
      '<div class="pc-sub">주소 <b>' + esc(s.slug) + '</b> · 테이블 ' + (s.table_count || 15) + '개 · 공평 순번 ' + (s.fair_mode ? 'ON' : 'OFF') + ' · 테이블당 최대 대기 ' + maxPending(s) + '곡 · 노래비 ' + priceSettingsOf(s).bundle_songs + '곡 ' + money(priceSettingsOf(s).bundle_price) + '</div>' +
      '<div class="pc-bot"><span class="pc-amt">월 이용료 <b>' + money(s.monthly_fee) + '</b>' + (Number(s.setup_fee) ? ' <span class="cnt">· 초기 셋업비 ' + money(s.setup_fee) + '</span>' : '') + '</span>' +
      '<button class="btn sm ' + (active ? 'ghost' : 'primary') + '" type="button" data-act="store-toggle" data-id="' + esc(s.id) + '">' + (active ? '⏸ 일시 정지' : '▶ 다시 활성') + '</button>' +
      '<button class="btn sm ghost" type="button" data-act="store-edit" data-id="' + esc(s.id) + '">요금·요금제</button>' +
      '<button class="btn sm boardbtn" type="button" data-act="store-console" data-id="' + esc(s.id) + '">🎛 콘솔 열기</button>' +
      '</div></div>';
  }
  function platformBillingHtml() {
    var p = S.pricing || {};
    var stores = S.stores;
    var active = stores.filter(function (s) { return s.status === 'active'; });
    var expected = active.reduce(function (a, s) { return a + (Number(s.monthly_fee) || 0); }, 0);
    var paidCnt = stores.filter(function (s) { return paymentOf(s.id, S.month).status === 'paid'; }).length;
    var reqCnt = stores.filter(function (s) { return paymentOf(s.id, S.month).status === 'requested'; }).length;
    var unpaidCnt = stores.filter(function (s) { return paymentOf(s.id, S.month).status === 'unpaid'; }).length;
    var rows = stores.map(function (s) {
      var pay = paymentOf(s.id, S.month);
      var st = pay.status || 'unpaid';
      var sub = st === 'requested' ? '입금 확인 요청 · ' + fmtDT(pay.requested_at) + (pay.requested_by ? ' (' + esc(pay.requested_by) + ')' : '')
        : st === 'paid' ? '입금 확정 · ' + fmtDT(pay.confirmed_at) + ' (' + esc(pay.confirmed_by || '본사') + ')'
          : '아직 입금 확인 전';
      var btns = '';
      if (st === 'requested') btns = '<button class="btn sm primary" type="button" data-act="pay-confirm" data-id="' + esc(s.id) + '">입금 확정</button>';
      else if (st === 'unpaid') btns = '<button class="btn sm ghost" type="button" data-act="pay-confirm" data-id="' + esc(s.id) + '">직접 입금 확정</button>';
      else btns = '<button class="btn sm ghost" type="button" data-act="pay-revert" data-id="' + esc(s.id) + '">확정 되돌리기</button>';
      return '<div class="pcard" data-pay-card="' + esc(s.slug) + '"><div class="pc-top"><span class="pc-name">' + esc(s.name) + '</span>' +
        '<span class="badge b-' + st + '">' + PAY_STATUS_LABEL[st] + '</span></div>' +
        '<div class="pc-sub">' + fmtMonth(S.month) + ' 이용료 · ' + sub + '</div>' +
        '<div class="pc-bot"><span class="pc-amt"><b>' + money(pay.amount || s.monthly_fee) + '</b></span>' + btns + '</div></div>';
    }).join('');
    return '<div class="pt">정산 · 요금</div><p class="ps">미입금 → 확인 요청(사장님) → 입금 확정(본사) 3단계. PG 없이 계좌이체로 정산합니다.</p>' +
      '<div class="card"><div class="hero-lbl">' + fmtMonth(S.month) + ' 월 예상 매출 합계</div><div class="hero-num" id="monthlyTotal">' + money(expected) + '</div>' +
      '<div class="hero-row"><div><span class="q">입금 확정</span><b>' + paidCnt + '곳</b></div><div><span class="q">확인 요청</span><b>' + reqCnt + '곳</b></div><div><span class="q">미입금</span><b>' + unpaidCnt + '곳</b></div></div></div>' +
      '<div class="card"><div class="ct">월 요금제 설정 <span class="cnt">수정 후 [요금 설정 저장]</span></div>' +
      '<div class="fld-row"><label class="fld"><span>월 정액제 베이직</span><input id="p-basic" type="number" inputmode="numeric" value="' + (p.basic_fee != null ? p.basic_fee : 30000) + '"></label>' +
      '<label class="fld"><span>월 정액제 프로</span><input id="p-pro" type="number" inputmode="numeric" value="' + (p.pro_fee != null ? p.pro_fee : 50000) + '"></label></div>' +
      '<div class="fld-row"><label class="fld"><span>초기 셋업비 (1회)</span><input id="p-setup" type="number" inputmode="numeric" value="' + (p.setup_fee != null ? p.setup_fee : 100000) + '"></label>' +
      '<label class="fld"><span>셋업제 월 관리비</span><input id="p-setupm" type="number" inputmode="numeric" value="' + (p.setup_monthly_fee != null ? p.setup_monthly_fee : 20000) + '"></label></div>' +
      '<div class="preview">베이직 월 <b>' + money(p.basic_fee != null ? p.basic_fee : 30000) + '</b> · 프로 월 <b>' + money(p.pro_fee != null ? p.pro_fee : 50000) + '</b><span class="cap">초기 셋업(QR 인쇄·매장 등록·교육) <b>' + money(p.setup_fee != null ? p.setup_fee : 100000) + '</b> + 월 <b>' + money(p.setup_monthly_fee != null ? p.setup_monthly_fee : 20000) + '</b></span></div>' +
      '<button class="btn wide" type="button" data-act="save-pricing">요금 설정 저장</button></div>' +
      '<div class="sec"><div class="sec-h"><h2>' + fmtMonth(S.month) + ' 입금 현황</h2><span class="cnt">' + stores.length + '개 매장</span></div>' + rows + '</div>';
  }
  function catResultHtml(s) {
    return '<div class="res"><span class="res-no">' + esc(s.elf_no) + '</span><span class="res-main"><span class="res-title">' + esc(s.title) + '</span>' +
      '<span class="res-artist">' + esc(s.artist) + ' · ' + esc(s.genre || s.kind || '') + ' · ' + esc(s.update_ver || '기본') + '</span></span>' +
      '<span class="res-go">' + esc(s.kind || '한국') + '</span></div>';
  }
  function platformCatalogHtml() {
    var meta = catalogMeta(), total = catalog().length;
    return '<div class="pt">ELF-919 공통 곡 DB</div><p class="ps">전국 7080 표준 <b>ELF-919(엘프 반주기 E-919)</b> 수록곡 — 입점한 모든 매장이 같은 곡 DB를 씁니다.</p>' +
      '<div class="card"><div class="ct">ELF-919 수록곡 <span class="cnt" id="catCount">' + num(total) + '곡</span></div>' +
      '<div class="stats"><div class="stat"><span class="q">최신 버전</span><b id="catVersion">' + esc(meta.version) + '</b></div>' +
      '<div class="stat"><span class="q">마지막 동기화</span><b>' + esc(fmtDate(meta.synced_at)) + '</b></div>' +
      '<div class="stat"><span class="q">다음 주간 동기화</span><b id="catNext">' + esc(meta.next_sync) + '</b></div></div>' +
      '<div class="hintbox" style="margin-top:10px">🔄 <b>주 1회(매주 월요일 06:00) 신곡 자동 동기화</b> — 엘프 신곡(곡번호·곡명·가수·장르)을 증분 반영해 <b>입점 전 매장에 동시 최신화</b>합니다.</div>' +
      '<button class="btn wide" type="button" data-act="catalog-sync">🔄 지금 신곡 동기화</button></div>' +
      '<button class="btn plus" type="button" data-act="catalog-add-open">＋ 수록곡 수동 추가</button>' +
      '<div class="card"><div class="ct">수록곡 검색 <span class="cnt">곡명 · 가수 · ELF 번호</span></div>' +
      '<div class="fld"><input id="catSearch" type="search" placeholder="예: 이문세 / 가로수 / 235" autocomplete="off"></div>' +
      '<div id="catResults" class="reslist">' + defaultCatResults() + '</div></div>';
  }
  function defaultCatResults() {
    var cat = catalog(), out = [];
    for (var i = 0; i < cat.length && i < 15; i++) out.push(catResultHtml(cat[i]));
    return '<div class="fld-note" style="margin-bottom:4px">ELF-919 수록곡 ' + num(cat.length) + '곡 중 처음 15곡 — 검색어를 입력하면 바로 찾아요.</div>' + out.join('');
  }
  function bindMainInputs() {
    var ms = $('mbSearch');
    if (ms) ms.addEventListener('input', function () { S.mbSearch = ms.value || ''; mbRefreshList(); });
    var cs = $('catSearch');
    if (cs) cs.addEventListener('input', function () {
      var q = cs.value.trim(); var box = $('catResults'); if (!box) return;
      if (!q) { box.innerHTML = defaultCatResults(); return; }
      var res = searchCatalog(q, 'title', 50);
      if (!res.length) res = searchCatalog(q, 'artist', 50);
      if (!res.length) res = searchCatalog(q, 'no', 50);
      box.innerHTML = res.length ? '<div class="fld-note" style="margin-bottom:4px">' + res.length + '곡 찾음</div>' + res.slice(0, 50).map(catResultHtml).join('')
        : '<div class="empty sm">‘' + esc(q) + '’ 검색 결과가 없어요. 수동 추가로 등록할 수 있어요.</div>';
    });
  }

  /* ══════════════════════════ 협력사 매장 화면 ══════════════════════════ */
  function storeScreen(store) {
    if (!store) return '<div class="empty">매장 정보를 찾을 수 없어요. 역할을 다시 선택해 주세요.</div>';
    if (S.role === 'store_owner' && S.mb) return mbScreen(store);
    if (S.role === 'staff' || S.tab === 'master') return masterHtml(store);
    if (S.tab === 'stats') return statsHtml(store);
    if (S.tab === 'settle') return settleHtml(store);
    if (S.tab === 'qr') return qrHtml(store);
    if (S.tab === 'billing') return storeBillingHtml(store);
    if (S.tab === 'settings') return settingsHtml(store);
    return masterHtml(store);
  }

  /* ── 마스터 콘솔 (통합 NOW / NEXT / 대기 / 🔥 앵콜 / 📺 전광판) ── */
  function masterHtml(store) {
    var singing = requestsOf(store.id).filter(function (r) { return r.status === 'singing'; })[0] || null;
    var ordered = orderedWaiting(store.id);
    var next = ordered[0] || null, rest = ordered.slice(1);
    var isOwner = S.role === 'store_owner';
    var nowHtml;
    if (singing) {
      nowHtml = '<div class="now-lbl"><span class="dot"></span>NOW · 지금 부르는 분</div>' +
        '<div class="now-top"><span class="tag">테이블 ' + esc(singing.table_no) + '</span><span class="tag">' + esc(singing.nickname || '손님') + '</span>' +
        (singing.is_encore ? '<span class="tag t-encore">🔥 ENCORE</span>' : '') + '<span class="tag">키 ' + keyLabel(singing.key_shift) + '</span></div>' +
        '<div class="now-no elfno" id="nowElfNo">' + (singing.elf_no ? esc(singing.elf_no) : '직접곡') + '</div>' +
        '<div class="now-title" id="nowTitle">' + esc(singing.title) + '</div><div class="now-artist">' + esc(singing.artist || '가수 미상') + '</div>' +
        (singing.memo ? '<div class="now-memo">“' + esc(singing.memo) + '”</div>' : '') +
        '<div class="now-acts"><button class="btn done" type="button" data-act="done-next" data-id="' + esc(singing.id) + '">✅ 완료 · 다음 곡!</button>' +
        '<button class="btn encore" type="button" data-act="encore-open" data-from="now">🔥 앵콜</button></div>';
    } else {
      nowHtml = '<div class="now-lbl"><span class="dot" style="background:#94A3B8;box-shadow:none"></span>NOW · 지금 부르는 분</div>' +
        '<div class="now-no is-empty elfno" id="nowElfNo">대기 중</div>' +
        '<div class="now-empty">지금 부르는 곡이 없어요. ' + (next ? '아래 <b>NEXT</b>에서 <b>무대로 올리기</b>를 누르면 이 자리에 ELF-919 곡번호가 크게 떠요.' : '손님이 노래를 신청하면 이 자리에 <b>ELF-919 곡번호</b>가 크게 떠요.') + '</div>' +
        '<div class="now-acts"><button class="btn encore" type="button" data-act="encore-open" data-from="none">🔥 앵콜 추가</button></div>';
    }
    var nextHtml = next ?
      '<div class="next-lbl">⏭ NEXT · 다음 차례 <span class="readyhint">— 준비해 주세요!</span></div>' +
      '<div class="next-main"><span class="next-pos">1</span><div class="next-body"><div class="next-title">' + esc(next.title) + '</div>' +
      '<div class="next-sub">테이블 ' + esc(next.table_no) + ' · ' + esc(next.nickname || '손님') + ' · ' + esc(next.artist || '') + (next.is_encore ? ' · 🔥 ENCORE' : '') + '</div></div>' +
      '<span class="next-no elfno" id="nextElfNo">' + (next.elf_no ? esc(next.elf_no) : '—') + '</span></div>' +
      '<div class="next-acts"><button class="btn primary grow" type="button" data-act="queue-start" data-id="' + esc(next.id) + '">🎤 무대로 올리기</button>' +
      '<button class="btn ghost" type="button" data-act="queue-skip" data-id="' + esc(next.id) + '">건너뛰기</button></div>'
      : '<div class="next-lbl">⏭ NEXT · 다음 차례</div><div class="next-empty" style="font-size:13px;color:var(--quiet);margin-top:6px">대기 중인 곡이 없어요. 손님 신청을 기다립니다.</div>';
    var listHtml = rest.length ? rest.map(function (r, i) {
      return '<div class="qrow" data-qid="' + esc(r.id) + '"><span class="q-pos">' + (i + 2) + '</span>' +
        '<div class="q-main"><div class="q-t">' + esc(r.title) + (r.is_encore ? ' <span class="encore-flag">🔥 ENCORE</span>' : '') + '</div>' +
        '<div class="q-s">테이블 ' + esc(r.table_no) + ' · ' + esc(r.nickname || '손님') + ' · ' + esc(r.artist || '') + ' · 키 ' + keyLabel(r.key_shift) + '</div></div>' +
        '<span class="q-no elfno">' + (r.elf_no ? esc(r.elf_no) : '—') + '</span>' +
        '<div class="q-acts"><button class="iconbtn" type="button" data-act="queue-up" data-id="' + esc(r.id) + '" aria-label="한 칸 위로">▲</button>' +
        '<button class="iconbtn" type="button" data-act="queue-down" data-id="' + esc(r.id) + '" aria-label="한 칸 아래로"' + (i === rest.length - 1 ? ' disabled' : '') + '>▼</button>' +
        '<button class="iconbtn" type="button" data-act="queue-skip" data-id="' + esc(r.id) + '" aria-label="건너뛰기">⏭</button>' +
        '<button class="iconbtn danger" type="button" data-act="queue-delete" data-id="' + esc(r.id) + '" aria-label="삭제">✕</button></div></div>';
    }).join('') : '<div class="empty sm" style="margin-top:8px">다음 차례 이후 대기 곡이 없어요.</div>';

    var fairCard = '<div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:10px">' +
      '<div style="flex:1;min-width:0"><b style="font-size:14px">⚖️ 공평 순번 (라운드로빈)</b><div class="fld-note" style="margin-top:2px">한 테이블이 몰아 신청해도 테이블끼리 번갈아 순서가 돌아가요.</div></div>' +
      '<button class="btn sm ' + (store.fair_mode ? 'primary' : 'ghost') + '" type="button" data-act="fair-toggle" aria-pressed="' + (store.fair_mode ? 'true' : 'false') + '">' + (store.fair_mode ? 'ON' : 'OFF') + '</button></div>';

    return '<div class="pt">' + (S.role === 'staff' ? (S.consoleAsPlatform ? '마스터 콘솔' : '마스터 · 진행 콘솔') : '진행 콘솔') + '</div>' +
      '<p class="ps">' + esc(store.name) + ' · 대기 ' + ordered.length + '곡 + 가창 중 ' + (singing ? 1 : 0) + '곡</p>' +
      (store.status !== 'active' ? '<div class="hintbox warn"><b>⏸ 본사가 일시 정지한 매장입니다.</b> 손님 신청은 차단되고, 이미 들어온 곡 진행은 계속 쓸 수 있어요.</div>' : '') +
      '<a class="btn boardbtn wide lg" id="openBoardBtn" href="' + esc(boardUrl(store.slug)) + '" target="_blank" rel="noopener">📺 전광판 열기 <span style="font-size:12px;font-weight:700;opacity:.8">(TV 16:9 새 창)</span></a>' +
      (isOwner ? '<button class="btn mb-entry wide lg" type="button" data-act="mb-open" id="mbEntryBtn">🎊 멤버십 · 단골 CRM 현황판 <span class="mb-entry-sub">(고객 명함 · 방문 기록 · 내 노래 보관함)</span></button>' : '') +
      '<div class="nowcard" id="nowCard">' + nowHtml + '</div>' +
      '<div class="nextcard" id="nextCard">' + nextHtml + '</div>' +
      fairCard +
      '<div class="sec"><div class="sec-h"><h2>대기 리스트</h2><span class="cnt">' + ordered.length + '곡 대기</span></div><div class="qlist" id="queueList">' + listHtml + '</div></div>' +
      '<button class="btn encore wide lg" type="button" style="margin-top:12px" data-act="encore-open" data-from="list">🔥 앵콜 즉시 추가 <span style="font-size:12px;font-weight:700;opacity:.85">(테이블 대기 제한 우회)</span></button>' +
      (isOwner ? '<p class="foot">사장님 메뉴: 멤버십(고객·명함·보관함) · 집계 · 정산 · QR · 이용료 · 설정은 아래 탭과 위 버튼에서.</p>' : '') +
      (S.role === 'staff' ? '<p class="foot">마스터 화면에는 정산·요금·매출·QR이 숨겨져 있습니다.</p>' : '');
  }

  /* ── 가창 횟수 집계·리포트 ── */
  function periodDone(store, period) {
    var now = new Date();
    var sod = startOfDay(now), sow = startOfWeek(now), mk = ym(now);
    return requestsOf(store.id).filter(function (r) {
      if (r.status !== 'done' || !r.done_at) return false;
      var d = new Date(r.done_at); if (isNaN(d)) return false;
      if (period === 'today') return ymd(d) === ymd(now);
      if (period === 'week') return d >= sow;
      if (period === 'month') return ym(d) === mk;
      return true;
    }).sort(function (a, b) { return new Date(a.done_at) - new Date(b.done_at); });
  }
  function statsHtml(store) {
    var period = S.statsPeriod || 'today';
    var done = periodDone(store, period);
    var total = done.length;
    var encore = done.filter(function (r) { return r.is_encore; }).length;
    var tableMap = {}, nickMap = {}, songMap = {}, hourMap = {};
    done.forEach(function (r) {
      var k = String(r.table_no); tableMap[k] = (tableMap[k] || 0) + 1;
      var n = (r.nickname || '').trim() || '익명'; nickMap[n] = (nickMap[n] || 0) + 1;
      var sk = r.title + '|' + (r.artist || ''); if (!songMap[sk]) songMap[sk] = { title: r.title, artist: r.artist || '', n: 0, elf_no: r.elf_no }; songMap[sk].n++;
      var h = new Date(r.done_at).getHours(); hourMap[h] = (hourMap[h] || 0) + 1;
    });
    function top(map, n) {
      return Object.keys(map).map(function (k) { return [k, map[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, n);
    }
    var tArr = top(tableMap, 50), nArr = top(nickMap, 50);
    var sArr = Object.keys(songMap).map(function (k) { return songMap[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 10);
    var hArr = top(hourMap, 1); var peak = hArr.length ? pad2(hArr[0][0]) + ':00~' + pad2((Number(hArr[0][0]) + 1) % 24) + ':00' : '—';
    var pLabel = period === 'today' ? '오늘' : period === 'week' ? '이번 주' : '이번 달';
    function rankRows(arr, fmt) {
      if (!arr.length) return '<div class="empty sm">아직 기록이 없어요.</div>';
      return '<div class="ranklist">' + arr.map(function (x, i) {
        return '<div class="rankrow"><span class="rank-i">' + (i + 1) + '</span><span class="rank-n">' + fmt(x, i, true) + '</span><span class="rank-v">' + fmt(x, i, false) + '</span></div>';
      }).join('') + '</div>';
    }
    return '<div class="pt">가창 횟수 집계 · 리포트</div><p class="ps">' + esc(store.name) + ' — 완료(✅)된 곡이 자동 집계됩니다. 🔥 앵콜도 가창 횟수에 포함돼요.</p>' +
      '<div class="seg" role="group" aria-label="기간">' +
      [['today', '오늘'], ['week', '이번 주'], ['month', '이번 달']].map(function (x) {
        return '<button type="button" data-act="stats-period" data-period="' + x[0] + '" aria-pressed="' + (period === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>';
      }).join('') + '</div>' +
      '<div class="card" style="margin-top:10px"><div class="hero-lbl">' + pLabel + ' 총 가창</div><div class="hero-num" id="statsTotal">' + total + '<span>곡</span></div>' +
      '<div class="stats"><div class="stat"><span class="q">🔥 앵콜</span><b id="statsEncore">' + encore + '곡</b></div><div class="stat"><span class="q">참여 테이블</span><b>' + tArr.length + '개</b></div><div class="stat"><span class="q">피크 시간대</span><b>' + peak + '</b></div></div></div>' +
      '<div class="card"><div class="ct">테이블별 가창 횟수</div>' + rankRows(tArr, function (x, i, left) { return left ? esc(x[0]) + '번 테이블' : x[1] + '곡'; }) + '</div>' +
      '<div class="card"><div class="ct">닉네임별 가창 횟수</div>' + rankRows(nArr, function (x, i, left) { return left ? esc(x[0]) : x[1] + '곡'; }) + '</div>' +
      '<div class="card"><div class="ct">인기 애창곡 TOP 10</div>' + (sArr.length ? '<div class="ranklist">' + sArr.map(function (s, i) {
        return '<div class="rankrow"><span class="rank-i">' + (i + 1) + '</span><span class="rank-n">' + esc(s.title) + '<i>' + esc(s.artist) + '</i></span><span class="rank-v"><span class="elfno" style="color:var(--amber)">' + esc(s.elf_no || '') + '</span> · ' + s.n + '회</span></div>';
      }).join('') + '</div>' : '<div class="empty sm">아직 기록이 없어요.</div>') + '</div>' +
      '<div class="card"><div class="ct">단골 TOP 5 <span class="cnt">가장 많이 부른 손님</span></div>' + (nArr.length ? '<div class="ranklist">' + nArr.slice(0, 5).map(function (x, i) {
        return '<div class="rankrow"><span class="rank-i">' + (i + 1) + '</span><span class="rank-n">' + esc(x[0]) + '</span><span class="rank-v">' + x[1] + '곡<small>' + (i === 0 ? ' 👑' : '') + '</small></span></div>';
      }).join('') + '</div>' : '<div class="empty sm">아직 기록이 없어요.</div>') + '</div>';
  }

  /* ── 테이블 정산 (노래비 · 선불/후불) ── */
  function settleHtml(store) {
    var ps = priceSettingsOf(store);
    var doneToday = periodDone(store, 'today');
    var byTable = {};
    doneToday.forEach(function (r) { var k = String(r.table_no); if (!byTable[k]) byTable[k] = []; byTable[k].push(r); });
    var tables = Object.keys(byTable).sort(function (a, b) { return (parseInt(a, 10) || 99) - (parseInt(b, 10) || 99); });
    var grandTotal = 0, grandPrepaid = 0, grandRemain = 0, grandSongs = 0, grandService = 0;
    var cards = tables.map(function (t) {
      var songs = byTable[t];
      var billable = songs.filter(function (s) { return s.pay_status !== 'service'; });
      var serviceCnt = songs.length - billable.length;
      var margins = marginalFees(billable.length, store);
      var total = calcFee(billable.length, store);
      var prepaid = 0, marginOf = {};
      billable.forEach(function (s, i) { marginOf[s.id] = margins[i]; if (s.pay_status === 'prepaid' || s.pay_status === 'paid') prepaid += margins[i]; });
      if (prepaid > total) prepaid = total;
      var remain = Math.max(0, total - prepaid);
      grandTotal += total; grandPrepaid += prepaid; grandRemain += remain; grandSongs += songs.length; grandService += serviceCnt;
      var songRows = songs.map(function (s) {
        var isSvc = s.pay_status === 'service';
        var cur = s.pay_status || 'postpaid';
        return '<div class="songrow" data-songrow="' + esc(s.id) + '"><div class="sg-main"><div class="sg-t">' + esc(s.title) + (s.is_encore ? ' <span class="encore-flag">🔥 ENCORE</span>' : '') + '</div>' +
          '<div class="sg-s">' + esc(s.nickname || '손님') + ' · ELF ' + esc(s.elf_no || '—') + ' · ' + fmtDT(s.done_at) + ' · <b>' + (isSvc ? '서비스(무료)' : money(marginOf[s.id])) + '</b></div>' +
          '<div class="paypick">' + PAY_ORDER.map(function (p) {
            return '<button type="button" class="pp-' + p + '" data-act="settle-pay" data-id="' + esc(s.id) + '" data-pay="' + p + '" aria-pressed="' + (cur === p ? 'true' : 'false') + '">' + PAY_LABEL[p] + '</button>';
          }).join('') + '</div></div>' +
          '<div class="sg-pay" style="color:' + (cur === 'service' ? 'var(--quiet)' : cur === 'paid' || cur === 'prepaid' ? 'var(--green)' : 'var(--red)') + '">' + (cur === 'service' ? '무료' : PAY_LABEL[cur]) + '</div></div>';
      }).join('');
      return '<div class="tcard" data-table-card="' + esc(t) + '"><div class="tcard-h"><b>' + esc(t) + '번 테이블</b><span class="cnt">완료 ' + songs.length + '곡' + (serviceCnt ? ' (서비스 ' + serviceCnt + '곡)' : '') + '</span><span class="grow"></span>' +
        '<button class="btn sm primary" type="button" data-act="settle-table-paid" data-table="' + esc(t) + '">전체 결제 완료</button></div>' +
        '<div class="brow"><span class="k">총 노래비 (' + billable.length + '곡 기준)</span><span class="v" data-f="total">' + money(total) + '</span></div>' +
        '<div class="brow"><span class="k">이미 낸 금액 (선불·결제완료)</span><span class="v" data-f="prepaid">' + money(prepaid) + '</span></div>' +
        '<div class="brow big"><span class="k">남은 받을 돈 (미수)</span><span class="v ' + (remain > 0 ? 'red' : 'green') + '" data-f="remain">' + money(remain) + '</span></div>' +
        '<div class="subct">곡별 결제 상태 — 원탭으로 바꾸면 자동 재계산</div>' + songRows + '</div>';
    }).join('');
    return '<div class="pt">테이블 정산</div><p class="ps">오늘 완료된 곡의 <b>노래비</b>를 테이블별로 자동 계산합니다. 선불·결제완료를 빼고 <b>남은 받을 돈(미수)</b>을 보여줘요.</p>' +
      '<div class="card"><div class="ct">우리 가게 노래비 기준 <span class="grow"></span><button class="btn sm ghost" type="button" data-act="tab" data-tab="settings">설정에서 변경</button></div>' +
      '<div class="preview">🎵 <b>' + ps.bundle_songs + '곡 ' + money(ps.bundle_price) + '</b> · 낱곡 <b>' + money(ps.single_price) + '</b><span class="cap">예: ' + ps.bundle_songs + '곡 ' + money(ps.bundle_price) + ' + 낱곡 ' + money(ps.single_price) + ' → 5곡 완료 시 ' + feeExampleText(5, store) + '<br>계산: 묶음(곡수÷' + ps.bundle_songs + ')×' + money(ps.bundle_price) + ' + 나머지×' + money(ps.single_price) + ', 선불·결제완료 곡은 순서대로 단가를 차감</span></div>' +
      '<div class="stats"><div class="stat"><span class="q">오늘 완료</span><b>' + grandSongs + '곡</b></div><div class="stat"><span class="q">오늘 총 노래비</span><b>' + money(grandTotal) + '</b></div><div class="stat ' + (grandRemain > 0 ? 'red' : 'ok') + '"><span class="q">오늘 미수 합계</span><b id="settleRemainTotal">' + money(grandRemain) + '</b></div></div>' +
      '<div class="fld-note" style="margin-top:8px">이미 낸 금액 합계 ' + money(grandPrepaid) + ' · 서비스 ' + grandService + '곡</div></div>' +
      (cards || '<div class="empty">오늘 완료된 곡이 아직 없어요. [✅ 완료 · 다음 곡!]을 누르면 여기에 테이블별 정산이 자동으로 쌓입니다.</div>') +
      '<p class="foot">[전체 결제 완료]를 누르면 그 테이블의 모든 곡이 <b>결제 완료</b>로 바뀌고 미수가 0원이 됩니다.</p>';
  }

  /* ── 순백색 테이블 QR ── */
  function qrSvg(text) {
    try {
      if (S._qrCache[text]) return S._qrCache[text];
      if (typeof window.qrcode !== 'function') return '<div style="font-size:11px;color:#666">QR 라이브러리 없음</div>';
      var qr = window.qrcode(0, 'M'); qr.addData(text); qr.make();
      var svg = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
      svg = svg.replace('<svg ', '<svg role="img" aria-label="신청 QR코드" style="width:100%;height:auto;display:block" ');
      S._qrCache[text] = svg; return svg;
    } catch (e) { return '<div style="font-size:11px;color:#666">QR 생성 오류</div>'; }
  }
  function qrHtml(store) {
    var tc = Math.max(1, Math.min(40, Number(store.table_count) || 15));
    var cur = String(S.qrTable || '1'); if (Number(cur) > tc) cur = '1';
    var url = guestUrl(store.slug, cur);
    var chips = [];
    for (var i = 1; i <= tc; i++) chips.push('<button type="button" class="chip" data-act="qr-table" data-table="' + i + '" aria-pressed="' + (String(i) === cur ? 'true' : 'false') + '">' + i + '번</button>');
    var grid = [];
    for (var j = 1; j <= tc; j++) {
      grid.push('<div class="qrmini"><b>' + j + '번 테이블</b>' + qrSvg(guestUrl(store.slug, String(j))) + '<span>스캔 → ' + esc(store.name) + ' ' + j + '번</span></div>');
    }
    return '<div class="pt">순백색 테이블 QR</div><p class="ps">어두운 라이브카페에서 잘 보이고 <b>토너도 아끼는 순백색 배경</b> QR입니다. 테이블 번호를 골라 인쇄하세요.</p>' +
      '<div class="chips" aria-label="테이블 번호 선택">' + chips.join('') + '</div>' +
      '<div class="card"><div class="ct">' + cur + '번 테이블 QR 미리보기 <span class="grow"></span><span class="cnt">' + esc(store.name) + '</span></div>' +
      '<div class="qrwrap"><div class="qrbox qrpreview" data-qr-table="' + cur + '"><div style="width:100%">' + qrSvg(url) + '</div><div class="qr-cap">📱 QR을 찍고 <b>' + cur + '번 테이블</b> 노래를 신청하세요!</div></div></div>' +
      '<div class="qrurl">' + esc(url) + '</div>' +
      '<div class="btnrow no-print"><a class="btn ghost grow" href="' + esc(url) + '" target="_blank" rel="noopener">손님 화면 미리보기</a><button class="btn primary grow" type="button" data-act="qr-print">🖨 인쇄하기</button></div></div>' +
      '<div class="sec"><div class="sec-h"><h2>전체 테이블 인쇄용 시트</h2><span class="cnt">' + tc + '개 · 인쇄 시 이 시트가 출력됩니다</span></div>' +
      '<div class="qrgrid qrprint" id="qrPrintSheet">' + grid.join('') + '</div></div>' +
      '<p class="foot">QR에는 앱 설치·회원가입이 없습니다. 손님은 스캔 즉시 신청 화면이 열립니다.</p>';
  }

  /* ── 우리 가게 월 이용료 ── */
  function storeBillingHtml(store) {
    var pay = paymentOf(store.id, S.month); var st = pay.status || 'unpaid';
    var sub = st === 'requested' ? '입금 확인 요청 · ' + fmtDT(pay.requested_at) : st === 'paid' ? '입금 확정 · ' + fmtDT(pay.confirmed_at) + ' (' + esc(pay.confirmed_by || '본사') + ')' : '아직 입금 전입니다. 계좌이체 후 [입금 확인 요청]을 눌러 주세요.';
    var btn = st === 'unpaid' ? '<button class="btn wide lg" type="button" data-act="billing-request">입금 확인 요청</button>'
      : st === 'requested' ? '<button class="btn wide lg ghost" type="button" disabled>입금 확인 요청 보냄 · 본사 확인 대기 중</button>'
        : '<button class="btn wide lg ghost" type="button" disabled>✓ ' + fmtMonth(S.month) + ' 입금 확정 완료</button>';
    return '<div class="pt">우리 가게 이용료</div><p class="ps">' + esc(store.name) + ' 한 곳의 월 이용료만 보입니다. 다른 가게·본사 전체 매출은 표시되지 않아요.</p>' +
      '<div class="card"><div class="ct">' + fmtMonth(S.month) + ' 이용료 <span class="grow"></span><span class="badge b-' + st + '" id="ourPayBadge">' + PAY_STATUS_LABEL[st] + '</span></div>' +
      '<div class="hero-num" id="ourMonthlyFee">' + money(pay.amount || store.monthly_fee) + '</div>' +
      '<div class="brow"><span class="k">요금제</span><span class="v">' + esc(PLAN_LABEL[store.plan] || store.plan) + '</span></div>' +
      (Number(store.setup_fee) ? '<div class="brow"><span class="k">초기 셋업비 (1회)</span><span class="v">' + money(store.setup_fee) + '</span></div>' : '') +
      '<div class="brow"><span class="k">진행 상태</span><span class="v">' + sub + '</span></div>' +
      '<div style="margin-top:12px">' + btn + '</div></div>' +
      '<div class="hintbox">💡 <b>입금 확인 요청</b>을 누르면 본사 관리자 화면의 정산 탭에 “확인 요청”으로 올라가고, 본사가 <b>입금 확정</b>을 누르면 정산이 끝납니다.</div>';
  }

  /* ── 매장 설정 ── */
  function settingsHtml(store) {
    var ps = priceSettingsOf(store), mx = maxPending(store);
    var maxBtns = [1, 2, 3, 4, 5].map(function (n) {
      return '<button type="button" class="chip" data-act="set-max" data-n="' + n + '" aria-pressed="' + (mx === n ? 'true' : 'false') + '">' + n + '곡' + (n === 3 ? ' (기본)' : '') + '</button>';
    }).join('');
    var presets = [['2', 10000], ['3', 10000]].map(function (p) {
      var on = ps.bundle_songs === Number(p[0]) && ps.bundle_price === Number(p[1]);
      return '<button type="button" class="chip" data-act="fee-preset" data-n="' + p[0] + '" data-price="' + p[1] + '" aria-pressed="' + (on ? 'true' : 'false') + '">' + p[0] + '곡 ' + money(p[1]) + '</button>';
    }).join('');
    return '<div class="pt">매장 설정</div><p class="ps">' + esc(store.name) + ' — 사장님이 현장에 맞게 조절합니다.</p>' +
      '<div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:10px"><div style="flex:1;min-width:0"><b style="font-size:14px">⚖️ 공평 순번 (라운드로빈)</b><div class="fld-note" style="margin-top:2px">켜면 테이블끼리 번갈아 순서가 돌아가요.</div></div>' +
      '<button class="btn sm ' + (store.fair_mode ? 'primary' : 'ghost') + '" type="button" data-act="fair-toggle" aria-pressed="' + (store.fair_mode ? 'true' : 'false') + '">' + (store.fair_mode ? 'ON' : 'OFF') + '</button></div>' +
      '<div class="card"><div class="ct">테이블당 최대 대기 곡 수 <span class="cnt" id="maxPendingLabel">현재 ' + mx + '곡</span></div>' +
      '<div class="chips" style="padding-bottom:4px">' + maxBtns + '</div>' +
      '<div class="hintbox" style="margin:6px 0 0">종이 신청서처럼 한 테이블이 독점하지 못하도록 <b>대기(waiting) + 가창 중(singing)</b> 기준으로 제한합니다. <b>완료</b>되면 즉시 1칸이 풀려요. (1~5곡, 기본 3곡)</div></div>' +
      '<div class="card"><div class="ct">노래비 기준 <span class="cnt">업체별 단가 · 선불/후불 자동 계산</span></div>' +
      '<div class="chips" style="padding-bottom:6px">' + presets + '</div>' +
      '<div class="fld-row"><label class="fld"><span>묶음 곡 수</span><input id="set-bundle-n" type="number" min="1" max="10" inputmode="numeric" value="' + ps.bundle_songs + '"></label>' +
      '<label class="fld"><span>묶음 금액 (원)</span><input id="set-bundle-price" type="number" min="0" step="1000" inputmode="numeric" value="' + ps.bundle_price + '"></label>' +
      '<label class="fld"><span>낱곡 단가 (원)</span><input id="set-single-price" type="number" min="0" step="500" inputmode="numeric" value="' + ps.single_price + '"></label></div>' +
      '<div class="preview" id="feePreview">예: 5곡 완료 시 ' + feeExampleText(5, store) + '<span class="cap">묶음(곡수÷묶음곡수)×묶음금액 + 나머지×낱곡단가. 예) 3곡 10,000원 + 낱곡 4,000원 → 5곡 = 10,000 + 4,000×2 = 18,000원</span></div>' +
      '<button class="btn wide" type="button" data-act="save-settings">노래비 기준 저장</button></div>' +
      '<div class="card"><div class="ct">매장 정보</div>' +
      '<div class="brow"><span class="k">매장명</span><span class="v">' + esc(store.name) + '</span></div>' +
      '<div class="brow"><span class="k">QR 주소 슬러그</span><span class="v">' + esc(store.slug) + '</span></div>' +
      '<div class="brow"><span class="k">테이블 수</span><span class="v">' + (store.table_count || 15) + '개</span></div>' +
      '<div class="brow"><span class="k">본사 상태</span><span class="v">' + (store.status === 'active' ? '영업 중' : '⏸ 일시 정지') + '</span></div></div>' +
      (S.role === 'store_owner' ? '<div class="card"><div class="ct">🎊 멤버십 · 단골 CRM</div>' +
        '<p class="ps">손님 명함·방문 기록(날짜·테이블 번호)·내 노래 보관함(MP3·영상)·테이블별 멤버십 QR 카드를 한곳에서 관리합니다.</p>' +
        '<button class="btn primary wide" type="button" data-act="mb-open" id="mbEntryBtn2">🎊 멤버십 현황판 열기</button></div>' : '');
  }

  /* ══════════════════════════ 멤버십 · 단골 CRM + 내 노래 보관함 (존스뮤직라이브카페 1호점) ══════════════════════════
   *  · 회원 식별 = store_id + 이름 + 전화번호 (4자리 PIN 없음, 둘 다 일치할 때만 본인 보관함)
   *  · 테이블 번호(table_no)는 회원이 아니라 방문 기록·접속 로그·현재 세션에만 붙는다.
   *  · 사장님: 현황판(요약 지표 4·검색·등급 필터·고객 상세 시트·CSV·일괄 MP3 자동 매칭)
   *            테이블 10개 멤버십 QR 카드 + 인쇄 시트 → ?store=jones-live-cafe&table=1~10
   *  · 손님  : 🎤 노래 신청(ELF-919) ↔ 🎧 내 노래 보관함(존스라이브 멤버십 등록: 이름+전화번호)
   *  · 저장  : 체험(데모) 모드 = 브라우저 localStorage. 실전은 supabase/migration_jones_membership.sql 초안(미적용). */
  var MB_LS = 'live7080_membership_v1';
  var MB_TABLE_COUNT = 10;
  var MB_JONES_ID = 'jones-live-cafe';
  var MB_JONES_NAME = '존스뮤직라이브카페';
  var MB_DEMO_NOTES = [
    [523.25, 659.25, 783.99, 659.25, 523.25, 587.33, 659.25, 783.99],
    [440.00, 523.25, 659.25, 880.00, 659.25, 523.25, 493.88, 440.00],
    [392.00, 493.88, 587.33, 783.99, 587.33, 493.88, 440.00, 392.00]
  ];
  var MBD = null;                                   /* 현재 매장 멤버십 DB(메모리) */
  var MB_MEDIA_URLS = {};                           /* 이번 세션에서 첨부한 실제 파일 ObjectURL */
  var MB_PENDING = { addCard: null, mediaFile: null };
  var MB_AUDIO = { el: null, stop: null, ctx: null };
  var MB_BATCH = null;                              /* 일괄 MP3 → 가창 로그 매칭 시트 상태 */

  /* ── 매장 식별 · 저장 ── */
  function mbStoreId(store) { return (store && store.slug === 'jones') ? MB_JONES_ID : String((store && store.id) || MB_JONES_ID); }
  function mbStoreName(store) { return (store && store.name) ? String(store.name) : MB_JONES_NAME; }
  function mbStoreParam(store) { return storeParamOf(store && store.slug); }
  function mbLsKey(storeId) { return MB_LS + '_' + storeId; }
  function mbNormPhone(s) { return String(s == null ? '' : s).replace(/\D/g, ''); }
  function mbNormName(s) { return String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase(); }
  function mbTidy(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function mbToday() { return ymd(new Date()); }
  function mbFormatPhone(d) {
    d = mbNormPhone(d);
    if (d.length === 11) return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
    if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
    return d;
  }
  function mbValidPhone(d) { return /^01\d{8,9}$/.test(d); }
  function mbFmtSize(b) {
    b = Number(b) || 0; if (!b) return '';
    if (b < 1024) return b + 'B';
    if (b < 1048576) return Math.round(b / 1024) + 'KB';
    return (b / 1048576).toFixed(1) + 'MB';
  }
  /* 곡명 정규화 — 공백·문장부호·괄호 태그 제거 후 소문자 ("이등병의 편지 (Live)" → "이등병의편지") */
  function mbTitleKey(t) {
    return String(t == null ? '' : t).replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\s·\-_.,!?'"’“”~:;\/]/g, '').toLowerCase();
  }
  function mbPad3(n) { n = Number(n) || 0; return n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n; }

  function mbNormalizeDB(o, id, name) {
    o = o || {};
    o.version = 1; o.store_id = o.store_id || id; o.store_name = o.store_name || name;
    o.members = (o.members || []).map(function (m) {
      m.store_id = m.store_id || o.store_id; m.store_name = m.store_name || o.store_name;
      m.visits = m.visits || []; m.media = m.media || [];
      m.org = m.org || ''; m.memo = m.memo || ''; m.fav = m.fav || ''; m.nick = m.nick || '';
      m.consent = !!m.consent; m.cardDataUrl = m.cardDataUrl || null;
      return m;
    });
    o.log = o.log || [];
    return o;
  }
  function mbSeedDB(id, name) {
    var seed = null;
    if (id === MB_JONES_ID && typeof window.jonesSeedData === 'function') seed = window.jonesSeedData(new Date());
    if (!seed) seed = { version: 1, store_id: id, store_name: name, members: [], log: [] };
    return mbNormalizeDB(seed, id, name);
  }
  function mbLoadDB(id, name) {
    try {
      var raw = localStorage.getItem(mbLsKey(id));
      if (raw) { var o = JSON.parse(raw); if (o && o.members && o.store_id === id) return mbNormalizeDB(o, id, name); }
    } catch (e) { }
    var seed = mbSeedDB(id, name);
    try { localStorage.setItem(mbLsKey(id), JSON.stringify(seed)); } catch (e) { }
    return seed;
  }
  function mbEnsure(store) {
    var id = mbStoreId(store), name = mbStoreName(store);
    if (MBD && S.mbStoreId === id) return MBD;
    MBD = mbLoadDB(id, name); S.mbStoreId = id;
    return MBD;
  }
  function mbReload(store) { S.mbStoreId = null; return mbEnsure(store); }
  function mbSave() {
    if (!MBD) return false;
    try { localStorage.setItem(mbLsKey(MBD.store_id), JSON.stringify(MBD)); return true; }
    catch (e) { toast('저장 공간이 부족해요. 명함 사진을 줄여 다시 시도해 주세요.'); return false; }
  }

  /* ── 회원 조회 (store_id + 이름 + 전화번호) ── */
  function mbMemberById(id) {
    if (!MBD) return null;
    for (var i = 0; i < MBD.members.length; i++) if (String(MBD.members[i].id) === String(id)) return MBD.members[i];
    return null;
  }
  function mbFindByPhone(digits) {
    if (!MBD) return null;
    for (var i = 0; i < MBD.members.length; i++) if (mbNormPhone(MBD.members[i].phone) === digits) return MBD.members[i];
    return null;
  }
  /* 가창 로그의 닉네임(예: 첫잔·미소) ↔ 멤버십 회원 1:1 매칭(유일할 때만) */
  function mbMemberByNick(nick) {
    var n = mbNormName(nick); if (!n || !MBD) return '';
    var hit = MBD.members.filter(function (m) { return m.nick && mbNormName(m.nick) === n; });
    if (hit.length === 1) return hit[0].id;
    var hit2 = MBD.members.filter(function (m) { return mbNormName(m.name) === n || mbNormName(String(m.name).replace(/\(.*?\)/g, '')) === n; });
    return hit2.length === 1 ? hit2[0].id : '';
  }
  function mbGradeOf(m) { var v = (m && m.visits ? m.visits.length : 0); return v >= 5 ? 'VIP' : v >= 2 ? '단골' : '신규'; }
  function mbGradeClass(g) { return g === 'VIP' ? 'g-vip' : g === '단골' ? 'g-reg' : 'g-new'; }
  function mbLastVisit(m) {
    var best = '';
    (m.visits || []).forEach(function (v) { if (String(v.date || '') > best) best = String(v.date || ''); });
    return best;
  }
  function mbLastTable(m) {
    var best = '', bd = '';
    (m.visits || []).forEach(function (v) { if (v.table && String(v.date || '') >= bd) { bd = String(v.date || ''); best = String(v.table); } });
    return best;
  }
  function mbStats() {
    var mm = ym(new Date()), visitsMonth = 0, media = 0, fam = 0, members = MBD ? MBD.members : [];
    members.forEach(function (m) {
      (m.visits || []).forEach(function (v) { if (String(v.date || '').slice(0, 7) === mm) visitsMonth++; });
      media += (m.media || []).length;
      var g = mbGradeOf(m); if (g === 'VIP' || g === '단골') fam++;
    });
    return { members: members.length, visitsMonth: visitsMonth, media: media, fam: fam };
  }
  function mbAddLog(type, memberId, table) {
    if (!MBD) return;
    MBD.log.unshift({ at: new Date().toISOString(), type: type, store_id: MBD.store_id, store_name: MBD.store_name, memberId: memberId || null, table: table ? String(table) : '' });
    if (MBD.log.length > 200) MBD.log.length = 200;
  }
  function mbLastLog(memberId) {
    if (!MBD) return null;
    for (var i = 0; i < MBD.log.length; i++) if (String(MBD.log[i].memberId) === String(memberId)) return MBD.log[i];
    return null;
  }
  function mbCreateMember(o) {
    var m = {
      id: uid('m'), store_id: MBD.store_id, store_name: MBD.store_name,
      name: o.name, phone: o.phone, org: o.org || '', fav: o.fav || '', memo: o.memo || '', nick: o.nick || '',
      consent: !!o.consent, cardDataUrl: o.cardDataUrl || null, createdAt: mbToday(), visits: [], media: []
    };
    if (o.addVisit !== false) {
      m.visits.push({ id: uid('v'), store_id: MBD.store_id, date: mbToday(), song: o.visitSong || o.fav || '', memo: o.visitMemo || '', table: o.table ? String(o.table) : '' });
    }
    MBD.members.push(m);
    return m;
  }
  function mbFilteredMembers() {
    var q = String(S.mbSearch || '').trim().toLowerCase();
    var qd = mbNormPhone(q);
    var list = (MBD ? MBD.members : []).filter(function (m) {
      if (S.mbFilter !== 'all' && mbGradeOf(m) !== S.mbFilter) return false;
      if (!q) return true;
      var hay = [m.name, m.org, m.fav, m.phone].join(' ').toLowerCase();
      if (hay.indexOf(q) >= 0) return true;
      if (qd.length >= 3 && (mbNormPhone(m.phone).indexOf(qd) >= 0 || String(m.phone).indexOf(q) >= 0)) return true;
      return false;
    });
    var order = { 'VIP': 0, '단골': 1, '신규': 2 };
    list.sort(function (a, b) {
      var ga = order[mbGradeOf(a)], gb = order[mbGradeOf(b)];
      if (ga !== gb) return ga - gb;
      var la = mbLastVisit(a), lb = mbLastVisit(b);
      if (la !== lb) return la < lb ? 1 : -1;
      return String(a.name).localeCompare(String(b.name));
    });
    return list;
  }

  /* ── 미디어 재생 (실제 첨부 파일 ObjectURL 또는 WebAudio 데모 멜로디) ── */
  function mbLocateMedia(mid) {
    var members = MBD ? MBD.members : [];
    for (var i = 0; i < members.length; i++) {
      var list = members[i].media || [];
      for (var j = 0; j < list.length; j++) if (String(list[j].id) === String(mid)) return { m: members[i], x: list[j] };
    }
    return null;
  }
  function mbStopPlayback() {
    if (MB_AUDIO.el) { try { MB_AUDIO.el.pause(); } catch (e) { } MB_AUDIO.el = null; }
    if (MB_AUDIO.stop) { try { MB_AUDIO.stop(); } catch (e) { } MB_AUDIO.stop = null; }
    var prev = S.mbPlaying; S.mbPlaying = null;
    if (prev) {
      var el = document.querySelector('[data-act="mb-media-play"][data-id="' + prev + '"]');
      if (el) { el.textContent = '▶ 재생'; el.setAttribute('aria-pressed', 'false'); el.classList.remove('primary'); el.classList.add('ghost'); }
      var pl = $('mplayer-' + prev); if (pl) pl.innerHTML = '';
    }
  }
  function mbPlayDemoTone(mid, onEnd, holder) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { if (holder) holder.textContent = '이 브라우저에서는 소리 재생을 지원하지 않아요.'; onEnd(); return; }
    try {
      if (!MB_AUDIO.ctx || MB_AUDIO.ctx.state === 'closed') MB_AUDIO.ctx = new AC();
      if (MB_AUDIO.ctx.state === 'suspended' && MB_AUDIO.ctx.resume) { try { MB_AUDIO.ctx.resume(); } catch (e) { } }
    } catch (e) { }
    var seed = 0; for (var i = 0; i < String(mid).length; i++) seed += String(mid).charCodeAt(i);
    var notes = MB_DEMO_NOTES[seed % MB_DEMO_NOTES.length];
    var oscs = [];
    try {
      var t0 = MB_AUDIO.ctx.currentTime + 0.03;
      notes.forEach(function (f, idx) {
        var o = MB_AUDIO.ctx.createOscillator(), g = MB_AUDIO.ctx.createGain();
        o.type = 'triangle'; o.frequency.value = f;
        var st = t0 + idx * 0.22;
        g.gain.setValueAtTime(0.0001, st);
        g.gain.exponentialRampToValueAtTime(0.16, st + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, st + 0.2);
        o.connect(g); g.connect(MB_AUDIO.ctx.destination);
        o.start(st); o.stop(st + 0.21);
        oscs.push(o);
      });
    } catch (e) { }
    if (holder) holder.innerHTML = '<div class="mb-wave" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div><div class="mb-cap">🎵 데모 멜로디 재생 중…</div>';
    var timer = setTimeout(function () { onEnd(); }, notes.length * 220 + 160);
    MB_AUDIO.stop = function () { clearTimeout(timer); oscs.forEach(function (o) { try { o.stop(); } catch (e) { } }); };
  }
  function mbTogglePlay(mid) {
    var loc = mbLocateMedia(mid); if (!loc) return;
    if (S.mbPlaying === mid) { mbStopPlayback(); return; }
    mbStopPlayback();
    S.mbPlaying = mid;
    var btn = document.querySelector('[data-act="mb-media-play"][data-id="' + mid + '"]');
    if (btn) { btn.textContent = '⏹ 정지'; btn.setAttribute('aria-pressed', 'true'); btn.classList.remove('ghost'); btn.classList.add('primary'); }
    var url = MB_MEDIA_URLS[mid];
    var pl = $('mplayer-' + mid);
    if (url) {
      if (loc.x.kind === 'video') {
        if (pl) pl.innerHTML = '<video class="mb-video" controls autoplay playsinline src="' + url + '"></video>';
        var v = pl ? pl.querySelector('video') : null;
        if (v) { v.addEventListener('ended', function () { if (S.mbPlaying === mid) mbStopPlayback(); }); }
        else { mbStopPlayback(); }
      } else {
        try {
          MB_AUDIO.el = new Audio(url);
          MB_AUDIO.el.onended = function () { if (S.mbPlaying === mid) mbStopPlayback(); };
          var pr = MB_AUDIO.el.play();
          if (pr && pr.catch) pr.catch(function () { /* 자동재생 차단 시에도 상태 유지 */ });
          if (pl) pl.innerHTML = '<audio class="mb-audio" controls src="' + url + '"></audio>';
        } catch (e) { if (pl) pl.innerHTML = '<div class="mb-cap">첨부한 파일을 재생할 수 없어요.</div>'; }
      }
      return;
    }
    mbPlayDemoTone(mid, function () { if (S.mbPlaying === mid) mbStopPlayback(); }, pl);
  }
  function mbDownloadMedia(mid) {
    var loc = mbLocateMedia(mid); if (!loc) return;
    var url = MB_MEDIA_URLS[mid];
    if (url) {
      var a = document.createElement('a');
      a.href = url; a.download = loc.x.fileName || (loc.x.title + (loc.x.kind === 'video' ? '.mp4' : '.mp3'));
      document.body.appendChild(a); a.click(); a.remove();
      toast('다운로드를 시작했어요.');
    } else {
      toast('예시(데모) 음원이라 실제 파일은 아직 없어요. 사장님이 실제 MP3·영상을 올리면 받아갈 수 있어요.');
    }
  }

  /* ── CSV 내보내기 · 이미지 축소 ── */
  function mbCsvCell(v) {
    var s = String(v == null ? '' : v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function mbExportCsv() {
    var store = currentStore(); if (!store) return;
    mbEnsure(store);
    var head = ['이름', '전화번호', '소속/직함', '등급', '방문 횟수', '최근 방문일', '애창곡', 'MP3 수', '영상 수', '개인정보 동의', '메모', '등록일', '매장ID', '매장명'];
    var rows = [head];
    MBD.members.forEach(function (m) {
      var md = m.media || []; var mp3 = md.filter(function (x) { return x.kind === 'mp3'; }).length;
      rows.push([m.name, m.phone, m.org, mbGradeOf(m), (m.visits || []).length, mbLastVisit(m), m.fav, mp3, md.length - mp3, m.consent ? '동의' : '미동의', m.memo, m.createdAt || '', m.store_id || MBD.store_id, m.store_name || MBD.store_name]);
    });
    var csv = '\ufeff' + rows.map(function (r) { return r.map(mbCsvCell).join(','); }).join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = mbStoreName(store) + '_멤버십_' + mbToday() + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { } }, 5000);
    toast('CSV 파일을 내려받았어요. (등록 멤버 ' + MBD.members.length + '명)');
  }
  function mbImageToDataUrl(file, cb) {
    var fr = new FileReader();
    fr.onerror = function () { cb(null); };
    fr.onload = function () {
      var img = new Image();
      img.onerror = function () { cb(null); };
      img.onload = function () {
        try {
          var max = 720; var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) return cb(null);
          var sc = Math.min(1, max / Math.max(w, h));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(w * sc)); c.height = Math.max(1, Math.round(h * sc));
          var cx = c.getContext('2d');
          cx.fillStyle = '#ffffff'; cx.fillRect(0, 0, c.width, c.height);
          cx.drawImage(img, 0, 0, c.width, c.height);
          cb(c.toDataURL('image/jpeg', 0.82));
        } catch (e) { cb(null); }
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }
  function mbResetDemo() {
    var store = currentStore(); if (!store) return;
    mbStopPlayback();
    Object.keys(MB_MEDIA_URLS).forEach(function (k) { try { URL.revokeObjectURL(MB_MEDIA_URLS[k]); } catch (e) { } });
    MB_MEDIA_URLS = {};
    var id = mbStoreId(store), name = mbStoreName(store);
    try { localStorage.removeItem(mbLsKey(id)); } catch (e) { }
    MBD = mbSeedDB(id, name); S.mbStoreId = id;
    try { localStorage.setItem(mbLsKey(id), JSON.stringify(MBD)); } catch (e) { }
    S.mbResetArmed = false; S.mbSearch = ''; S.mbFilter = 'all'; S.mbForm = ''; MB_PENDING.mediaFile = null; MB_PENDING.addCard = null;
    render();
    toast('예시 데이터로 초기화했어요. (등록 멤버 ' + MBD.members.length + '명)');
  }

  /* ══════════════════════════ 사장님 — 멤버십 화면 ══════════════════════════ */
  function mbSegHtml(v) {
    return '<div class="seg mb-seg" role="tablist" aria-label="멤버십 메뉴">' + [['admin', '📊 현황판'], ['qr', '📱 테이블 QR'], ['export', '⬇ 내보내기']].map(function (x) {
      return '<button type="button" role="tab" data-act="mb-view" data-view="' + x[0] + '" aria-pressed="' + (v === x[0] ? 'true' : 'false') + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }
  function mbScreen(store) {
    mbEnsure(store);
    var v = (S.mb && S.mb.view) || 'admin';
    var body;
    if (v === 'qr') body = mbQrView(store);
    else if (v === 'export') body = mbExportView(store);
    else body = mbAdminView(store);
    return '<div class="mb mb-view-' + v + '" data-mb-view="' + v + '">' +
      '<div class="mb-top"><div class="pt">🎊 멤버십 · 단골 CRM</div>' +
      '<p class="ps">' + esc(mbStoreName(store)) + ' — 손님 명함·방문 기록(날짜·테이블 번호)·내 노래 보관함(MP3·영상)을 한곳에서 관리합니다.</p>' +
      mbSegHtml(v) + '</div>' + body + '</div>';
  }
  function mbStatCard(q, val, ic, id) {
    return '<div class="mb-stat"><span class="mb-stat-q">' + esc(q) + '</span><b id="' + id + '">' + esc(val) + '</b><span class="mb-stat-ic" aria-hidden="true">' + ic + '</span></div>';
  }
  function mbEmptyListHtml() {
    return '<div class="mb-empty"><div class="em-ic">🔎</div><p>조건에 맞는 고객이 없어요.</p><p class="fld-note">검색어나 등급 필터를 바꿔 보세요.</p></div>';
  }
  function mbMemberCardHtml(m) {
    var g = mbGradeOf(m), v = (m.visits || []).length, md = m.media || [];
    var mp3 = md.filter(function (x) { return x.kind === 'mp3'; }).length, vid = md.length - mp3;
    var last = mbLastVisit(m);
    var av = String(m.name || '?').replace(/\(.*$/, '').trim().slice(0, 1) || '?';
    return '<button class="mb-mcard" type="button" data-act="mb-open-member" data-id="' + esc(m.id) + '" aria-label="' + esc(m.name) + ' 고객 상세 열기">' +
      '<span class="mb-av ' + mbGradeClass(g) + '" aria-hidden="true">' + esc(av) + '</span>' +
      '<span class="mb-mmain">' +
        '<span class="mb-mname">' + esc(m.name) + ' <span class="mb-gbadge ' + mbGradeClass(g) + '">' + g + '</span></span>' +
        '<span class="mb-mphone">' + esc(m.phone) + (m.org ? ' · ' + esc(m.org) : '') + '</span>' +
        '<span class="mb-mfav">' + (m.fav ? '🎵 애창곡 · ' + esc(m.fav) : '🎵 애창곡 미입력') + '</span>' +
      '</span>' +
      '<span class="mb-mside"><span class="mb-mvisits">방문 ' + v + '회</span><span class="mb-mlast">' + (last ? '최근 ' + esc(last) : '방문 전') + '</span><span class="mb-mmedia">MP3 ' + mp3 + ' · 영상 ' + vid + '</span></span>' +
    '</button>';
  }
  function mbRefreshList() {
    if (!MBD) return;
    var list = mbFilteredMembers();
    var box = $('mbMemberList'); if (box) box.innerHTML = list.length ? list.map(mbMemberCardHtml).join('') : mbEmptyListHtml();
    var c = $('mbListCount'); if (c) c.textContent = list.length + '명';
  }
  function mbBatchCard() {
    return '<div class="card mb-batch" id="batchMatchCard">' +
      '<div class="ct">🎚 일괄 MP3 → Live7080 가창 로그 자동 매칭 <span class="badge b-active">통합 동작</span></div>' +
      '<p class="ps">영업 마감 후 ELF 반주기 녹음 MP3 여러 개를 한꺼번에 고르면, 파일명(<code>날짜_순번_곡명.mp3</code>)에서 날짜·순번·곡명을 읽어 그날 <b>Live7080 가창 로그</b>(누가 · 몇 번 테이블 · 무슨 곡)와 자동 대조해 각 손님의 <b>내 노래 보관함</b>으로 한 번에 배정합니다. 매칭되지 않은 파일은 사장님이 직접 골라 배정해요.</p>' +
      '<div class="btnrow">' +
        '<label class="btn primary sm mb-filebtn">📂 ELF 녹음 MP3 선택<input type="file" id="mbBatchFiles" data-mb-file="batch" accept="audio/mpeg,audio/*" multiple hidden></label>' +
        '<button class="btn ghost sm" type="button" data-act="mb-batch-demo" id="mbBatchDemoBtn">🧪 예시 파일로 체험</button>' +
      '</div>' +
      '<div class="fld-note" style="margin-top:8px">체험(데모) 모드: 파일 내용은 저장하지 않고 파일명·크기만 보관함에 기록해요. 실서비스에서는 Private Storage(<code>cafe-media</code>)에 업로드되고 <code>source = live7080_match</code>로 저장됩니다.</div>' +
    '</div>';
  }
  function mbAdminView(store) {
    var st = mbStats(), list = mbFilteredMembers();
    var chips = [['all', '전체'], ['신규', '신규'], ['단골', '단골'], ['VIP', 'VIP']].map(function (c) {
      var cnt = c[0] === 'all' ? MBD.members.length : MBD.members.filter(function (m) { return mbGradeOf(m) === c[0]; }).length;
      return '<button class="chip" type="button" data-act="mb-filter" data-grade="' + c[0] + '" aria-pressed="' + (S.mbFilter === c[0] ? 'true' : 'false') + '">' + c[1] + ' <b>' + cnt + '</b></button>';
    }).join('');
    return '<section class="mb-view" data-view="admin" aria-label="사장님 멤버십 현황판">' +
      '<div class="mb-stats" id="mbStats">' +
        mbStatCard('등록 멤버 수', st.members + '명', '👥', 'mbStatMembers') +
        mbStatCard('이번 달 방문', st.visitsMonth + '회', '🗓', 'mbStatVisits') +
        mbStatCard('보관된 MP3·영상', st.media + '개', '🎵', 'mbStatMedia') +
        mbStatCard('VIP·단골 수', st.fam + '명', '⭐', 'mbStatFam') +
      '</div>' +
      '<div class="card mb-toolbar">' +
        '<label class="mb-srch"><span aria-hidden="true">🔎</span><input id="mbSearch" type="search" inputmode="search" placeholder="이름·전화번호·애창곡·소속 검색" value="' + esc(S.mbSearch || '') + '" aria-label="고객 검색"></label>' +
        '<div class="chips mb-chips" role="group" aria-label="등급 필터">' + chips + '</div>' +
      '</div>' +
      '<div class="mb-list-head"><span class="cnt" id="mbListCount">' + list.length + '명</span>' +
        '<span class="mb-lh-btns"><button class="btn sm ghost" type="button" data-act="mb-csv" id="mbCsvBtn">⬇ CSV</button>' +
        '<button class="btn sm primary" type="button" data-act="mb-add-open" id="mbAddBtn">+ 새 고객·명함 등록</button></span></div>' +
      '<div id="mbMemberList" class="mb-mlist">' + (list.length ? list.map(mbMemberCardHtml).join('') : mbEmptyListHtml()) + '</div>' +
      mbBatchCard() +
      '<p class="foot">방문 5회 이상 VIP · 2회 이상 단골 · 그 외 신규로 자동 분류돼요. 회원은 <b>매장 + 이름 + 전화번호</b>로 고정되고, 테이블 번호는 방문마다 방문 기록에 남아요. 모든 예시 인물·번호는 가상입니다.</p>' +
    '</section>';
  }
  function mbTableUrl(store, n) {
    return baseUrl() + '?store=' + encodeURIComponent(mbStoreParam(store)) + '&table=' + n;
  }
  function mbQrView(store) {
    var name = mbStoreName(store);
    var cards = [];
    for (var i = 1; i <= MB_TABLE_COUNT; i++) {
      var url = mbTableUrl(store, i);
      cards.push('<div class="mb-qrcard" data-mb-qr-table="' + i + '" data-url="' + esc(url) + '">' +
        '<div class="mq-brand">' + esc(name) + '</div>' +
        '<div class="mq-title">멤버십 &amp; 내 노래 보관함</div>' +
        '<div class="mq-table">TABLE ' + i + '</div>' +
        '<div class="mq-qr">' + qrSvg(url) + '</div>' +
        '<div class="mq-cap">QR 스캔 → <b>존스라이브 멤버십 등록</b><br>이름·전화번호로 내 노래 다시 듣기</div>' +
        '<div class="mq-url">' + esc(url) + '</div>' +
      '</div>');
    }
    return '<div class="card mb-qrinfo">' +
        '<div class="ct">📱 테이블별 멤버십 QR 카드 <span class="cnt">1번~' + MB_TABLE_COUNT + '번 · ' + MB_TABLE_COUNT + '장</span></div>' +
        '<p class="ps">테이블마다 QR가 달라요. 손님이 스캔하면 상단에 <b>' + esc(name) + ' · N번 테이블</b> 배지가 뜨고, 그 자리에서 <b>존스라이브 멤버십 등록</b>(이름+전화번호)과 <b>내 노래 보관함</b>이 열립니다.</p>' +
        '<button class="btn primary wide" type="button" data-act="mb-qr-print" id="mbQrPrintBtn">🖨 QR 카드 6장 인쇄하기</button>' +
        '<div class="fld-note" style="margin-top:6px">QR 주소: ' + esc(baseUrl()) + '?store=' + esc(mbStoreParam(store)) + '&amp;table=1 ~ ' + MB_TABLE_COUNT + ' — 인쇄 시 QR 카드 10장만 출력돼요.</div>' +
      '</div>' +
      '<div class="mb-qrgrid mb-qrprint" id="mbQrPrintSheet">' + cards.join('') + '</div>';
  }
  function mbExportView(store) {
    var st = mbStats();
    return '<section class="mb-view" data-view="export">' +
      '<div class="card"><div class="ct">⬇ 멤버십 CSV 내보내기 <span class="cnt">등록 멤버 ' + st.members + '명 · 방문 기록 포함</span></div>' +
        '<p class="ps">고객 명단을 <b>UTF-8 BOM CSV</b>로 내려받아 엑셀에서 바로 열 수 있어요. (이름·전화번호·등급·방문 횟수·최근 방문일·애창곡·MP3/영상 수·동의·메모·매장 정보)</p>' +
        '<button class="btn primary wide" type="button" data-act="mb-csv" id="mbCsvBtn2">⬇ CSV 내보내기</button></div>' +
      '<div class="card"><div class="ct">🔐 Supabase 실전 연동 안내 <span class="badge b-requested">초안 · 라이브 DB 미적용</span></div>' +
        '<ol class="mb-steps">' +
          '<li><code>supabase/migration_jones_membership.sql</code> 초안을 SQL Editor에서 실행합니다. <b>(공개 저장소에 포함 · 라이브 DB에는 아직 적용하지 않음)</b></li>' +
          '<li>Storage에 Private 버킷 <code>cafe-media</code> — 경로 <code>{store_id}/members/{member_id}/…</code></li>' +
          '<li>RLS: owner(사장님)만 자기 매장(<code>store_id</code>) 전체 열람 · 손님은 <code>cafe_member_login(p_store_id, p_name, p_phone)</code> RPC로 본인 데이터만</li>' +
          '<li>실제 MP3·영상 재생·다운로드는 Edge Function이 이름+전화번호를 검증한 뒤 단기 signed URL로 내려줍니다.</li>' +
        '</ol>' +
        '<div class="fld-note" style="margin-top:8px">이름+전화번호 방식은 초간단 현장 UX용이에요. 고보안이 필요하면 SMS OTP·PIN 옵션을 추가할 수 있어요.</div></div>' +
      '<div class="card"><div class="ct">🧪 체험(데모) 데이터</div>' +
        '<p class="ps">모든 예시 인물·전화번호는 가상(010-0000-xxxx)이며 이 브라우저에만 저장됩니다.</p>' +
        '<div class="btnrow"><button class="btn ' + (S.mbResetArmed ? 'danger' : 'ghost') + ' grow" type="button" data-act="mb-reset-demo" id="mbResetBtn">' + (S.mbResetArmed ? '⚠ 한 번 더 누르면 초기화' : '🗑 예시 데이터 초기화') + '</button>' +
        '<button class="btn ghost grow" type="button" data-act="mb-exit" id="mbExitBtn">🎛 진행 콘솔로 돌아가기</button></div>' +
        (S.mbResetArmed ? '<div class="hintbox warn" style="margin:8px 0 0">한 번 더 누르면 지금까지 등록한 고객·방문·보관함이 모두 지워지고 처음 예시 상태(7명)로 돌아가요.</div>' : '') +
      '</div>' +
    '</section>';
  }

  /* ── 고객 상세 시트 · 새 고객 등록 시트 ── */
  function mbSheetHead(title) {
    return '<div class="sheet-h"><h2 id="sheetTitle">' + title + '</h2><button class="x" type="button" data-act="close-sheet" aria-label="닫기">✕</button></div>';
  }
  function mbVirtualCardSvg(m) {
    var nm = String(m.name || '').replace(/\(.*\)$/, '').trim() || String(m.name || '');
    var org = m.org || ((MBD ? MBD.store_name : MB_JONES_NAME) + ' 멤버');
    var gid = 'mbcg-' + esc(m.id);
    return '<svg class="bizcard-svg" viewBox="0 0 340 200" role="img" aria-label="' + esc(m.name) + ' 가상 명함">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#241c3d"/><stop offset="1" stop-color="#4a2f5c"/></linearGradient></defs>' +
      '<rect x="0" y="0" width="340" height="200" rx="16" fill="url(#' + gid + ')"/>' +
      '<circle cx="300" cy="36" r="46" fill="#c9a227" opacity="0.28"/>' +
      '<text x="24" y="40" fill="#e8c968" font-size="11" font-weight="700" letter-spacing="1.5">JONES MUSIC LIVE CAFE</text>' +
      '<text x="24" y="96" fill="#ffffff" font-size="30" font-weight="800">' + esc(nm) + '</text>' +
      '<text x="24" y="124" fill="#d9d3ea" font-size="13">' + esc(org) + '</text>' +
      '<line x1="24" y1="146" x2="170" y2="146" stroke="#e8c968" stroke-width="1.5"/>' +
      '<text x="24" y="172" fill="#ffffff" font-size="13">' + esc(m.phone) + '</text>' +
      '<text x="296" y="178" fill="#e8c968" font-size="22">♪</text>' +
    '</svg>';
  }
  function mbMediaCardHtml(x) {
    var kindLbl = x.kind === 'video' ? '공연 영상' : 'ELF MP3';
    var kindCls = x.kind === 'video' ? 'k-video' : 'k-mp3';
    var meta = x.fileName ? esc(x.fileName) + (x.size ? ' · ' + mbFmtSize(x.size) : '') + (x.source === 'live7080_match' ? ' · Live7080 가창 로그 자동 매칭' : ' · 첨부 파일') : '데모 음원 · 짧은 멜로디';
    var isPlaying = S.mbPlaying === x.id;
    return '<div class="mb-media ' + (x.kind === 'video' ? 'is-video' : 'is-mp3') + '" data-media-id="' + esc(x.id) + '">' +
      '<div class="mb-mc-top"><span class="mb-kbadge ' + kindCls + '">' + (x.kind === 'video' ? '🎬' : '🎤') + ' ' + kindLbl + '</span><span class="mb-mc-date">' + esc(x.date || '') + '</span></div>' +
      '<div class="mb-mc-title">' + esc(x.title) + '</div>' +
      '<div class="mb-mc-meta">' + meta + '</div>' +
      '<div class="mb-mc-acts">' +
        '<button class="btn ' + (isPlaying ? 'primary' : 'ghost') + ' sm" type="button" data-act="mb-media-play" data-id="' + esc(x.id) + '" aria-pressed="' + (isPlaying ? 'true' : 'false') + '">' + (isPlaying ? '⏹ 정지' : '▶ 재생') + '</button>' +
        '<button class="btn ghost sm" type="button" data-act="mb-media-dl" data-id="' + esc(x.id) + '">⬇ 다운로드</button>' +
      '</div>' +
      '<div class="mb-mc-player" id="mplayer-' + esc(x.id) + '"></div>' +
    '</div>';
  }
  function mbMemberSheetHtml(m) {
    var g = mbGradeOf(m), v = m.visits || [], md = m.media || [];
    var ll = mbLastLog(m.id);
    var visSorted = v.slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    var medSorted = md.slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    var visitForm = S.mbForm === 'visit' ?
      '<form class="mb-inline-form" id="visitForm" data-act="mb-visit-add" novalidate>' +
        '<div class="mb-if-row"><label class="fld"><span>날짜</span><input id="vf-date" type="date" value="' + mbToday() + '"></label><label class="fld"><span>노래</span><input id="vf-song" type="text" placeholder="예: 이등병의 편지"></label></div>' +
        '<div class="mb-if-row"><label class="fld"><span>메모</span><input id="vf-memo" type="text" placeholder="예: 앵콜 2곡"></label><label class="fld"><span>테이블</span><select id="vf-table"><option value="">-</option>' + [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15].map(function (n) { return '<option value="' + n + '"' + (String(S.guest ? S.guest.table : '') === String(n) ? ' selected' : '') + '>' + n + '번</option>'; }).join('') + '</select></label></div>' +
        '<div class="err" id="vf-err" role="alert" hidden></div>' +
        '<div class="btnrow"><button class="btn primary sm" type="submit">방문 기록 저장</button><button class="btn ghost sm" type="button" data-act="mb-visit-toggle">취소</button></div>' +
      '</form>' : '';
    var mediaForm = S.mbForm === 'media' ?
      '<form class="mb-inline-form" id="mediaForm" data-act="mb-media-add" novalidate>' +
        '<label class="fld"><span>곡명</span><input id="mf-title" type="text" placeholder="예: 이등병의 편지 (ELF 반주기 녹음)"></label>' +
        '<label class="fld"><span>종류</span><select id="mf-kind"><option value="mp3">ELF MP3 (반주기 녹음)</option><option value="video">공연 영상</option></select></label>' +
        '<div class="fld"><span>파일 선택 (MP3·MP4 등)</span><span class="mb-file-row"><label class="btn ghost sm mb-filebtn">📎 파일 선택<input id="mf-file" type="file" accept="audio/*,video/*" data-mb-file="media-file" hidden></label><span class="mb-file-name" id="mfName">' + (MB_PENDING.mediaFile ? esc(MB_PENDING.mediaFile.name) : '선택 안 함 (데모 음원)') + '</span></span></div>' +
        '<div class="hintbox" style="margin:4px 0 0">파일을 고르지 않으면 <b>데모 음원</b>으로 보관함에 올라가요. 고른 파일은 이 브라우저 세션에서 바로 재생·다운로드할 수 있어요.</div>' +
        '<div class="err" id="mf-err" role="alert" hidden></div>' +
        '<div class="btnrow"><button class="btn primary sm" type="submit">보관함에 올리기</button><button class="btn ghost sm" type="button" data-act="mb-media-toggle">취소</button></div>' +
      '</form>' : '';
    return '<div class="mb-sheet" data-mb-sheet="member" data-member-id="' + esc(m.id) + '">' +
      mbSheetHead('👤 ' + esc(m.name) + ' <span class="mb-gbadge ' + mbGradeClass(g) + '">' + g + '</span>') +
      '<div class="mb-bizcard">' + (m.cardDataUrl ? '<img class="mb-bizcard-img" src="' + m.cardDataUrl + '" alt="' + esc(m.name) + ' 명함 사진">' : mbVirtualCardSvg(m)) + '</div>' +
      '<div class="btnrow"><label class="btn ghost sm mb-filebtn">📷 새 명함 사진 첨부<input type="file" accept="image/*" id="md-card" data-mb-file="member-card" hidden></label>' + (m.cardDataUrl ? '<button class="btn ghost sm" type="button" data-act="mb-card-reset">기본 가상 명함으로 되돌리기</button>' : '') + '</div>' +
      '<div class="mb-info-grid">' +
        '<div><span>전화번호</span><b>' + esc(m.phone) + '</b></div>' +
        '<div><span>최근 접속</span><b>' + (ll ? esc(String(ll.at).slice(0, 10)) + (ll.table ? ' · ' + esc(ll.table) + '번 테이블' : '') + ' (' + (ll.type === 'auto_register' ? '자동 등록' : ll.type === 'register' ? '가입' : '접속') + ')' : '기록 없음') + '</b></div>' +
        '<div><span>매장</span><b>' + esc(MBD.store_name) + ' <small>(' + esc(MBD.store_id) + ')</small></b></div>' +
        '<div><span>등록일</span><b>' + esc(m.createdAt || '-') + '</b></div>' +
      '</div>' +
      '<div class="mb-form-box">' +
        '<label class="fld"><span>소속 / 직함</span><input id="md-org" type="text" value="' + esc(m.org) + '" placeholder="예: 서구 음악학원"></label>' +
        '<label class="fld"><span>애창곡</span><input id="md-fav" type="text" value="' + esc(m.fav) + '" placeholder="예: 이등병의 편지"></label>' +
        '<label class="fld"><span>메모</span><input id="md-memo" type="text" value="' + esc(m.memo) + '" placeholder="예: 주말 저녁 자주 옴"></label>' +
        '<label class="mb-check"><input id="md-consent" type="checkbox"' + (m.consent ? ' checked' : '') + '> <span>개인정보/연락처 수집 동의</span></label>' +
        '<button class="btn ghost sm" type="button" data-act="mb-info-save" id="mbInfoSaveBtn">정보 저장</button>' +
      '</div>' +
      '<div class="mb-sheet-sec">' +
        '<div class="mb-ss-h"><h3>🗓 방문 기록 <span class="cnt" id="mbVisitCount">' + v.length + '회</span></h3><button class="btn primary sm" type="button" data-act="mb-visit-toggle" id="mbVisitToggle">' + (S.mbForm === 'visit' ? '닫기' : '+ 방문 기록 추가') + '</button></div>' +
        visitForm +
        (visSorted.length ? '<ul class="mb-vrows" id="visitRows">' + visSorted.map(function (x) {
          return '<li><span class="mb-vr-d">' + esc(x.date || '') + '</span><span class="mb-vr-b"><b>' + esc(x.song || '노래 미기록') + '</b>' + (x.memo ? ' · ' + esc(x.memo) : '') + (x.table ? ' <span class="mb-vr-t">' + esc(x.table) + '번 테이블</span>' : '') + '</span></li>';
        }).join('') + '</ul>' : '<div class="empty sm" id="visitEmpty">아직 방문 기록이 없어요.</div>') +
      '</div>' +
      '<div class="mb-sheet-sec">' +
        '<div class="mb-ss-h"><h3>🎵 MP3·영상 보관함 <span class="cnt" id="mbMemberMediaCount">' + md.length + '개</span></h3><button class="btn primary sm" type="button" data-act="mb-media-toggle" id="mbMediaToggle">' + (S.mbForm === 'media' ? '닫기' : '+ MP3/영상 업로드') + '</button></div>' +
        mediaForm +
        (medSorted.length ? '<div class="mb-vlist" id="memberMedia">' + medSorted.map(function (x) { return mbMediaCardHtml(x); }).join('') + '</div>' : '<div class="empty sm" id="mediaEmpty">아직 보관된 MP3·영상이 없어요.</div>') +
      '</div>' +
    '</div>';
  }
  function openMbMemberSheet(id, keepForm) {
    var store = currentStore(); if (!store) return;
    mbEnsure(store);
    if (!keepForm) S.mbForm = '';
    var m = mbMemberById(id);
    var html;
    if (!m) html = '<div class="mb-sheet" data-mb-sheet="member">' + mbSheetHead('고객 정보를 찾을 수 없어요') + '<button class="btn ghost" type="button" data-act="close-sheet">닫기</button></div>';
    else html = mbMemberSheetHtml(m);
    openSheet(html, { t: 'mbMember', id: id });
  }
  function mbRedrawSheet() {
    var k = S.sheetKey; if (!k) return;
    if (k.t === 'mbMember') openMbMemberSheet(k.id, true);
    else if (k.t === 'mbBatch') drawMbBatchSheet();
  }
  function openMbAddSheet() {
    var store = currentStore(); if (!store) return;
    mbEnsure(store);
    MB_PENDING.addCard = null;
    var html = '<div class="mb-sheet" data-mb-sheet="addMember">' +
      mbSheetHead('🪪 새 고객·명함 등록') +
      '<p class="sh-sub">사장님이 받은 명함을 바로 멤버십에 등록해요. 이름과 전화번호가 손님의 보관함 열쇠가 됩니다.</p>' +
      '<form class="mb-form" id="addMemberForm" data-act="mb-add-member" novalidate>' +
        '<label class="fld"><span>이름 *</span><input id="am-name" type="text" placeholder="예: 홍길동"></label>' +
        '<label class="fld"><span>전화번호 *</span><input id="am-phone" type="tel" placeholder="010-0000-xxxx"></label>' +
        '<label class="fld"><span>소속 / 직함 (선택)</span><input id="am-org" type="text"></label>' +
        '<label class="fld"><span>애창곡 (선택)</span><input id="am-fav" type="text"></label>' +
        '<label class="fld"><span>메모 (선택)</span><input id="am-memo" type="text"></label>' +
        '<div class="fld"><span>명함 사진 (선택)</span><span class="mb-file-row"><label class="btn ghost sm mb-filebtn">📷 사진 선택<input id="am-card" type="file" accept="image/*" data-mb-file="add-card" hidden></label><span class="mb-file-name" id="amCardName">선택 안 함</span></span></div>' +
        '<div class="mb-card-prev" id="amCardPrev"></div>' +
        '<label class="mb-check"><input id="am-consent" type="checkbox"> <span>개인정보/연락처 수집 동의</span></label>' +
        '<label class="mb-check"><input id="am-visit" type="checkbox" checked> <span>오늘 첫 방문으로 기록</span></label>' +
        '<div class="err" id="am-err" role="alert" hidden></div>' +
        '<div class="btnrow"><button class="btn primary grow" type="submit" id="amSubmitBtn">멤버십 등록</button><button class="btn ghost" type="button" data-act="close-sheet">취소</button></div>' +
      '</form></div>';
    openSheet(html, { t: 'mbAddMember' });
  }
  function mbSheetErr(id, msg) {
    var el = $(id); if (el) { el.textContent = msg; el.hidden = false; }
  }
  function mbSubmitAddMember() {
    var nameT = mbTidy(val('am-name')), digits = mbNormPhone(val('am-phone'));
    if (nameT.length < 2) return mbSheetErr('am-err', '이름을 2자 이상 입력해 주세요.');
    if (!mbValidPhone(digits)) return mbSheetErr('am-err', '전화번호 형식이 올바르지 않아요. 예: 010-0000-xxxx');
    if (mbFindByPhone(digits)) return mbSheetErr('am-err', '이미 등록된 전화번호예요. 고객 목록에서 확인해 주세요.');
    var consent = !!($('am-consent') && $('am-consent').checked);
    if (!consent) return mbSheetErr('am-err', '개인정보/연락처 수집 동의에 체크해 주세요.');
    var addVisit = !!($('am-visit') && $('am-visit').checked);
    var m = mbCreateMember({
      name: nameT, phone: mbFormatPhone(digits), org: mbTidy(val('am-org')), fav: mbTidy(val('am-fav')), memo: mbTidy(val('am-memo')),
      consent: true, cardDataUrl: MB_PENDING.addCard || null, addVisit: addVisit, table: '', visitMemo: '명함 등록'
    });
    mbAddLog('register', m.id, '');
    mbSave();
    S.mbForm = ''; MB_PENDING.addCard = null;
    closeSheet(); render();
    toast(m.name + ' 님을 멤버십에 등록했어요.');
  }
  function mbSubmitVisit() {
    var k = S.sheetKey; var m = (k && k.t === 'mbMember') ? mbMemberById(k.id) : null; if (!m) return;
    var date = val('vf-date') || mbToday();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return mbSheetErr('vf-err', '날짜를 선택해 주세요.');
    var song = mbTidy(val('vf-song')), memo = mbTidy(val('vf-memo')), table = val('vf-table');
    m.visits.push({ id: uid('v'), store_id: MBD.store_id, date: date, song: song, memo: memo, table: String(table || '') });
    mbSave(); S.mbForm = '';
    mbRedrawSheet();
    toast('방문 기록을 추가했어요. (총 ' + m.visits.length + '회)');
  }
  function mbSubmitMedia() {
    var k = S.sheetKey; var m = (k && k.t === 'mbMember') ? mbMemberById(k.id) : null; if (!m) return;
    var title = mbTidy(val('mf-title'));
    var kind = val('mf-kind') === 'video' ? 'video' : 'mp3';
    if (title.length < 1) return mbSheetErr('mf-err', '곡명을 입력해 주세요.');
    var file = MB_PENDING.mediaFile || null;
    var id = uid('x');
    var item = { id: id, store_id: MBD.store_id, title: title, kind: kind, date: mbToday(), fileName: file ? file.name : '', size: file ? file.size : 0, mime: file ? file.type : '', isDemo: !file, source: file ? 'upload' : 'demo' };
    if (file) { try { MB_MEDIA_URLS[id] = URL.createObjectURL(file); } catch (e) { } }
    m.media.push(item);
    mbSave(); S.mbForm = ''; MB_PENDING.mediaFile = null;
    mbRedrawSheet();
    toast(file ? '실제 파일을 보관함에 올렸어요.' : '데모 음원으로 보관함에 올렸어요.');
  }
  function mbSaveInfo() {
    var k = S.sheetKey; var m = (k && k.t === 'mbMember') ? mbMemberById(k.id) : null; if (!m) return;
    m.org = mbTidy(val('md-org')); m.fav = mbTidy(val('md-fav')); m.memo = mbTidy(val('md-memo'));
    m.consent = !!($('md-consent') && $('md-consent').checked);
    mbSave(); mbRedrawSheet(); toast('고객 정보를 저장했어요.');
  }
  function mbCardReset() {
    var k = S.sheetKey; var m = (k && k.t === 'mbMember') ? mbMemberById(k.id) : null; if (!m) return;
    m.cardDataUrl = null; mbSave(); mbRedrawSheet(); toast('기본 가상 명함으로 되돌렸어요.');
  }

  /* ══════════════════════════ 일괄 MP3 → Live7080 가창 로그 자동 매칭 ══════════════════════════
   * 파일명 규칙: YYYYMMDD_순번_곡명.mp3 / YYYY-MM-DD_순번_곡명.mp3 / 순번_곡명.mp3 / 곡명.mp3 (날짜=오늘 또는 파일 수정시각)
   * 1순위 곡명 일치(높음) → 2순위 순번 일치(보통) → 그 외 미매칭(사장님 수동 선택) */
  function mbUsedLogKeys() {
    var set = {};
    (MBD ? MBD.members : []).forEach(function (m) { (m.media || []).forEach(function (x) { if (x.logKey) set[x.logKey] = 1; }); });
    return set;
  }
  function mbPlayLog(store) {
    var used = mbUsedLogKeys();
    var done = requestsOf(store.id).filter(function (r) { return r.status === 'done' && r.done_at; });
    done.sort(function (a, b) { return new Date(a.done_at) - new Date(b.done_at); });
    var seqByDate = {}, out = [];
    done.forEach(function (r) {
      var d = ymd(new Date(r.done_at));
      seqByDate[d] = (seqByDate[d] || 0) + 1;
      var key = store.id + '|' + r.id;
      out.push({
        key: key, id: r.id, played_at: r.done_at, date: d, seq: seqByDate[d],
        table_no: String(r.table_no), guest: r.nickname || '', title: r.title, title_key: mbTitleKey(r.title),
        elf_no: r.elf_no || '', used: !!used[key], memberId: mbMemberByNick(r.nickname)
      });
    });
    return out;
  }
  function mbParseFileName(name, mtime) {
    var base = String(name || '').replace(/\.[A-Za-z0-9]{2,5}$/, '');
    var date = ymd(new Date(mtime || Date.now()));
    var seq = null, title = base;
    var m = base.match(/^(\d{4})[-_]?(\d{2})[-_]?(\d{2})[\s_\-]+(\d{1,3})[\s_\-]+(.+)$/);
    if (m && m[2] >= '01' && m[2] <= '12' && m[3] >= '01' && m[3] <= '31') {
      date = m[1] + '-' + m[2] + '-' + m[3]; seq = Number(m[4]); title = m[5];
    } else {
      m = base.match(/^(\d{1,3})[\s_\-]+(.+)$/);
      if (m) { seq = Number(m[1]); title = m[2]; }
    }
    title = mbTidy(title.replace(/_/g, ' '));
    return { name: String(name || ''), date: date, seq: seq, title: title, title_key: mbTitleKey(title) };
  }
  function mbBatchBuild(store, fileList) {
    mbEnsure(store);
    var log = mbPlayLog(store);
    var parsed = [];
    for (var fi = 0; fi < fileList.length; fi++) {
      var f = fileList[fi] || {};
      var p = mbParseFileName(f.name, f.mtime);
      p.size = Number(f.size) || 0; p.mime = f.mime || '';
      parsed.push(p);
    }
    var byDate = {};
    parsed.forEach(function (x) { (byDate[x.date] = byDate[x.date] || []).push(x); });
    var rows = [];
    Object.keys(byDate).sort().forEach(function (date) {
      var list = byDate[date].slice().sort(function (a, b) { return (a.seq == null ? 999 : a.seq) - (b.seq == null ? 999 : b.seq) || a.name.localeCompare(b.name); });
      var queue = log.filter(function (l) { return l.date === date && !l.used; });
      list.forEach(function (x) {
        var hit = null, conf = 'none';
        if (x.title_key) {
          for (var i = 0; i < queue.length; i++) { if (!queue[i].used && queue[i].title_key === x.title_key) { hit = queue[i]; break; } }
          if (hit) conf = 'high';
        }
        if (!hit && x.seq != null) {
          for (var j = 0; j < queue.length; j++) { if (!queue[j].used && queue[j].seq === x.seq) { hit = queue[j]; break; } }
          if (hit) conf = 'medium';
        }
        if (hit) hit.used = true;
        rows.push({ file: x, log: hit, confidence: conf, memberId: hit ? (hit.memberId || '') : '' });
      });
    });
    return rows;
  }
  function mbBatchDemo() {
    var store = currentStore(); if (!store) return;
    mbEnsure(store);
    var log = mbPlayLog(store).filter(function (l) { return l.date === mbToday() && !l.used; });
    var comp = mbToday().replace(/-/g, '');
    var files = [];
    for (var i = 0; i < Math.min(3, log.length); i++) {
      files.push({ name: comp + '_' + mbPad3(i + 1) + '_' + String(log[i].title).replace(/\s+/g, '') + '.mp3', size: 3200000 + i * 41000, mime: 'audio/mpeg', mtime: Date.now() });
    }
    files.push({ name: comp + '_099_아직부르지않은곡.mp3', size: 2980000, mime: 'audio/mpeg', mtime: Date.now() });
    MB_BATCH = { rows: mbBatchBuild(store, files), storeId: store.id };
    drawMbBatchSheet();
  }
  function drawMbBatchSheet() {
    var store = currentStore(); if (!store || !MB_BATCH) return;
    mbEnsure(store);
    var rows = MB_BATCH.rows;
    var matched = rows.filter(function (r) { return !!r.log; }).length, none = rows.length - matched;
    var members = MBD.members.slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); });
    var rowsHtml = rows.map(function (r, i) {
      var f = r.file, lg = r.log;
      var confLbl = r.confidence === 'high' ? '높음' : r.confidence === 'medium' ? '보통' : '미매칭';
      var opts = '<option value="">— 회원 선택 —</option>' + members.map(function (m) {
        return '<option value="' + esc(m.id) + '"' + (String(r.memberId) === String(m.id) ? ' selected' : '') + '>' + esc(m.name) + ' · ' + esc(m.phone) + '</option>';
      }).join('');
      return '<div class="mb-brow" data-brow="' + i + '" data-conf="' + r.confidence + '">' +
        '<label class="mb-bchk"><input type="checkbox" data-batch-check="' + i + '" checked aria-label="' + esc(f.name) + ' 배정"></label>' +
        '<div class="mb-bmain">' +
          '<div class="mb-bt">' + esc(f.name) + '</div>' +
          '<div class="mb-bs">📅 ' + esc(f.date) + ' · 순번 ' + (f.seq == null ? '—' : f.seq) + ' · 🎵 ' + esc(f.title || '(곡명 없음)') + (f.size ? ' · ' + mbFmtSize(f.size) : '') + '</div>' +
          '<div class="mb-bm ' + (lg ? 'ok' : 'no') + '">' + (lg ? ('→ 매칭: <b>' + esc(lg.table_no) + '번 테이블 · ' + esc(lg.guest || '손님') + ' · ' + esc(hhmm(lg.played_at)) + '</b> · ' + esc(lg.title) + ' · 신뢰도 <b>' + confLbl + '</b>' + (r.confidence === 'medium' && f.title_key !== lg.title_key ? ' (순번 일치 · 곡명 다름)' : '')) : '→ 미매칭 — 손님과 곡명을 직접 골라 주세요.') + '</div>' +
          '<div class="mb-brow-ctl"><label class="mb-bsel"><span>보관함 주인</span><select data-batch-member="' + i + '">' + opts + '</select></label>' +
          (lg ? '' : '<label class="mb-bsel"><span>곡명</span><input type="text" data-batch-title="' + i + '" value="' + esc(f.title || '') + '" placeholder="곡명 입력"></label>') +
          '</div>' +
        '</div></div>';
    }).join('');
    var html = '<div class="mb-sheet" data-mb-sheet="batch">' + mbSheetHead('🎚 일괄 MP3 → 가창 로그 자동 매칭') +
      '<p class="sh-sub">ELF 반주기 녹음 MP3 여러 개를 고르면 파일명에서 <b>날짜·순번·곡명</b>을 읽어 그날 Live7080 가창 로그와 자동 대조합니다. 예: <code>' + esc(mbToday().replace(/-/g, '')) + '_001_곡명.mp3</code></p>' +
      '<div class="mb-bsum" id="mbBatchSummary">파일 <b>' + rows.length + '</b>개 · 자동 매칭 <b>' + matched + '</b>개 · 미매칭 <b>' + none + '</b>개</div>' +
      '<div class="hintbox" style="margin:8px 0">🧪 <b>체험(데모) 모드</b> — 파일 내용은 저장하지 않고 파일명·크기만 보관함에 기록해요. 실서비스에서는 Private Storage에 업로드되고 <code>cafe_media.source = live7080_match</code>로 저장됩니다.</div>' +
      '<div class="mb-blist" id="mbBatchList">' + (rows.length ? rowsHtml : '<div class="empty sm">선택한 MP3 파일이 없어요.</div>') + '</div>' +
      '<div class="btnrow"><button class="btn ghost grow" type="button" data-act="close-sheet">닫기</button><button class="btn primary grow" type="button" data-act="mb-batch-assign" id="mbBatchAssignBtn">✅ 보관함에 일괄 배정</button></div>' +
    '</div>';
    openSheet(html, { t: 'mbBatch' });
  }
  function mbBatchFromFiles(fileList) {
    var store = currentStore(); if (!store) return;
    var files = [];
    for (var i = 0; i < fileList.length; i++) files.push({ name: fileList[i].name, size: fileList[i].size, mime: fileList[i].type, mtime: fileList[i].lastModified || Date.now() });
    if (!files.length) return;
    MB_BATCH = { rows: mbBatchBuild(store, files), storeId: store.id };
    drawMbBatchSheet();
  }
  function mbBatchAssign() {
    var store = currentStore(); if (!store || !MB_BATCH) return;
    mbEnsure(store);
    var rows = MB_BATCH.rows, done = 0, skipped = 0;
    rows.forEach(function (r, i) {
      var chk = document.querySelector('[data-batch-check="' + i + '"]');
      if (chk && !chk.checked) { skipped++; return; }
      var sel = document.querySelector('[data-batch-member="' + i + '"]');
      var mid = sel ? sel.value : r.memberId;
      var m = mid ? mbMemberById(mid) : null;
      if (!m) { skipped++; return; }
      var ti = document.querySelector('[data-batch-title="' + i + '"]');
      var title = r.log ? r.log.title : (ti ? mbTidy(ti.value) : r.file.title);
      if (!title) { skipped++; return; }
      m.media.push({
        id: uid('x'), store_id: MBD.store_id, title: title, kind: 'mp3', date: r.file.date,
        fileName: r.file.name, size: r.file.size || 0, mime: r.file.mime || 'audio/mpeg', isDemo: true,
        source: 'live7080_match', logKey: r.log ? r.log.key : '', createdAt: nowIso()
      });
      done++;
    });
    if (!done) { toast('배정할 곡이 없어요. 보관함 주인(회원)을 먼저 선택해 주세요.'); return; }
    mbSave();
    MB_BATCH = null;
    closeSheet(); render();
    toast('✅ ' + done + '곡을 보관함에 일괄 배정했어요.' + (skipped ? ' (제외 ' + skipped + '개)' : ''));
  }

  /* ══════════════════════════ 손님 — 내 노래 보관함 (존스라이브 멤버십 등록) ══════════════════════════ */
  function guestVaultHtml(store, g) {
    mbEnsure(store);
    var m = S.guestVault ? mbMemberById(S.guestVault) : null;
    if (!m) return guestVaultLoginHtml(store, g);
    return guestVaultLibraryHtml(store, g, m);
  }
  function guestVaultLoginHtml(store, g) {
    var name = mbStoreName(store);
    return '<section class="mb-view mb-vault" data-view="vault" aria-label="내 노래 보관함">' +
      '<div class="card mb-vault-login">' +
        '<div class="mb-vl-ic" aria-hidden="true">🎧</div>' +
        '<h2 id="gvTitle">존스라이브 멤버십 등록</h2>' +
        '<p class="ps">4자리 PIN 없이 <b>이름과 전화번호</b>만 넣으면 등록과 보관함 열기가 끝나요. 이름과 전화번호가 <b>둘 다 일치</b>할 때만 본인 보관함이 열립니다.</p>' +
        (g.table ? '<div class="mb-table-note">📍 <b>' + esc(name) + ' · ' + esc(g.table) + '번 테이블</b>에서 접속했어요. 가입 정보에 매장과 테이블 번호가 자동으로 기록됩니다.</div>' : '') +
        '<form class="mb-form" id="gvForm" data-act="guest-vault-login" novalidate>' +
          '<label class="fld"><span>이름 <em class="mb-req">*</em></span><input id="gv-name" type="text" autocomplete="name" placeholder="예: 홍길동"></label>' +
          '<label class="fld"><span>전화번호 <em class="mb-req">*</em></span><input id="gv-phone" type="tel" autocomplete="tel" placeholder="010-0000-xxxx"></label>' +
          '<div class="err" id="gv-err" role="alert"' + (S.guestVaultErr ? '' : ' hidden') + '>' + esc(S.guestVaultErr || '') + '</div>' +
          '<button class="btn primary xl" type="submit" id="gvLoginBtn">🔓 보관함 열기 · 멤버십 등록</button>' +
        '</form>' +
        '<button class="btn ghost wide sm" type="button" data-act="guest-vault-demo" id="gvDemoBtn">예시로 체험: 김민수(예시) / 010-0000-xxxx</button>' +
        '<p class="fld-note">처음 입력하신 이름·전화번호는 멤버십에 <b>자동 등록</b>되고, 부르신 노래는 사장님이 이 보관함에 올려 드려요. 다른 고객의 파일은 보이지 않아요.</p>' +
      '</div>' +
      '<div class="card"><div class="ct">🎤 노래 신청은 여기에서</div><p class="ps" style="margin-bottom:0">노래를 신청하려면 위 <b>🎤 노래 신청</b> 탭으로 돌아가세요. 접속한 매장·테이블 번호가 그대로 유지됩니다.</p></div>' +
    '</section>';
  }
  function guestVaultLibraryHtml(store, g, m) {
    var grade = mbGradeOf(m);
    var tbl = g.table || mbLastTable(m) || '1';
    var list = (m.media || []).slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); });
    return '<section class="mb-view mb-vault" data-view="vault" aria-label="내 노래 보관함">' +
      (S.guestWelcome ? '<div class="mb-note-ok" id="vaultWelcome" role="status">🎉 ' + esc(S.guestWelcome) + '</div>' : '') +
      '<div class="card mb-vault-head">' +
        '<div class="mb-vh-row"><span class="mb-vh-ic" aria-hidden="true">🎧</span><div class="mb-vh-t"><h2 id="vaultTitle">' + esc(m.name) + ' 님의 보관함</h2><div class="mb-vh-sub"><span class="mb-gbadge ' + mbGradeClass(grade) + '">' + grade + '</span> <span>' + esc(m.phone) + '</span></div></div></div>' +
        '<button class="btn primary wide lg" type="button" data-act="guest-pane" data-pane="sing" id="vaultToSingBtn">🎤 노래 신청하러 가기</button>' +
        '<p class="fld-note">' + esc(tbl) + '번 테이블에서 부르실 노래를 신청해 보세요. 부르신 노래는 사장님이 이 보관함에 올려 드려요.</p>' +
      '</div>' +
      '<div class="mb-sec-h"><h2>🎵 내가 보관 중인 노래</h2><span class="cnt" id="vaultCount">' + list.length + '개 · 나만 볼 수 있어요</span></div>' +
      (list.length ? '<div class="mb-vlist" id="vaultList">' + list.map(function (x) { return mbMediaCardHtml(x); }).join('') + '</div>'
        : '<div class="empty" id="vaultEmpty"><div>🎶</div><p>아직 보관된 노래가 없어요.</p><p class="fld-note">카페에서 ELF 반주기로 노래를 부르고 사장님께 말씀하시면, 녹음 MP3·공연 영상이 여기에 올라옵니다.</p></div>') +
      '<button class="btn ghost" type="button" data-act="guest-vault-logout" id="vaultLogoutBtn">로그아웃</button>' +
      '<p class="foot">이 보관함은 <b>' + esc(m.name) + '</b> 님의 이름·전화번호로 열었을 때만 보이며, 다른 고객의 파일은 보이지 않아요.</p>' +
    '</section>';
  }
  function doGuestVaultLogin() {
    var store = S.guestStore, g = S.guest; if (!store || !g) return;
    mbEnsure(store);
    var nameRaw = val('gv-name'), phoneRaw = val('gv-phone');
    var nameN = mbNormName(nameRaw), digits = mbNormPhone(phoneRaw);
    function gvErr(msg) { S.guestVaultErr = msg; var el = $('gv-err'); if (el) { el.textContent = msg; el.hidden = false; } toast(msg); }
    if (!nameN) return gvErr('이름을 입력해 주세요.');
    if (!digits) return gvErr('전화번호를 입력해 주세요.');
    if (!mbValidPhone(digits)) return gvErr('전화번호 형식이 올바르지 않아요. 예: 010-0000-xxxx');
    if (nameN.length < 2) return gvErr('이름을 2자 이상 입력해 주세요.');
    var m = mbFindByPhone(digits);
    if (m) {
      if (mbNormName(m.name) !== nameN) return gvErr('이름과 전화번호가 일치하지 않아요. 다시 확인해 주세요.');
      mbAddLog('login', m.id, g.table);
      mbSave();
      S.guestVault = m.id; S.guestVaultErr = ''; S.guestWelcome = ''; S.scrollReset = true;
      NAV.replaceNext = true;
      render();
      toast(m.name + ' 님의 보관함을 열었어요.');
      return;
    }
    var mem = mbCreateMember({ name: mbTidy(nameRaw), phone: mbFormatPhone(digits), org: '', fav: '', memo: '내 노래 보관함 첫 접속', consent: true, table: g.table || '', visitMemo: '내 노래 보관함 자동 등록' });
    mbAddLog('auto_register', mem.id, g.table || '');
    mbSave();
    S.guestVault = mem.id; S.guestVaultErr = '';
    S.guestWelcome = '처음 오신 걸 환영해요! ' + mem.name + ' 님을 멤버십에 자동 등록했어요.';
    S.scrollReset = true; NAV.replaceNext = true;
    render();
    toast('처음 오신 손님이라 멤버십에 자동 등록했어요.');
  }
  function guestPane(pane) {
    if (S.view !== 'guest' || !S.guest) return;
    var p = pane === 'vault' ? 'vault' : 'sing';
    mbStopPlayback();
    S.guestPane = p;
    if (p === 'sing') S.guestVaultErr = '';
    S.scrollReset = true;
    render();
  }
  function guestVaultLogout() {
    mbStopPlayback();
    S.guestVault = null; S.guestWelcome = ''; S.guestVaultErr = ''; S.scrollReset = true;
    render();
  }
  /* 손님 보관함도 사장님과 같은 동작(재생/다운로드)을 쓴다 — 보관함 주인이 지금 손님인지만 다르다. */

  /* ══════════════════════════ 손님 화면 (무로그인) ══════════════════════════ */
  function guestPending(store, table) { return pendingOf(store.id, table).length; }
  /* 대기 제한: 실서비스(Supabase)에서는 테이블당 최대 3곡 제한을 그대로 적용하고,
     체험(데모) 모드에서는 검색한 곡을 자유롭게 신청해 볼 수 있도록 제한으로 막지 않습니다. */
  function guestLimitOn() { return S.mode !== 'demo'; }
  function guestBlockReason(store, g) {
    if (!store) return 'nostore';
    if (store.status !== 'active') return 'paused';
    if (!g || !g.table) return 'table';
    if (guestLimitOn() && guestPending(store, g.table) >= maxPending(store)) return 'limit';
    return '';
  }
  function guestStoreNow() { return S.guestStore; }
  function guestLiveHtml() {
    var store = S.guestStore, g = S.guest;
    if (!store) return '<div class="empty">매장을 찾을 수 없어요. QR을 다시 찍어 주세요.</div>';
    var mx = maxPending(store), table = g.table, limitOn = guestLimitOn();
    var pending = table ? guestPending(store, table) : 0;
    var full = table && limitOn && pending >= mx;
    var paused = store.status !== 'active';
    var reqs = requestsOf(store.id);
    var singing = reqs.filter(function (r) { return r.status === 'singing'; })[0] || null;
    var ordered = orderedWaiting(store.id);
    var today = periodDone(store, 'today');
    var ourDone = table ? today.filter(function (r) { return String(r.table_no) === String(table); }).length : 0;
    var myDone = today.filter(function (r) { return r.guest_id === g.guestId; }).length;
    var myWaiting = ordered.filter(function (r) { return r.guest_id === g.guestId; }).length;
    var html = '';
    if (paused) {
      html += '<div class="card" id="pausedNotice" style="border-color:var(--red)"><div class="ct" style="color:var(--red)">⏸ 지금은 노래 신청을 받을 수 없어요</div>' +
        '<p style="margin:0;font-size:13.5px;line-height:1.55"><b>' + esc(store.name) + '</b>이(가) 본사에 의해 <b>일시 정지</b> 상태입니다. 잠시 후 다시 시도해 주세요. 이미 부르신 곡의 순서는 그대로 유지됩니다.</p></div>';
    }
    if (!table) {
      var tc = Math.max(1, Math.min(40, Number(store.table_count) || 15));
      var chips = [];
      for (var i = 1; i <= tc; i++) chips.push('<button type="button" class="chip" data-act="g-table" data-table="' + i + '">' + i + '번</button>');
      html += '<div class="card" id="tablePickCard"><div class="ct">🪑 몇 번 테이블에 앉으셨나요?</div><div class="chips" style="flex-wrap:wrap;overflow:visible;padding-bottom:4px">' + chips.join('') + '</div>' +
        '<div class="fld-note">테이블 번호를 고르면 그 테이블 기준으로 신청·대기 순번을 보여드려요.</div></div>';
    } else {
      var dots = '';
      for (var d = 0; d < (limitOn ? mx : 0); d++) dots += '<i class="' + (d < pending ? 'on' : '') + (full ? ' full' : '') + '"></i>';
      html += '<div class="limitbar" id="guestLimitBar" data-pending="' + pending + '" data-max="' + mx + '" data-limit="' + (limitOn ? '1' : '0') + '"><div class="lb-l">우리 테이블 대기 <span class="lb-n' + (full ? ' full' : '') + '" id="guestPendingBadge">' + (limitOn ? pending + ' / ' + mx + '곡' : pending + '곡') + '</span><div class="fld-note">' + esc(table) + '번 테이블 · ' + (limitOn ? '신청 후 완료되면 1칸이 풀려요' : '체험(데모) 모드 — 대기 제한 없이 자유롭게 신청해 보세요') + '</div></div>' + (limitOn ? '<div class="lb-dots" aria-hidden="true">' + dots + '</div>' : '') + '</div>';
      if (full && !paused) html += '<div class="hintbox warn" id="limitFullNotice"><b>한 테이블당 최대 ' + mx + '곡까지 대기할 수 있어요.</b><br>한 곡 부르신 뒤 다시 신청해 주세요!</div>';
      else if (!limitOn && table && !paused) html += '<div class="hintbox" id="demoFreeNotice">🧪 <b>체험(데모) 모드</b>에서는 대기 제한 없이 곡을 마음껏 신청해 볼 수 있어요. 실서비스에서는 테이블당 ' + mx + '곡이 차면 그 테이블은 다음 곡을 기다려야 해요.</div>';
    }
    html += '<div class="stats" style="margin-bottom:12px"><div class="stat"><span class="q">' + (table ? table + '번 테이블 오늘' : '오늘') + '</span><b>' + ourDone + '곡</b></div><div class="stat"><span class="q">내가 오늘 부른 곡</span><b>' + myDone + '곡</b></div><div class="stat"><span class="q">내가 대기 중</span><b>' + myWaiting + '곡</b></div></div>';
    // NOW
    html += '<div class="card" id="guestNow" style="padding:14px"><div class="ct">🎤 지금 부르는 분 <span class="grow"></span><span class="cnt">실시간</span></div>' +
      (singing ? '<div style="display:flex;align-items:center;gap:12px"><span class="elfno" style="font-size:40px;font-weight:800;color:var(--amber);line-height:1">' + esc(singing.elf_no || '—') + '</span>' +
        '<div style="flex:1;min-width:0"><div style="font-size:17px;font-weight:800;letter-spacing:-.02em">' + esc(singing.title) + (singing.is_encore ? ' <span class="encore-flag">🔥 ENCORE</span>' : '') + '</div>' +
        '<div class="fld-note">' + esc(singing.artist || '') + ' · ' + esc(singing.table_no) + '번 테이블 · ' + esc(singing.nickname || '손님') + ' · 키 ' + keyLabel(singing.key_shift) + '</div></div></div>'
        : '<div class="fld-note">지금은 부르는 곡이 없어요. 첫 곡의 주인공이 되어 보세요!</div>') + '</div>';
    // queue
    html += '<div class="card"><div class="ct">⏭ 신청곡 대기 순번 <span class="grow"></span><span class="cnt">' + ordered.length + '곡 대기</span></div>' +
      (ordered.length ? '<div class="qlist">' + ordered.map(function (r, i) {
        var mine = r.guest_id === g.guestId;
        var sameTable = table && String(r.table_no) === String(table);
        return '<div class="qrow' + (mine ? ' mine' : '') + '" style="padding:8px 10px"><span class="q-pos' + (i === 0 ? ' first' : '') + '">' + (i + 1) + '</span>' +
          '<div class="q-main"><div class="q-t">' + esc(r.title) + (r.is_encore ? ' <span class="encore-flag">🔥 ENCORE</span>' : '') + (mine ? ' <span class="tag t-green">내 신청</span>' : '') + '</div>' +
          '<div class="q-s">' + esc(r.table_no) + '번 테이블 · ' + esc(r.nickname || '손님') + ' · ' + esc(r.artist || '') + (sameTable ? '' : '') + '</div></div>' +
          '<span class="q-no elfno">' + (r.elf_no ? esc(r.elf_no) : '—') + '</span></div>';
      }).join('') + '</div>' : '<div class="empty sm">아직 대기 중인 곡이 없어요. 지금 신청해 보세요!</div>') + '</div>';
    return html;
  }
  function guestResultsHtml() {
    var g = S.guest, store = S.guestStore;
    var q = g.q.trim(), res = g.results;
    var why = guestBlockReason(store, g), blocked = !!why;
    var blockLabel = why === 'paused' ? '일시 정지' : (why === 'table' ? '테이블 먼저' : '신청 불가');
    var blockNote = why === 'paused' ? ' · 매장이 일시 정지 상태예요' : (why === 'table' ? ' · 위에서 테이블 번호를 먼저 골라 주세요' : ' · 지금은 신청할 수 없어요');
    if (!q) return g.field === 'no' ? '<div class="fld-note" style="padding:6px 2px">ELF-919 반주기 곡번호(숫자)를 입력하세요.</div>' : (q.length === 0 && g.field !== 'no' ? '<div class="fld-note" style="padding:6px 2px">노래 제목·가수 이름을 2글자 이상 입력하거나, 곡번호를 넣어 보세요.</div>' : '');
    if (g.loading) return '<div class="search-loading" id="gLoading"><span class="spinner" aria-hidden="true"></span>실시간 ELF-919 전곡에서 찾는 중…</div>';
    if (!res) return '<div class="fld-note" style="padding:6px 2px">검색 중…</div>';
    var fallbackNote = g.error ? '<div class="search-note">실시간 연결이 지연돼 샘플 ' + num(elfSampleCount()) + '곡에서 찾았어요.</div>' : '';
    if (!res.length) return fallbackNote + '<div class="empty sm">‘' + esc(q) + '’ 검색 결과가 없어요. <b>직접 입력 신청</b>으로 접수해 주세요.</div>';
    var rows = res.slice(0, g.live ? 200 : 20).map(function (s, i) {
      return '<button type="button" class="res" data-act="g-pick" data-idx="' + i + '"' + (blocked ? ' disabled' : '') + '><span class="res-no">' + esc(s.elf_no) + '</span>' +
        '<span class="res-main"><span class="res-title">' + esc(s.title) + '</span><span class="res-artist">' + esc(s.artist) + ' · ' + esc(s.genre || s.kind || '') + '</span></span>' +
        '<span class="res-go">' + (blocked ? blockLabel : '신청 ›') + '</span></button>';
    }).join('');
    var head = g.live
      ? '실시간 ELF-919 · ' + elfKindLabel(g.kind) + ' · ' + res.length + '곡' + (g.hasNext ? ' (더 있음)' : '')
      : res.length + '곡 찾았어요';
    var more = (g.live && g.hasNext) ? '<button type="button" class="btn ghost wide sm more-btn" data-act="g-more" id="gMoreBtn"' + (g.moreLoading ? ' disabled' : '') + '>' + (g.moreLoading ? '불러오는 중…' : '＋ 다음 곡 더 보기') + '</button>' : '';
    var tail = blocked ? blockNote : (guestLimitOn() ? ' · 곡을 누르면 신청서가 열려요' : ' · 체험(데모) 모드 · 대기 제한 없이 곡을 누르면 신청서가 열려요');
    return fallbackNote + '<div class="fld-note" style="padding:2px 2px 0">' + head + tail + '</div>' + rows + more;
  }
  function renderGuest(app) {
    var store = S.guestStore, g = S.guest;
    var name = store ? store.name : '매장';
    var pane = S.guestPane === 'vault' ? 'vault' : 'sing';
    document.body.className = pane === 'vault' ? 'no-nav guest-vault' : 'no-nav';
    if (!store) {
      app.innerHTML = '<div class="center-wrap"><div class="center-card"><div class="logo big">7080</div><h1>매장을 찾을 수 없어요</h1><p class="ps">QR 주소의 매장 정보를 확인하지 못했어요. QR을 다시 찍어 주세요.</p><a class="btn wide" href="' + esc(baseUrl()) + '">처음으로</a></div></div>';
      return;
    }
    var badgeTxt = g.table ? '📍 ' + name + ' · ' + g.table + '번 테이블' : '📍 ' + name + ' · 테이블 선택';
    var paneSeg = '<div class="seg mb-pane" role="tablist" aria-label="손님 화면 전환" id="guestPaneSeg">' +
      '<button type="button" role="tab" data-act="guest-pane" data-pane="sing" id="guestSingTab" aria-pressed="' + (pane === 'sing' ? 'true' : 'false') + '">🎤 노래 신청</button>' +
      '<button type="button" role="tab" data-act="guest-pane" data-pane="vault" id="guestVaultTab" aria-pressed="' + (pane === 'vault' ? 'true' : 'false') + '">🎧 내 노래 보관함</button>' +
    '</div>';
    var head = demoBarHtml() +
      '<header class="hd' + (navCanBack() ? ' has-back' : '') + '">' + navBackRowHtml() +
      '<div class="hd-in"><div class="brand"><span class="logo">7080</span><span class="bt">라이브7080</span>' + (S.mode === 'demo' ? '<span class="demo-pill">데모</span>' : '') + '</div>' +
      '<div class="hd-r">' + (S.mode === 'demo' ? '<button class="linkbtn" type="button" data-act="guest-exit">역할 바꾸기</button>' : '') + '</div></div>' +
      '<div class="hd-sub hd-guest-badge"><span class="role-badge rb-guest guest-badge" id="guestTableBadge">' + esc(badgeTxt) + '</span></div></header>';
    var mainOpen = '<main class="wrap" id="guestMain">' + paneSeg;
    if (pane === 'vault') {
      app.innerHTML = head + mainOpen + guestVaultHtml(store, g) + '</main>';
      return;
    }
    var fieldSeg = [['title', '곡명'], ['artist', '가수'], ['no', '곡번호']].map(function (f) {
      return '<button type="button" data-act="g-field" data-field="' + f[0] + '" aria-pressed="' + (g.field === f[0] ? 'true' : 'false') + '">' + f[1] + '</button>';
    }).join('');
    var placeholder = g.field === 'no' ? 'ELF-919 곡번호 (예: 235)' : g.field === 'artist' ? '가수 이름 (예: 이문세)' : '노래 제목 (예: 가로수)';
    var liveOn = elfLiveOn();
    app.innerHTML = head + mainOpen +
      '<div id="guestStatus">' + guestLiveHtml().split('<div class="stats"')[0] + '</div>' +
      '<div class="card" id="guestSearchCard"><div class="ct">🎤 ELF-919 노래 신청 <span class="grow"></span><span class="cnt">' + (liveOn ? 'ELF-919 전곡' : '수록곡 ' + num(catalog().length) + '곡') + '</span></div>' +
      '<div class="elf-mode" id="gElfMode">' + elfModeBadgeHtml() + '</div>' +
      '<div class="seg mini" role="group" aria-label="검색 기준">' + fieldSeg + '</div>' +
      (liveOn ? elfKindSegHtml(g.kind, 'g-kind') : '') +
      '<div class="fld" style="margin-top:8px;margin-bottom:8px"><input id="gQ" type="search" placeholder="' + placeholder + '" autocomplete="off"></div>' +
      '<button class="btn ghost wide sm" type="button" data-act="g-direct-open" id="gDirectBtn"' + (guestRequestBlocked() ? ' disabled' : '') + '>✏️ 직접 입력 신청 (ELF-919에 없는 곡)</button>' +
      '<div class="reslist" id="gResults">' + guestResultsHtml() + '</div></div>' +
      '<div id="guestLive">' + (function () { var h = guestLiveHtml(); var i = h.indexOf('<div class="stats"'); return i >= 0 ? h.slice(i) : ''; })() + '</div>' +
      '<p class="foot">신청한 순서대로 무대에 오릅니다. 대기 순번은 자동으로 새로고침돼요.</p>' +
      '</main>';
    var q = $('gQ');
    if (q) {
      q.value = g.q || '';
      q.addEventListener('input', function () { g.q = q.value; guestSearchNow(false); });
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); g.q = q.value; guestSearchNow(true); } });
    }
  }
  /* 손님 QR 검색 — elfSearchUrl 이 없으면 예전처럼 즉시 로컬 검색, 있으면 디바운스 300ms + 로딩으로 실시간 호출 */
  function guestSearchNow(immediate) {
    var g = S.guest; if (!g) return;
    var q = String(g.q || '').trim();
    clearTimeout(g._timer);
    g.seq = (g.seq || 0) + 1; g.moreLoading = false;
    if (!q || (g.field !== 'no' && q.length < 2)) {
      g.results = null; g.loading = false; g.live = false; g.hasNext = false; g.page = 1; g.error = '';
      updateGuestResults(); return;
    }
    if (!elfLiveOn()) {
      g.results = searchCatalog(q, g.field, 30); g.loading = false; g.live = false; g.hasNext = false; g.page = 1; g.error = '';
      updateGuestResults(); return;
    }
    var seq = g.seq;
    g.loading = true; g.live = false; g.hasNext = false; g.page = 1; g.error = ''; g.results = null;
    updateGuestResults();
    var run = function () { guestRunLive(q, seq); };
    if (immediate) run(); else g._timer = setTimeout(run, ELF_LIVE.DEBOUNCE);
  }
  function guestRunLive(q, seq) {
    var g = S.guest; if (!g || g.seq !== seq) return;
    var field = g.field, kind = g.kind || '0';
    elfSearchFetch(q, field, kind, 1).then(function (data) {
      if (!S.guest || S.guest.seq !== seq) return;
      var g2 = S.guest;
      g2.loading = false; g2.live = true; g2.error = ''; g2.page = 1;
      g2.results = data.songs || []; g2.hasNext = !!data.has_next;
      S.elfLiveState = 'ok';
      updateGuestResults();
    }, function (err) {
      if (!S.guest || S.guest.seq !== seq) return;
      var g2 = S.guest;
      g2.loading = false; g2.live = false; g2.hasNext = false; g2.page = 1;
      g2.error = (err && err.message) ? err.message : '실시간 검색에 연결하지 못했어요.';
      S.elfLiveState = 'fail';
      g2.results = searchCatalogKind(q, field, 30, kind);
      updateGuestResults();
    });
  }
  function guestLoadMore() {
    var g = S.guest; if (!g || !g.live || !g.hasNext || g.loading || g.moreLoading) return;
    var q = String(g.q || '').trim(); if (!q) return;
    var seq = g.seq, nextPage = (g.page || 1) + 1;
    g.moreLoading = true; updateGuestResults();
    elfSearchFetch(q, g.field, g.kind || '0', nextPage).then(function (data) {
      if (!S.guest || S.guest.seq !== seq) return;
      var g2 = S.guest; g2.moreLoading = false; g2.page = nextPage;
      var list = g2.results || (g2.results = []); var have = {}, added = 0;
      list.forEach(function (s) { have[String(s.elf_no)] = 1; });
      (data.songs || []).forEach(function (s) { if (!have[String(s.elf_no)]) { list.push(s); have[String(s.elf_no)] = 1; added++; } });
      g2.hasNext = !!data.has_next; S.elfLiveState = 'ok';
      updateGuestResults();
      if (!added && !g2.hasNext) toast('더 불러올 곡이 없어요 — 여기까지예요.');
    }, function (err) {
      if (!S.guest || S.guest.seq !== seq) return;
      S.guest.moreLoading = false;
      toast('다음 곡을 불러오지 못했어요 — ' + esc((err && err.message) || ''));
      updateGuestResults();
    });
  }
  function updateGuestResults() {
    var box = $('gResults'); if (box) box.innerHTML = guestResultsHtml();
    var db = $('gDirectBtn'); if (db) db.disabled = guestRequestBlocked();
    var row = $('gElfMode'); if (row) row.innerHTML = elfModeBadgeHtml();
  }
  function guestRequestBlocked() {
    return !!guestBlockReason(S.guestStore, S.guest);
  }
  function updateGuestLive() {
    if (S.view !== 'guest') return;
    var st = $('guestStatus'), live = $('guestLive');
    if (!st || !live) return;
    var html = guestLiveHtml();
    var idx = html.indexOf('<div class="stats"');
    st.innerHTML = idx >= 0 ? html.slice(0, idx) : '';
    live.innerHTML = idx >= 0 ? html.slice(idx) : html;
    var badge = $('guestTableBadge'); if (badge) badge.textContent = S.guest.table ? '📍 ' + (S.guestStore ? S.guestStore.name : '') + ' · ' + S.guest.table + '번 테이블' : '📍 ' + (S.guestStore ? S.guestStore.name : '') + ' · 테이블 선택';
    var db = $('gDirectBtn'); if (db) db.disabled = guestRequestBlocked();
    updateGuestResults();
  }
  function openGuestSheet(song) {
    var store = S.guestStore, g = S.guest;
    if (!store) return;
    if (!!store && store.status !== 'active') { toast('지금은 신청을 받을 수 없어요. (매장 일시 정지)'); return; }
    if (!g.table) { toast('먼저 테이블 번호를 선택해 주세요.'); return; }
    var mx = maxPending(store), pending = guestPending(store, g.table), limitOn = guestLimitOn();
    if (limitOn && pending >= mx) { toast('한 테이블당 최대 ' + mx + '곡까지 대기할 수 있어요. 한 곡 부르신 뒤 다시 신청해 주세요!'); return; }
    var lastNick = ''; try { lastNick = localStorage.getItem(LS.NICK) || ''; } catch (e) { }
    S.guestDraft = { mode: song ? 'search' : 'direct', song: song || null, key_shift: 0, nickname: lastNick, memo: '', title: '', artist: '', elf_no: '' };
    var keys = [-3, -2, -1, 0, 1, 2, 3].map(function (k) {
      return '<button type="button" data-act="g-key" data-key="' + k + '" aria-pressed="' + (k === 0 ? 'true' : 'false') + '">' + keyLabel(k) + '</button>';
    }).join('');
    var songBlock = song ? '<div class="card" style="margin-bottom:12px;padding:12px 14px"><div class="ct" style="margin:0 0 4px"><span class="elfno" style="font-size:26px;color:var(--amber)">' + esc(song.elf_no) + '</span> <span>' + esc(song.title) + '</span></div>' +
      '<div class="fld-note">' + esc(song.artist) + ' · ' + esc(song.genre || song.kind || '') + ' · ELF-919 수록곡</div></div>'
      : '<div class="fld"><span>곡명 *</span><input id="g-title" type="text" placeholder="곡 제목을 입력하세요"></div>' +
      '<div class="fld-row"><label class="fld"><span>가수</span><input id="g-artist" type="text" placeholder="가수 (선택)"></label><label class="fld"><span>ELF 번호 (아는 경우)</span><input id="g-elfno" type="text" inputmode="numeric" placeholder="예: 235"></label></div>';
    openSheet(sheetHead('🎤 노래 신청') +
      (limitOn
        ? '<p class="sh-sub">' + esc(store.name) + ' · <b>' + esc(g.table) + '번 테이블</b> · 지금 대기 <b>' + pending + ' / ' + mx + '곡</b> — 신청하면 ' + (pending + 1) + ' / ' + mx + '곡이 돼요.</p>'
        : '<p class="sh-sub">' + esc(store.name) + ' · <b>' + esc(g.table) + '번 테이블</b> · 지금 대기 <b>' + pending + '곡</b> — 체험(데모) 모드에서는 대기 제한 없이 자유롭게 신청해 볼 수 있어요.</p>') +
      '<div id="gErr" class="err" hidden></div>' + songBlock +
      '<label class="fld"><span>닉네임 (선택 — 무대에서 불러드려요)</span><input id="g-nick" type="text" maxlength="16" value="' + esc(lastNick) + '" placeholder="예: 첫잔"></label>' +
      '<div class="fld"><span>키 조정</span><div class="seg mini" id="gKeySeg" role="group">' + keys + '</div></div>' +
      '<label class="fld"><span>응원 메모 (선택)</span><input id="g-memo" type="text" maxlength="60" placeholder="예: 신청합니다! 한 곡 부탁해요~"></label>' +
      '<button class="btn primary xl" type="button" data-act="g-submit" id="gSubmitBtn">🎤 노래 신청하기</button>' +
      '<div class="fld-note" style="text-align:center;margin-top:8px">신청 후에는 대기 순번 화면에서 확인할 수 있어요.</div>',
      { t: 'guest', song: song ? { elf_no: song.elf_no, title: song.title, artist: song.artist || '', genre: song.genre || song.kind || '' } : null });
  }
  async function actGuestSubmit() {
    var store = S.guestStore, g = S.guest, d = S.guestDraft; if (!store || !g || !d) return;
    var err = $('gErr'); function showErr(m) { if (err) { err.textContent = m; err.hidden = false; } toast(m); }
    if (store.status !== 'active') { showErr('매장이 일시 정지 상태라 지금은 신청할 수 없어요.'); return; }
    var mx = maxPending(store), pending = guestPending(store, g.table);
    if (guestLimitOn() && pending >= mx) { showErr('한 테이블당 최대 ' + mx + '곡까지 대기할 수 있어요. 한 곡 부르신 뒤 다시 신청해 주세요!'); updateGuestLive(); return; }
    var title, artist, elf_no;
    if (d.mode === 'search' && d.song) { title = d.song.title; artist = d.song.artist || ''; elf_no = d.song.elf_no || ''; }
    else { title = val('g-title'); artist = val('g-artist'); elf_no = val('g-elfno').replace(/[^0-9]/g, ''); }
    if (!title) { showErr('곡 제목을 입력해 주세요.'); return; }
    var nick = val('g-nick') || '손님'; var memo = val('g-memo');
    try { localStorage.setItem(LS.NICK, nick); } catch (e) { }
    var btn = $('gSubmitBtn'); if (btn) { btn.disabled = true; btn.textContent = '신청 접수 중…'; }
    var maxSort = 0; orderedWaiting(store.id, false).forEach(function (r) { maxSort = Math.max(maxSort, Number(r.sort_no) || 0); });
    var row = {
      id: uid('r'), store_id: store.id, table_no: String(g.table), guest_id: g.guestId, nickname: nick,
      elf_no: elf_no, title: title, artist: artist, genre: '신청', key_shift: Number(d.key_shift) || 0, memo: memo,
      status: 'waiting', is_encore: false, pay_status: 'postpaid', pay_method: '',
      requested_at: nowIso(), started_at: null, done_at: null, sort_no: maxSort + 10
    };
    var res = await opInsertRequest(row);
    if (!res.ok) {
      if (btn) { btn.disabled = false; btn.textContent = '🎤 노래 신청하기'; }
      showErr('신청하지 못했어요: ' + (res.error || '잠시 후 다시 시도해 주세요.'));
      if (S.mode === 'supa') { await refreshGuestData(); }
      return;
    }
    closeSheet(); S.guestDraft = null;
    if (S.mode === 'demo') refreshDemo();
    if (S.mode === 'supa') await refreshGuestData();
    var ord = orderedWaiting(store.id);
    var pos = ord.findIndex(function (r) { return res.row && r.id === res.row.id; }) + 1;
    updateGuestLive();
    toast('🎤 신청 완료! ' + (pos > 0 ? '대기 ' + pos + '번' : '대기열에 넣었어요'));
  }
  async function refreshGuestData() {
    if (S.mode === 'demo') { refreshDemo(); S.guestStore = storeBySlug(S.guest.slug); return; }
    await supaLoadPublic(S.guest.slug); S.guestStore = storeBySlug(S.guest.slug);
  }

  /* ══════════════════════════ 무대 전광판 (TV 16:9) ══════════════════════════ */
  /* ══════════════════════════ 공기계 TV 전광판 — 🔆 화면 항상 켜짐 (Screen Wake Lock API) ══════════════════════════
   * · navigator.wakeLock.request('screen') 으로 전광판 화면이 꺼지지 않게 유지한다.
   * · 미지원/권한 거부 때도 오류 없이 "설정 → 화면 꺼짐 시간을 늘려 주세요" 안내만 남긴다.
   * · visibilitychange 로 화면에 다시 돌아오면 활성 상태일 때 자동으로 다시 요청한다. */
  function wlSupported() { return !!(typeof navigator !== 'undefined' && navigator.wakeLock && typeof navigator.wakeLock.request === 'function'); }
  function wlBadgeText() { return WL.state === 'on' ? '켜짐 유지 중' : '기본'; }
  function wlBtnHtml() {
    return '<button type="button" class="b-wake-btn" id="wakeLockBtn" data-act="wakelock-toggle" aria-pressed="' + (WL.state === 'on' ? 'true' : 'false') + '" title="전광판 화면이 꺼지지 않게 유지 (Screen Wake Lock)">🔆 화면 항상 켜짐</button>';
  }
  function wlBadgeHtml() { return '<span class="b-wake-badge' + (WL.state === 'on' ? ' on' : '') + '" id="wakeLockBadge">' + wlBadgeText() + '</span>'; }
  function wlNoteHtml() { return '<span class="b-wake-note" id="wakeLockNote" role="status"' + (WL.note ? '' : ' hidden') + '>' + esc(WL.note || '') + '</span>'; }
  function wlPaint() {
    var b = $('wakeLockBtn'); if (b) { b.setAttribute('aria-pressed', WL.state === 'on' ? 'true' : 'false'); b.classList.toggle('on', WL.state === 'on'); }
    var bd = $('wakeLockBadge'); if (bd) { bd.textContent = wlBadgeText(); bd.classList.toggle('on', WL.state === 'on'); }
    var nt = $('wakeLockNote'); if (nt) { nt.textContent = WL.note || ''; nt.hidden = !WL.note; }
  }
  function wlEnsure() {
    if (!wlSupported()) {
      WL.state = 'off'; WL.want = false;
      WL.note = '이 브라우저는 화면 항상 켜짐을 지원하지 않아요. 설정 → 화면 꺼짐 시간을 늘려 주세요.';
      wlPaint(); return Promise.resolve(false);
    }
    WL.requests++;
    var req;
    try { req = navigator.wakeLock.request('screen'); } catch (e) { req = Promise.reject(e); }
    return Promise.resolve(req).then(function (lock) {
      WL.lock = lock; WL.state = 'on'; WL.note = ''; WL.want = true;
      try {
        lock.addEventListener('release', function () {
          if (WL.lock !== lock) return;
          WL.lock = null; WL.state = 'off';
          wlPaint();
        });
      } catch (e) { }
      wlPaint(); return true;
    }, function () {
      WL.lock = null; WL.state = 'off'; WL.want = false;
      WL.note = '화면 항상 켜짐을 켜지 못했어요. 설정 → 화면 꺼짐 시간을 늘려 주세요.';
      wlPaint(); return false;
    });
  }
  function wlToggle() {
    if (WL.state === 'on' || WL.want) {
      WL.want = false; WL.note = '';
      var l = WL.lock; WL.lock = null; WL.state = 'off';
      if (l) { try { WL.releases++; var p = l.release(); if (p && p.catch) p.catch(function () { }); } catch (e) { } }
      wlPaint();
      toast('화면 항상 켜짐을 껐어요 — 기기 설정의 화면 꺼짐 시간이 적용됩니다.');
      return;
    }
    WL.want = true;
    wlEnsure().then(function (ok) {
      if (ok) toast('🔆 화면 항상 켜짐 — 전광판 화면이 꺼지지 않아요.');
      else toast('화면 항상 켜짐을 켤 수 없어요. 설정 → 화면 꺼짐 시간을 늘려 주세요.');
    });
  }
  /* 화면에 다시 돌아오면(visibilitychange) 활성 상태(WL.want)일 때 자동 재요청 */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && S.view === 'board' && WL.want && WL.state !== 'on') wlEnsure();
  });

  function boardSig(store) {
    var reqs = requestsOf(store.id).filter(function (r) { return r.status === 'singing' || r.status === 'waiting'; });
    var ord = orderedWaiting(store.id);
    return JSON.stringify([store.status, store.name, store.fair_mode, requestsOf(store.id).filter(function (r) { return r.status === 'singing'; }).map(function (r) { return [r.id, r.is_encore, r.title]; }), ord.map(function (r) { return [r.id, r.table_no, r.nickname, r.title, r.artist, r.elf_no, r.is_encore]; })]);
  }
  function boardHtml(store) {
    var reqs = requestsOf(store.id);
    var singing = reqs.filter(function (r) { return r.status === 'singing'; })[0] || null;
    var ord = orderedWaiting(store.id);
    var next = ord[0] || null, rest = ord.slice(1, 8);
    var nowBlock;
    if (singing) {
      nowBlock = '<div class="b-now-body"><div class="b-now-no">' + (singing.elf_no ? esc(singing.elf_no) : '직접곡') + '</div><div class="b-now-info">' +
        '<div class="b-now-title">' + esc(singing.title) + '</div><div class="b-now-artist">' + esc(singing.artist || '가수 미상') + '</div>' +
        '<div class="b-now-meta"><span class="b-chip tbl">' + esc(singing.table_no) + '번 테이블</span><span class="b-chip">🎤 ' + esc(singing.nickname || '손님') + '</span>' +
        (singing.is_encore ? '<span class="b-chip encore">🔥 ENCORE</span>' : '') + '<span class="b-chip">키 ' + keyLabel(singing.key_shift) + '</span></div>' +
        (singing.memo ? '<div class="b-now-memo">“' + esc(singing.memo) + '”</div>' : '') + '</div></div>';
    } else {
      nowBlock = '<div class="b-now-body"><div class="b-now-no is-empty">' + (next ? '잠시 후 ' + esc(next.table_no) + '번 테이블 ' + esc(next.nickname || '손님') + '님 차례!' : '다음 곡을 기다리는 중입니다') + '</div></div>';
    }
    var nextBlock = next ? '<span class="b-next-pos">1</span><div class="b-next-main"><div class="b-next-title">' + esc(next.title) + (next.is_encore ? ' <span class="b-chip encore" style="font-size:.5em;vertical-align:middle">🔥 ENCORE</span>' : '') + '</div>' +
      '<div class="b-next-sub">' + esc(next.table_no) + '번 테이블 · ' + esc(next.nickname || '손님') + ' · ' + esc(next.artist || '') + '</div></div><span class="b-next-no">' + (next.elf_no ? esc(next.elf_no) : '—') + '</span>'
      : '<div class="b-next-main"><div class="b-next-sub" style="opacity:.8">대기 중인 곡이 없어요 — 다음 신청을 기다립니다</div></div>';
    var rows = rest.length ? rest.map(function (r, i) {
      return '<div class="b-row"><span class="b-pos">' + (i + 2) + '</span><span class="b-who">' + esc(r.table_no) + '번 · ' + esc(r.nickname || '손님') + '</span>' +
        '<span class="b-song">' + esc(r.title) + '<i>' + esc(r.artist || '') + '</i></span>' + (r.is_encore ? '<span class="b-enc">🔥 ENCORE</span>' : '') +
        '<span class="b-no">' + (r.elf_no ? esc(r.elf_no) : '—') + '</span></div>';
    }).join('') : '<div class="b-empty">대기 리스트가 비어 있어요 — 지금 신청해 보세요!</div>';
    return '<div class="b-top"><div class="b-brand"><span class="b-logo">7080</span><div><h1>라이브7080</h1><div class="b-store">' + esc(store.name) + ' · 무대 전광판</div></div></div>' +
      '<div class="b-r"><div class="b-wake" id="wakeLockBox">' + wlBtnHtml() + wlBadgeHtml() + wlNoteHtml() + '</div><span class="b-live"><i></i>LIVE</span><span class="b-clock" id="bClock">' + currentClock() + '</span></div></div>' +
      '<div class="b-main"><div class="b-left">' +
      '<div class="b-now"><div class="b-now-lbl"><span class="b-dot"></span>🎤 NOW · 지금 부르는 분</div>' + nowBlock + '</div>' +
      '<div class="b-next"><div class="b-next-lbl"><b>⏭ NEXT</b><span>준비해 주세요!</span></div>' + nextBlock + '</div>' +
      '<div class="b-list"><div class="b-list-h"><span>대기 리스트 · 2번~8번</span><span>' + (ord.length ? '총 ' + ord.length + '곡 대기 중' : '') + '</span></div><div class="b-rows">' + rows + '</div></div>' +
      '</div><div class="b-right"><div class="b-qr"><h2>📱 핸드폰으로 찍어서<span>노래 신청하세요!</span></h2><div class="b-qr-svg">' + qrSvg(guestUrl(store.slug, '')) + '</div>' +
      '<div class="b-qr-cap">카메라로 QR을 찍으면 신청 화면이 바로 열려요<br>(테이블 번호는 화면에서 선택)</div></div></div></div>' +
      (store.status !== 'active' ? '<div class="b-paused"><b>⏸ 일시 정지된 매장입니다</b><span>본사에서 다시 활성화하면 신청을 받을 수 있어요.</span></div>' : '');
  }
  function currentClock() { var d = new Date(); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); }
  function renderBoard(app) {
    var store = storeBySlug(S.boardSlug) || S.boardStore;
    if (!store) { app.innerHTML = '<div class="board"><div class="b-paused"><b>매장을 찾을 수 없어요</b><span>주소의 store 값을 확인해 주세요. (?mode=board&store=jones)</span></div></div>'; return; }
    S.boardStore = store;
    var sig = boardSig(store);
    if (sig === S.boardSig && app.querySelector('.board')) return;
    S.boardSig = sig;
    app.innerHTML = '<div class="board" data-board-store="' + esc(store.slug) + '">' + boardHtml(store) + '</div>';
  }
  function startBoardTicker() {
    if (S._boardTimer) clearInterval(S._boardTimer);
    if (S._boardClock) clearInterval(S._boardClock);
    S._boardClock = setInterval(function () { var c = $('bClock'); if (c) c.textContent = currentClock(); }, 1000);
    S._boardTimer = setInterval(async function () {
      if (S.view !== 'board') return;
      if (S.mode === 'demo') { refreshDemo(); S.boardStore = storeBySlug(S.boardSlug); render(); }
      else if (S.supa) { var ok = await supaLoadPublic(S.boardSlug); if (ok) { S.boardStore = storeBySlug(S.boardSlug); render(); } }
    }, 1200);
  }

  /* ───────────────────────────── 폴링·storage 동기화 ───────────────────────────── */
  function startPoll() {
    if (S._pollTimer) clearInterval(S._pollTimer);
    S._pollTimer = setInterval(async function () {
      if (S.view === 'guest') {
        if (S.mode === 'demo') { refreshDemo(); S.guestStore = storeBySlug(S.guest.slug); if (S.guestStore) updateGuestLive(); }
        else if (S.supa) { var ok = await supaLoadPublic(S.guest.slug); if (ok) { S.guestStore = storeBySlug(S.guest.slug); updateGuestLive(); } }
      } else if (S.view === 'app' && S.mode === 'demo') {
        var editing = navIsEditing(document.activeElement);
        if (S.role === 'store_owner' || S.role === 'staff') { refreshDemo(); if (!document.querySelector('.sheet') && !editing) render(); }
        else if (S.role === 'platform_owner') { refreshDemo(); if (!document.querySelector('.sheet') && !editing) render(); }
      }
    }, 2400);
  }
  window.addEventListener('storage', function (e) {
    if (!e.key) return;
    /* 멤버십 데이터(사장님 화면 ↔ 손님 보관함, 다른 탭) 실시간 동기화 */
    if (e.key.indexOf(MB_LS) === 0 && S.mode === 'demo') {
      var mst = null;
      if (S.view === 'guest') mst = S.guestStore;
      else if (S.view === 'app' && S.role === 'store_owner') mst = currentStore();
      if (!mst) return;
      if (MBD && e.key !== mbLsKey(mbStoreId(mst))) return;
      mbReload(mst);
      if (S.view === 'guest') { if (S.guestPane === 'vault' && !document.querySelector('.sheet')) render(); return; }
      if (S.mb && !document.querySelector('.sheet') && !navIsEditing(document.activeElement)) render();
      return;
    }
    if (e.key !== LS.DEMO) return;
    if (S.mode !== 'demo') return;
    refreshDemo();
    if (S.view === 'board') { S.boardStore = storeBySlug(S.boardSlug); S.boardSig = ''; render(); return; }
    if (S.view === 'guest') { S.guestStore = storeBySlug(S.guest.slug); updateGuestLive(); return; }
    if (S.view === 'app' && !document.querySelector('.sheet')) render();
  });

  /* ───────────────────────────── 시트: 역할 전환 ───────────────────────────── */
  function openRoleSheet() {
    var opts = [];
    if (S.mode === 'demo') {
      opts = [
        { role: 'platform_owner', store: '', title: '본사 관리자', desc: '입점 협력사 관리 · 정산·요금 · ELF-919 곡 DB' },
        { role: 'store_owner', store: 'jones', title: '사장님 · 존스뮤직라이브카페', desc: '진행 콘솔 · 가창 집계 · 테이블 정산 · 순백색 QR · 이용료 · 매장 설정' },
        { role: 'staff', store: 'jones', title: '마스터(진행 콘솔) · 존스뮤직라이브카페', desc: 'NOW · NEXT · 대기 · 🔥 앵콜 · 📺 전광판만 (정산·요금·매출·QR 숨김)' },
        { role: 'store_owner', store: 'a7080', title: '사장님 · A 7080 (예시)', desc: '체험용 매장 — 3곡 10,000원 요금제' },
        { role: 'staff', store: 'a7080', title: '마스터(진행 콘솔) · A 7080 (예시)', desc: '체험용 매장 마스터 콘솔' },
        { role: 'store_owner', store: 'b7080', title: '사장님 · B 7080 (예시) · ⏸ 정지', desc: '본사가 일시 정지한 체험 매장' },
        { role: 'guest', store: 'jones', table: '3', title: '손님 화면 · 존스뮤직라이브카페 3번 테이블', desc: '무로그인 QR 신청 화면 미리보기' }
      ];
    }
    var list = opts.map(function (o) {
      var cur = (S.role === o.role && String(S.storeId || '') === String(o.store) && S.view === 'app') || (o.role === 'guest' && S.view === 'guest');
      var cls = o.role === 'platform_owner' ? 'rb-platform' : o.role === 'store_owner' ? 'rb-owner' : o.role === 'staff' ? 'rb-staff' : 'rb-guest';
      return '<button type="button" class="roleopt" data-act="role-pick" data-role="' + o.role + '" data-store="' + esc(o.store) + '" data-table="' + esc(o.table || '') + '" aria-pressed="' + (cur ? 'true' : 'false') + '">' +
        '<div class="ro-top"><span class="badge ' + cls + '">' + (o.role === 'platform_owner' ? '본사' : o.role === 'store_owner' ? '사장님' : o.role === 'staff' ? '마스터' : '손님') + '</span><b>' + esc(o.title) + '</b>' + (cur ? '<span class="ro-cur">지금 보는 중</span>' : '') + '</div>' +
        '<div class="ro-desc">' + esc(o.desc) + '</div></button>';
    }).join('');
    var supaBlock = S.mode === 'supa' ? '<div class="divider"></div><div class="fld-note" style="margin-bottom:8px">로그인: ' + esc(S.authEmail || '') + '</div><button class="btn ghost wide" type="button" data-act="logout">로그아웃</button>' : '';
    openSheet(sheetHead('역할 바꾸기 (데모)') +
      '<p class="sh-sub">체험 모드에서는 아래 역할을 자유롭게 오가며 화면을 확인할 수 있어요. 실제 서비스에서는 계정 권한(RLS)으로 자동 결정됩니다.</p>' +
      '<div class="rolelist">' + list + '</div>' + supaBlock, { t: 'role' });
  }
  function pickRole(ds) {
    closeSheet(true);
    S.guestDraft = null; S.encoreDraft = null;
    mbStopPlayback();
    S.mb = null; S.mbForm = ''; S.mbResetArmed = false; S.guestPane = 'sing'; S.guestVault = null; S.guestVaultErr = ''; S.guestWelcome = '';
    if (ds.role === 'guest') {
      S.view = 'guest'; S.guestSlug = ds.store || 'jones'; S.guestTable = ds.table || '';
      S.guestStore = storeBySlug(S.guestSlug);
      S.guest = newGuestState(S.guestSlug, S.guestTable);
      NAV.replaceNext = true; // 역할 시트 자리를 새 화면(손님 ?store=… 주소)으로 교체
      S.scrollReset = true; render(); startPoll(); return;
    }
    S.view = 'app'; S.role = ds.role; S.storeId = ds.store || null; S.consoleAsPlatform = false;
    S.tab = (TABS[ds.role] && TABS[ds.role][0].id) || 'stores';
    if (S.mode === 'demo' && S.role !== 'platform_owner') refreshDemo();
    NAV.replaceNext = true; // 역할 시트 자리를 새 역할 화면으로 교체 → 뒤로가기 = 이전 화면
    S.scrollReset = true; render();
  }

  /* ───────────────────────────── 시트: 협력사 추가·수정 ───────────────────────────── */
  function openStoreEditSheet(id) {
    var s = storeById(id); if (!s) return;
    var p = S.pricing || {};
    openSheet(sheetHead('요금·요금제 — ' + esc(s.name)) +
      '<div class="err" id="seErr" hidden></div>' +
      '<label class="fld"><span>매장명</span><input id="se-name" type="text" value="' + esc(s.name) + '"></label>' +
      '<label class="fld"><span>요금제</span><select id="se-plan">' +
      [['basic', '월 정액제 베이직 — 월 ' + money(p.basic_fee != null ? p.basic_fee : 30000)], ['pro', '월 정액제 프로 — 월 ' + money(p.pro_fee != null ? p.pro_fee : 50000)], ['setup', '초기 셋업비 ' + money(p.setup_fee != null ? p.setup_fee : 100000) + ' + 월 ' + money(p.setup_monthly_fee != null ? p.setup_monthly_fee : 20000)]].map(function (o) {
        return '<option value="' + o[0] + '"' + (s.plan === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label>' +
      '<div class="fld-row"><label class="fld"><span>월 이용료 (원)</span><input id="se-fee" type="number" inputmode="numeric" value="' + (s.monthly_fee || 0) + '"></label>' +
      '<label class="fld"><span>초기 셋업비 (원)</span><input id="se-setup" type="number" inputmode="numeric" value="' + (s.setup_fee || 0) + '"></label></div>' +
      '<div class="fld-row"><label class="fld"><span>테이블 수</span><input id="se-tables" type="number" min="1" max="40" value="' + (s.table_count || 15) + '"></label>' +
      '<label class="fld"><span>최대 대기 곡 수 (1~5)</span><input id="se-max" type="number" min="1" max="5" value="' + maxPending(s) + '"></label></div>' +
      '<div class="fld-note">요금제를 바꾸면 위 금액이 요금 설정 값으로 자동 입력됩니다. 직접 고쳐도 됩니다.</div>' +
      '<div class="btnrow"><button class="btn ghost grow" type="button" data-act="close-sheet">취소</button><button class="btn primary grow" type="button" data-act="save-store" data-id="' + esc(id) + '">저장</button></div>', { t: 'storeEdit', id: id });
    var planSel = $('se-plan');
    if (planSel) planSel.addEventListener('change', function () {
      var v = planSel.value, p2 = S.pricing || {};
      if (v === 'basic') { $('se-fee').value = p2.basic_fee != null ? p2.basic_fee : 30000; $('se-setup').value = 0; }
      else if (v === 'pro') { $('se-fee').value = p2.pro_fee != null ? p2.pro_fee : 50000; $('se-setup').value = 0; }
      else { $('se-fee').value = p2.setup_monthly_fee != null ? p2.setup_monthly_fee : 20000; $('se-setup').value = p2.setup_fee != null ? p2.setup_fee : 100000; }
    });
  }
  function openStoreAddSheet() {
    var p = S.pricing || {};
    openSheet(sheetHead('입점 협력사 추가') +
      '<div class="err" id="saErr" hidden></div>' +
      '<label class="fld"><span>매장명 *</span><input id="sa-name" type="text" placeholder="예: C 7080 (예시)"></label>' +
      '<label class="fld"><span>QR 주소 슬러그 *</span><input id="sa-slug" type="text" placeholder="예: c7080 (영문·숫자)"></label>' +
      '<label class="fld"><span>요금제</span><select id="sa-plan"><option value="basic">월 정액제 베이직 — 월 ' + money(p.basic_fee != null ? p.basic_fee : 30000) + '</option><option value="pro" selected>월 정액제 프로 — 월 ' + money(p.pro_fee != null ? p.pro_fee : 50000) + '</option><option value="setup">초기 셋업비 + 월 관리비</option></select></label>' +
      '<div class="btnrow"><button class="btn ghost grow" type="button" data-act="close-sheet">취소</button><button class="btn primary grow" type="button" data-act="create-store">등록</button></div>', { t: 'storeAdd' });
  }
  async function actCreateStore() {
    var name = val('sa-name'), slug = val('sa-slug').toLowerCase().replace(/[^a-z0-9-]/g, '');
    var Err = $('saErr'); function err(m) { if (Err) { Err.textContent = m; Err.hidden = false; } }
    if (!name) return err('매장명을 입력해 주세요.');
    if (!slug) return err('슬러그를 영문·숫자로 입력해 주세요.');
    if (storeBySlug(slug)) return err('이미 쓰고 있는 슬러그예요.');
    var plan = val('sa-plan'), p = S.pricing || {};
    var fee = plan === 'basic' ? (p.basic_fee != null ? p.basic_fee : 30000) : plan === 'pro' ? (p.pro_fee != null ? p.pro_fee : 50000) : (p.setup_monthly_fee != null ? p.setup_monthly_fee : 20000);
    var setup = plan === 'setup' ? (p.setup_fee != null ? p.setup_fee : 100000) : 0;
    if (S.mode === 'demo') {
      var st = { id: slug, slug: slug, name: name, plan: plan, monthly_fee: fee, setup_fee: setup, status: 'active', fair_mode: true, max_pending_per_table: 3, table_count: 15, bundle_songs: 2, bundle_price: 10000, single_price: 4000, created_at: nowIso() };
      S.demoState.stores.push(st);
      S.demoState.payments.push({ id: uid('pay'), store_id: slug, month: S.month, amount: fee, status: 'unpaid' });
      persistDemo(); closeSheet(); render(); toast('🏪 ' + name + ' 입점 등록 완료!'); return;
    }
    var r = await S.supa.from('stores').insert({ slug: slug, name: name, plan: plan, monthly_fee: fee, setup_fee: setup, status: 'active', fair_mode: true, max_pending_per_table: 3, table_count: 15, bundle_songs: 2, bundle_price: 10000, single_price: 4000 });
    if (r.error) return err('등록 실패: ' + r.error.message);
    closeSheet(); await reloadSupa(); toast('🏪 ' + name + ' 입점 등록 완료!');
  }
  function openCatalogAddSheet() {
    openSheet(sheetHead('ELF-919 수록곡 수동 추가') +
      '<div class="err" id="caErr" hidden></div>' +
      '<div class="fld-row"><label class="fld"><span>ELF 곡번호 *</span><input id="ca-no" type="text" inputmode="numeric" placeholder="예: 99999"></label>' +
      '<label class="fld"><span>장르</span><select id="ca-genre"><option>7080</option><option>트로트</option><option>7080 록</option><option>7080 포크·발라드</option><option>팝송</option><option>찬송가</option></select></label></div>' +
      '<label class="fld"><span>곡명 *</span><input id="ca-title" type="text" placeholder="곡 제목"></label>' +
      '<label class="fld"><span>가수</span><input id="ca-artist" type="text" placeholder="가수 이름"></label>' +
      '<div class="btnrow"><button class="btn ghost grow" type="button" data-act="close-sheet">취소</button><button class="btn primary grow" type="button" data-act="save-catalog-add">추가</button></div>', { t: 'catalogAdd' });
  }
  async function actSaveCatalogAdd() {
    var no = val('ca-no').replace(/[^0-9]/g, ''), title = val('ca-title'), artist = val('ca-artist'), genre = val('ca-genre') || '7080';
    var Err = $('caErr'); function err(m) { if (Err) { Err.textContent = m; Err.hidden = false; } }
    if (!no) return err('ELF 곡번호를 숫자로 입력해 주세요.');
    if (!title) return err('곡명을 입력해 주세요.');
    if (ELF_MAP[no]) return err('이미 ELF-919 카탈로그에 있는 곡번호예요: ' + ELF_MAP[no].title);
    var row = { elf_no: no, title: title, artist: artist, genre: genre, kind: genre === '팝송' ? '팝송' : '한국', default_key: '원키', update_ver: '수동', source: 'manual', is_custom: true };
    if (S.mode === 'demo') { S.demoState.catalogExtra.push(row); persistDemo(); closeSheet(); render(); toast('🎵 ' + title + ' 수동 추가 완료'); return; }
    var r = await S.supa.from('songs_catalog').insert(row);
    if (r.error) return err('추가 실패: ' + r.error.message);
    closeSheet(); await reloadSupa(); toast('🎵 ' + title + ' 수동 추가 완료');
  }

  /* ───────────────────────────── 시트: 🔥 앵콜 추가 (2탭·3초 컷) ───────────────────────────── */
  function recentSongForEncore(store) {
    var singing = requestsOf(store.id).filter(function (r) { return r.status === 'singing'; })[0];
    if (singing) return singing;
    if (S.lastDone && String(S.lastDone.store_id) === String(store.id)) {
      var ld = findReq(S.lastDone.id); if (ld) return ld;
      return S.lastDone;
    }
    var done = periodDone(store, 'today');
    return done.length ? done[done.length - 1] : null;
  }
  function openEncoreSheet(from) {
    var store = currentStore(); if (!store) return;
    var singing = requestsOf(store.id).filter(function (r) { return r.status === 'singing'; })[0] || null;
    var recent = recentSongForEncore(store);
    var base = from === 'now' && singing ? singing : (from === 'done' && S.lastDone ? S.lastDone : (singing || recent || null));
    if (from === 'done' && S.lastDone) { var ld = findReq(S.lastDone.id); if (ld) recent = ld; else recent = S.lastDone; }
    var table = base ? String(base.table_no) : '1';
    var nick = base ? (base.nickname || '손님') : '손님';
    S.encoreDraft = { from: from || 'none', store_id: store.id, table: table, nickname: nick, song: null, query: '', field: 'title', kind: '0', results: null, loading: false, live: false, hasNext: false, page: 1, error: '', moreLoading: false, seq: 0, recent: recent ? { elf_no: recent.elf_no, title: recent.title, artist: recent.artist || '', table_no: base ? base.table_no : table, nickname: base ? base.nickname : nick } : null };
    drawEncoreSheet();
  }
  function drawEncoreSheet() {
    var store = currentStore(), d = S.encoreDraft; if (!store || !d) return;
    var mx = maxPending(store);
    var rec = d.recent;
    var recentBtn = rec ? '<button type="button" class="btn encore wide lg" data-act="encore-again" style="margin-bottom:10px">🔁 방금 곡 한 번 더 — ' + esc(rec.title) + ' <span style="font-size:12px;font-weight:700;opacity:.85">(ELF ' + esc(rec.elf_no || '—') + ' · 다음 1순위로 바로 등록)</span></button>' : '';
    var fieldSeg = [['title', '곡명'], ['artist', '가수'], ['no', 'ELF번호']].map(function (f) {
      return '<button type="button" data-act="enc-field" data-field="' + f[0] + '" aria-pressed="' + (d.field === f[0] ? 'true' : 'false') + '">' + f[1] + '</button>';
    }).join('');
    var sel = d.song ? '<div class="card" style="margin:8px 0 0;padding:10px 12px"><div class="ct" style="margin:0"><span class="elfno" style="font-size:24px;color:var(--amber)">' + esc(d.song.elf_no) + '</span> <span>' + esc(d.song.title) + '</span></div><div class="fld-note">' + esc(d.song.artist || '') + ' — 선택됨. 아래 NOW / NEXT 버튼을 누르세요.</div></div>' : '';
    openSheet(sheetHead('🔥 앵콜 즉시 추가 <span class="tag t-encore">3초 컷</span>') +
      '<p class="sh-sub">테이블당 최대 <b>' + mx + '곡</b> 제한을 <b>우회</b>해 현장에서 바로 넣습니다. <b>가창 횟수·노래비에도 정상 포함</b>돼요. <span class="encore-flag">🔥 ENCORE</span> 배지가 전광판에 떠요.</p>' +
      '<div class="fld-row"><label class="fld"><span>테이블 번호</span><input id="enc-table" type="text" inputmode="numeric" value="' + esc(d.table) + '"></label>' +
      '<label class="fld"><span>닉네임</span><input id="enc-nick" type="text" value="' + esc(d.nickname) + '" placeholder="예: 첫잔"></label></div>' +
      '<div class="err" id="encErr" hidden></div>' +
      recentBtn +
      '<div class="divider"></div><div class="fld-note" style="margin-bottom:6px"><b style="color:var(--text)">또는 ELF-919에서 곡 찾기</b> — 번호·곡명·가수로 검색</div>' +
      '<div class="enc-elf-row"><div class="elf-mode" id="encElfMode">' + elfModeBadgeHtml() + '</div>' + (elfLiveOn() ? elfKindSegHtml(d.kind, 'enc-kind') : '') + '</div>' +
      '<div class="seg mini" role="group">' + fieldSeg + '</div>' +
      '<div class="fld" style="margin-top:8px;margin-bottom:6px"><input id="encQ" type="search" placeholder="ELF-919 번호 / 곡명 / 가수" autocomplete="off"></div>' +
      '<div class="reslist" id="encResults"></div>' + sel +
      '<div class="divider"></div>' +
      '<div class="fld-row"><label class="fld"><span>직접 입력 — 곡명</span><input id="enc-title" type="text" placeholder="ELF에 없는 곡"></label></div>' +
      '<div class="fld-row"><label class="fld"><span>가수</span><input id="enc-artist" type="text" placeholder="가수 (선택)"></label><label class="fld"><span>ELF 번호</span><input id="enc-elfno" type="text" inputmode="numeric" placeholder="선택"></label></div>' +
      '<div class="btnrow" style="margin-top:6px"><button type="button" class="btn encore xl" style="flex:1" data-act="encore-submit" data-where="now">🔥 지금 바로 무대로 (NOW)</button>' +
      '<button type="button" class="btn primary xl" style="flex:1" data-act="encore-submit" data-where="next">⏭ 다음 1순위 (NEXT)</button></div>', { t: 'encore', from: d.from || 'none' });
    var q = $('encQ');
    if (q) {
      q.addEventListener('input', function () { d.query = q.value; encoreSearchNow(false); });
      q.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); d.query = q.value; encoreSearchNow(true); } });
    }
  }
  /* 마스터 앵콜·대리 검색 — elfSearchUrl 이 없으면 예전처럼 즉시 로컬 검색, 있으면 실시간 호출 + 실패 시 로컬 대체 */
  function drawEncoreBadge() { var el = $('encElfMode'); if (el) el.innerHTML = elfModeBadgeHtml(); }
  function encoreSearchNow(immediate) {
    var d = S.encoreDraft; if (!d) return;
    var q = String(d.query || '').trim();
    clearTimeout(d._timer);
    d.seq = (d.seq || 0) + 1; d.moreLoading = false;
    if (!q) { d.results = null; d.loading = false; d.live = false; d.hasNext = false; d.page = 1; d.error = ''; drawEncoreResults(); return; }
    if (!elfLiveOn()) {
      d.results = searchCatalog(q, d.field, 12); d.loading = false; d.live = false; d.hasNext = false; d.page = 1; d.error = '';
      drawEncoreResults(); return;
    }
    var seq = d.seq;
    d.loading = true; d.live = false; d.hasNext = false; d.page = 1; d.error = ''; d.results = null;
    drawEncoreResults();
    var run = function () { encoreRunLive(q, seq); };
    if (immediate) run(); else d._timer = setTimeout(run, ELF_LIVE.DEBOUNCE);
  }
  function encoreRunLive(q, seq) {
    var d = S.encoreDraft; if (!d || d.seq !== seq) return;
    var field = d.field, kind = d.kind || '0';
    elfSearchFetch(q, field, kind, 1).then(function (data) {
      if (!S.encoreDraft || S.encoreDraft.seq !== seq) return;
      var d2 = S.encoreDraft; d2.loading = false; d2.live = true; d2.error = ''; d2.page = 1;
      d2.results = data.songs || []; d2.hasNext = !!data.has_next;
      S.elfLiveState = 'ok'; drawEncoreBadge(); drawEncoreResults();
    }, function (err) {
      if (!S.encoreDraft || S.encoreDraft.seq !== seq) return;
      var d2 = S.encoreDraft; d2.loading = false; d2.live = false; d2.hasNext = false; d2.page = 1;
      d2.error = (err && err.message) ? err.message : '실시간 검색에 연결하지 못했어요.';
      S.elfLiveState = 'fail';
      d2.results = searchCatalogKind(q, field, 12, kind);
      drawEncoreBadge(); drawEncoreResults();
    });
  }
  function encoreLoadMore() {
    var d = S.encoreDraft; if (!d || !d.live || !d.hasNext || d.loading || d.moreLoading) return;
    var q = String(d.query || '').trim(); if (!q) return;
    var seq = d.seq, nextPage = (d.page || 1) + 1;
    d.moreLoading = true; drawEncoreResults();
    elfSearchFetch(q, d.field, d.kind || '0', nextPage).then(function (data) {
      if (!S.encoreDraft || S.encoreDraft.seq !== seq) return;
      var d2 = S.encoreDraft; d2.moreLoading = false; d2.page = nextPage;
      var list = d2.results || (d2.results = []); var have = {}, added = 0;
      list.forEach(function (s) { have[String(s.elf_no)] = 1; });
      (data.songs || []).forEach(function (s) { if (!have[String(s.elf_no)]) { list.push(s); have[String(s.elf_no)] = 1; added++; } });
      d2.hasNext = !!data.has_next; S.elfLiveState = 'ok';
      drawEncoreBadge(); drawEncoreResults();
      if (!added && !d2.hasNext) toast('더 불러올 곡이 없어요 — 여기까지예요.');
    }, function (err) {
      if (!S.encoreDraft || S.encoreDraft.seq !== seq) return;
      S.encoreDraft.moreLoading = false;
      toast('다음 곡을 불러오지 못했어요 — ' + esc((err && err.message) || ''));
      drawEncoreResults();
    });
  }
  function drawEncoreResults() {
    var d = S.encoreDraft, box = $('encResults'); if (!d || !box) return;
    if (!d.query || !d.query.trim()) { box.innerHTML = ''; return; }
    if (d.loading) { box.innerHTML = '<div class="search-loading" id="encLoading"><span class="spinner" aria-hidden="true"></span>실시간 ELF-919 전곡에서 찾는 중…</div>'; return; }
    if (!d.results) { box.innerHTML = ''; return; }
    var note = d.error ? '<div class="search-note">실시간 연결이 지연돼 샘플 ' + num(elfSampleCount()) + '곡에서 찾았어요.</div>' : '';
    if (!d.results.length) { box.innerHTML = note + '<div class="empty sm">검색 결과가 없어요. 아래 직접 입력으로 넣어 주세요.</div>'; return; }
    var more = (d.live && d.hasNext) ? '<button type="button" class="btn ghost wide sm more-btn" data-act="enc-more" id="encMoreBtn"' + (d.moreLoading ? ' disabled' : '') + '>' + (d.moreLoading ? '불러오는 중…' : '＋ 다음 곡 더 보기') + '</button>' : '';
    box.innerHTML = note + d.results.map(function (s, i) {
      return '<button type="button" class="res" data-act="enc-pick" data-idx="' + i + '"><span class="res-no">' + esc(s.elf_no) + '</span><span class="res-main"><span class="res-title">' + esc(s.title) + '</span><span class="res-artist">' + esc(s.artist) + ' · ' + esc(s.genre || '') + '</span></span><span class="res-go">선택 ›</span></button>';
    }).join('') + more;
  }
  function readEncoreTarget() {
    var d = S.encoreDraft; d.table = val('enc-table') || d.table; d.nickname = val('enc-nick') || '손님';
    return { table: d.table, nick: d.nickname };
  }
  async function registerEncore(song, where, table, nick) {
    var store = currentStore(), d = S.encoreDraft; if (!store || !song) return;
    if (!table) { var Err = $('encErr'); if (Err) { Err.textContent = '테이블 번호를 입력해 주세요.'; Err.hidden = false; } return; }
    var now = nowIso();
    if (where === 'now') {
      var prev = requestsOf(store.id).filter(function (r) { return r.status === 'singing'; })[0];
      if (prev) {
        var minSort = 0; orderedWaiting(store.id, false).forEach(function (r) { minSort = Math.min(minSort, Number(r.sort_no) || 0); });
        prev.status = 'waiting'; prev.started_at = null; prev.sort_no = minSort - 10;
        if (S.mode === 'supa') await opUpdateRequest(prev, { status: 'waiting', started_at: null, sort_no: prev.sort_no });
      }
    }
    var minS = 0; orderedWaiting(store.id, false).forEach(function (r) { minS = Math.min(minS, Number(r.sort_no) || 0); });
    var row = {
      id: uid('r'), store_id: store.id, table_no: String(table), guest_id: null, nickname: nick || '손님',
      elf_no: song.elf_no || '', title: song.title, artist: song.artist || '', genre: song.genre || '', key_shift: 0, memo: '앵콜',
      status: where === 'now' ? 'singing' : 'waiting', is_encore: true, pay_status: 'postpaid', pay_method: '',
      requested_at: now, started_at: where === 'now' ? now : null, done_at: null,
      sort_no: where === 'now' ? 0 : minS - 10
    };
    var res = await opInsertRequest(row);
    if (!res.ok) { var Err = $('encErr'); if (Err) { Err.textContent = '등록 실패: ' + (res.error || ''); Err.hidden = false; } toast('앵콜 등록 실패: ' + esc(res.error || '')); return; }
    if (S.mode === 'supa') await reloadSupa();
    closeSheet(); S.encoreDraft = null;
    render();
    toast('🔥 앵콜 등록 완료 — ' + esc(song.title) + ' · ' + (where === 'now' ? '지금 바로 무대!' : '다음 1순위!'));
  }
  function actEncoreSubmit(where) {
    var d = S.encoreDraft; if (!d) return;
    var tgt = readEncoreTarget();
    var song = d.song;
    if (!song) {
      var title = val('enc-title'), artist = val('enc-artist'), elfno = val('enc-elfno').replace(/[^0-9]/g, '');
      if (!title) { var Err = $('encErr'); if (Err) { Err.textContent = '곡을 검색해 고르거나 곡명을 입력해 주세요.'; Err.hidden = false; } return; }
      song = { elf_no: elfno, title: title, artist: artist, genre: '앵콜' };
    }
    registerEncore(song, where, tgt.table, tgt.nick);
  }
  function actEncoreAgain() {
    var d = S.encoreDraft; if (!d || !d.recent) return;
    var tgt = readEncoreTarget();
    registerEncore({ elf_no: d.recent.elf_no, title: d.recent.title, artist: d.recent.artist, genre: '앵콜' }, 'next', tgt.table, tgt.nick);
  }

  /* ───────────────────────────── 큐 조작 ───────────────────────────── */
  async function actDoneNext(id) {
    var store = currentStore(), req = findReq(id); if (!store || !req) return;
    if (req.status === 'singing') {
      var patch = { status: 'done', done_at: nowIso() };
      if (!req.pay_status) patch.pay_status = 'postpaid';
      Object.assign(req, patch);
      if (S.mode === 'supa') await opUpdateRequest(req, patch);
      S.lastDone = { id: req.id, store_id: req.store_id, table_no: req.table_no, nickname: req.nickname, elf_no: req.elf_no, title: req.title, artist: req.artist };
      var ord = orderedWaiting(store.id);
      var next = ord[0];
      if (next) {
        next.status = 'singing'; next.started_at = nowIso();
        if (S.mode === 'supa') await opUpdateRequest(next, { status: 'singing', started_at: next.started_at });
      }
      if (store.fair_mode) applyFairOrder(store.id);
      if (S.mode === 'demo') persistDemo(); else await reloadSupa();
      render();
      toast(req.title + ' 완료!' + (next ? ' 다음 곡 ' + next.title + ' 시작!' : ' 대기 곡 없음'), { label: '🔥 방금 분 앵콜' }, 5000);
      S.toastAction = { act: 'encore-open', from: 'done' };
      return;
    }
    // fallback: waiting item 완료 처리
    Object.assign(req, { status: 'done', done_at: nowIso() });
    if (store.fair_mode) applyFairOrder(store.id);
    if (S.mode === 'demo') persistDemo(); else await reloadSupa();
    render();
  }
  async function actQueueStart(id) {
    var store = currentStore(), req = findReq(id); if (!store || !req) return;
    var prev = requestsOf(store.id).filter(function (r) { return r.status === 'singing'; })[0];
    if (prev && prev.id !== req.id) {
      var minSort = 0; orderedWaiting(store.id, false).forEach(function (r) { if (r.id !== req.id) minSort = Math.min(minSort, Number(r.sort_no) || 0); });
      prev.status = 'waiting'; prev.started_at = null; prev.sort_no = minSort - 10;
      if (S.mode === 'supa') await opUpdateRequest(prev, { status: 'waiting', started_at: null, sort_no: prev.sort_no });
    }
    req.status = 'singing'; req.started_at = nowIso();
    if (store.fair_mode) applyFairOrder(store.id);
    if (S.mode === 'demo') persistDemo(); else { await opUpdateRequest(req, { status: 'singing', started_at: req.started_at }); await reloadSupa(); }
    render(); toast('🎤 ' + req.title + ' — 무대로 올렸어요!');
  }
  async function actQueueSkip(id) {
    var store = currentStore(), req = findReq(id); if (!store || !req) return;
    var wasSinging = req.status === 'singing';
    req.status = 'skip'; req.done_at = nowIso();
    if (S.mode === 'supa') await opUpdateRequest(req, { status: 'skip', done_at: req.done_at });
    if (wasSinging) {
      var ord = orderedWaiting(store.id); var next = ord[0];
      if (next) { next.status = 'singing'; next.started_at = nowIso(); if (S.mode === 'supa') await opUpdateRequest(next, { status: 'singing', started_at: next.started_at }); }
    }
    if (store.fair_mode) applyFairOrder(store.id);
    if (S.mode === 'demo') persistDemo(); else await reloadSupa();
    render(); toast('건너뛰었어요 — ' + req.title);
  }
  async function actQueueDelete(id) {
    var store = currentStore(), req = findReq(id); if (!store || !req) return;
    await opDeleteRequest(req);
    if (S.mode === 'supa') await reloadSupa();
    if (S.mode === 'demo') render();
    toast('삭제했어요 — ' + req.title);
  }
  async function actMove(id, dir) {
    var store = currentStore(); if (!store) return;
    var list = orderedWaiting(store.id); var i = list.findIndex(function (r) { return String(r.id) === String(id); });
    var j = i + dir; if (i < 0 || j < 0 || j >= list.length) return;
    var tmp = list[i]; list[i] = list[j]; list[j] = tmp;
    list.forEach(function (r, k) { r.sort_no = (k + 1) * 10; });
    var wasFair = !!store.fair_mode;
    if (wasFair) { store.fair_mode = false; if (S.mode === 'supa') await opUpdateStore(store.id, { fair_mode: false }); }
    if (S.mode === 'demo') { persistDemo(); render(); }
    else { for (var k2 = 0; k2 < list.length; k2++) await opUpdateRequest(list[k2], { sort_no: list[k2].sort_no }); await reloadSupa(); }
    toast(wasFair ? '수동 순서 변경 — 공평 순번을 껐어요(OFF)' : '순서를 바꿨어요.');
  }
  async function actFairToggle() {
    var store = currentStore(); if (!store) return;
    var next = !store.fair_mode;
    store.fair_mode = next;
    if (next) applyFairOrder(store.id);
    if (S.mode === 'demo') { persistDemo(); render(); }
    else { await opUpdateStore(store.id, { fair_mode: next }); if (next) { var l = orderedWaiting(store.id, true); l.forEach(function (r) { r.sort_no = (l.indexOf(r) + 1) * 10; }); for (var i = 0; i < l.length; i++) await opUpdateRequest(l[i], { sort_no: l[i].sort_no }); await reloadSupa(); } }
    toast(next ? '⚖️ 공평 순번 ON — 테이블끼리 번갈아 순서가 돌아가요.' : '공평 순번 OFF — 신청 순서대로 진행합니다.');
  }
  async function actSetPay(id, pay) {
    var req = findReq(id); if (!req) return;
    req.pay_status = pay; if (pay === 'prepaid') req.pay_method = '현금'; else if (pay === 'paid') req.pay_method = req.pay_method || '완료';
    if (S.mode === 'supa') { await opUpdateRequest(req, { pay_status: pay, pay_method: req.pay_method }); await reloadSupa(); }
    if (S.mode === 'demo') { persistDemo(); render(); }
  }
  async function actTablePaid(table) {
    var store = currentStore(); if (!store) return;
    var songs = periodDone(store, 'today').filter(function (r) { return String(r.table_no) === String(table) && r.pay_status !== 'service'; });
    songs.forEach(function (r) { r.pay_status = 'paid'; r.pay_method = r.pay_method || '결제완료'; });
    if (S.mode === 'supa') { for (var i = 0; i < songs.length; i++) await opUpdateRequest(songs[i], { pay_status: 'paid', pay_method: songs[i].pay_method }); await reloadSupa(); }
    if (S.mode === 'demo') { persistDemo(); render(); }
    toast('💰 ' + table + '번 테이블 전체 결제 완료 — 미수 0원!');
  }
  async function actFeePreset(n, price) {
    var store = currentStore(); if (!store) return;
    var ps = priceSettingsOf(store);
    ps.bundle_songs = Number(n); ps.bundle_price = Number(price);
    await opUpdateStore(store.id, ps);
    if (S.mode === 'demo') render();
    toast('노래비 기준 저장 — ' + ps.bundle_songs + '곡 ' + money(ps.bundle_price) + ' · 낱곡 ' + money(ps.single_price));
  }
  async function actSaveSettings() {
    var store = currentStore(); if (!store) return;
    var bn = numVal('set-bundle-n'), bp = numVal('set-bundle-price'), sp = numVal('set-single-price');
    if (bn < 1 || bn > 10) { toast('묶음 곡 수는 1~10으로 입력해 주세요.'); return; }
    if (bp < 0 || sp < 0) { toast('금액은 0원 이상이어야 해요.'); return; }
    await opUpdateStore(store.id, { bundle_songs: bn, bundle_price: bp, single_price: sp });
    if (S.mode === 'demo') render();
    toast('🎵 노래비 기준 저장 — ' + bn + '곡 ' + money(bp) + ' · 낱곡 ' + money(sp));
  }

  /* ───────────────────────────── 클릭 액션 디스패치 ───────────────────────────── */
  async function handleAct(act, node, e) {
    var ds = node.dataset || {};
    switch (act) {
      case 'nav-back': navBack(); return;
      case 'close-sheet': closeSheet(); return;
      case 'role-open': openRoleSheet(); return;
      case 'role-pick': pickRole(ds); return;
      case 'exit-demo': try { localStorage.removeItem(LS.FORCE_DEMO); } catch (er) { } location.href = baseUrl(); return;
      case 'demo-reset': resetDemo(); return;
      case 'toast-act': {
        var ta = S.toastAction; toastHide();
        if (ta && ta.act === 'encore-open') openEncoreSheet(ta.from || 'done');
        return;
      }
      case 'tab': { S.tab = ds.tab; S.mb = null; S.mbForm = ''; S.mbResetArmed = false; S.scrollReset = true; closeSheet(true); NAV.pushNext = true; render(); return; }
      case 'logout': try { if (S.supa) await S.supa.auth.signOut(); } catch (er) { } S.profile = null; closeSheet(true); S.guest = null; S.guestStore = null; render(); return;
      case 'supa-demo': try { localStorage.setItem(LS.FORCE_DEMO, '1'); } catch (er) { } location.href = baseUrl() + '?demo=1'; return;
      case 'login-submit': {
        var em = val('f-email'), pw = val('f-pass');
        if (!em || !pw) { S.loginError = '이메일과 비밀번호를 입력해 주세요.'; render(); return; }
        S.loginError = '';
        try { var r = await S.supa.auth.signInWithPassword({ email: em, password: pw }); if (r.error) { S.loginError = '로그인 실패: ' + r.error.message; render(); return; } await enterSupaSession(r.data.session); } catch (er2) { S.loginError = '로그인 오류: ' + er2.message; render(); }
        return;
      }
      /* 본사 */
      case 'store-toggle': {
        var st = storeById(ds.id); if (!st) return;
        var to = st.status === 'active' ? 'paused' : 'active';
        await opUpdateStore(st.id, { status: to });
        if (S.mode === 'demo') render();
        toast(to === 'paused' ? '⏸ ' + st.name + ' 일시 정지 — 손님 QR 신청이 즉시 차단됩니다.' : '▶ ' + st.name + ' 다시 활성 — 손님 신청을 받습니다.');
        return;
      }
      case 'store-edit': openStoreEditSheet(ds.id); return;
      case 'save-store': {
        var id = ds.id, s2 = storeById(id); var Err = $('seErr'); function se(m) { if (Err) { Err.textContent = m; Err.hidden = false; } }
        var nm = val('se-name'); if (!nm) return se('매장명을 입력해 주세요.');
        var fee = numVal('se-fee'), setup = numVal('se-setup'), tc = numVal('se-tables'), mx2 = numVal('se-max');
        if (mx2 < 1 || mx2 > 5) return se('최대 대기 곡 수는 1~5곡이어야 해요.');
        await opUpdateStore(id, { name: nm, plan: val('se-plan'), monthly_fee: fee, setup_fee: setup, table_count: Math.max(1, Math.min(40, tc || 15)), max_pending_per_table: mx2 });
        closeSheet(); if (S.mode === 'demo') render(); toast('저장했어요 — ' + nm); return;
      }
      case 'store-add': openStoreAddSheet(); return;
      case 'create-store': await actCreateStore(); return;
      case 'store-console': { S.view = 'app'; S.role = 'staff'; S.storeId = ds.id; S.consoleAsPlatform = true; S.tab = 'master'; S.mb = null; S.mbForm = ''; S.scrollReset = true; render(); return; }
      case 'save-pricing': {
        var patch = { basic_fee: numVal('p-basic'), pro_fee: numVal('p-pro'), setup_fee: numVal('p-setup'), setup_monthly_fee: numVal('p-setupm') };
        await opSavePricing(patch); if (S.mode === 'demo') render(); return;
      }
      case 'pay-confirm': await opSetPayment(ds.id, S.month, 'paid', '본사 관리자'); return;
      case 'pay-revert': await opSetPayment(ds.id, S.month, 'unpaid', '본사 관리자'); return;
      case 'catalog-sync': {
        var meta = catalogMeta(); var now = nowIso();
        S.catalogMeta = { version: meta.version, synced_at: now, next_sync: meta.next_sync };
        if (S.mode === 'demo') { S.demoState.catalogMeta = S.catalogMeta; persistDemo(); render(); }
        toast('🔄 ELF-919 신곡 동기화 완료 — v' + meta.version + ' · 신규 0곡(최신 상태) · 전 매장 반영');
        return;
      }
      case 'catalog-add-open': openCatalogAddSheet(); return;
      case 'save-catalog-add': await actSaveCatalogAdd(); return;
      /* 매장 */
      case 'done-next': await actDoneNext(ds.id); return;
      case 'queue-start': await actQueueStart(ds.id); return;
      case 'queue-skip': await actQueueSkip(ds.id); return;
      case 'queue-delete': await actQueueDelete(ds.id); return;
      case 'queue-up': await actMove(ds.id, -1); return;
      case 'queue-down': await actMove(ds.id, 1); return;
      case 'fair-toggle': await actFairToggle(); return;
      case 'encore-open': openEncoreSheet(ds.from || 'none'); return;
      case 'encore-again': actEncoreAgain(); return;
      case 'enc-field': {
        var d0 = S.encoreDraft; if (!d0) return; readEncoreTarget();
        d0.field = ds.field; d0.results = null; d0.loading = false; d0.error = ''; d0.hasNext = false; d0.page = 1;
        drawEncoreSheet(); var q0 = $('encQ'); if (q0) { q0.value = d0.query; q0.focus(); } encoreSearchNow(true); return;
      }
      case 'enc-kind': {
        var dk = S.encoreDraft; if (!dk) return; readEncoreTarget();
        dk.kind = ds.kind; dk.results = null; dk.loading = false; dk.error = ''; dk.hasNext = false; dk.page = 1;
        drawEncoreSheet(); var qk = $('encQ'); if (qk) { qk.value = dk.query; qk.focus(); } encoreSearchNow(true); return;
      }
      case 'enc-more': encoreLoadMore(); return;
      case 'enc-pick': {
        var d1 = S.encoreDraft; if (!d1 || !d1.results) return; readEncoreTarget();
        var idx = parseInt(ds.idx, 10); if (!d1.results[idx]) return;
        d1.song = d1.results[idx]; drawEncoreSheet(); return;
      }
      case 'encore-submit': actEncoreSubmit(ds.where); return;
      case 'stats-period': S.statsPeriod = ds.period; render(); return;
      case 'settle-pay': await actSetPay(ds.id, ds.pay); return;
      case 'settle-table-paid': await actTablePaid(ds.table); return;
      case 'qr-table': S.qrTable = ds.table; render(); return;
      case 'qr-print': try { window.print(); } catch (er3) { } return;
      case 'billing-request': { var store3 = currentStore(); if (!store3) return; await opSetPayment(store3.id, S.month, 'requested', store3.name); return; }
      case 'set-max': { var store4 = currentStore(); if (!store4) return; await opUpdateStore(store4.id, { max_pending_per_table: Number(ds.n) }); if (S.mode === 'demo') render(); toast('테이블당 최대 대기 곡 수를 ' + ds.n + '곡으로 바꿨어요.'); return; }
      case 'fee-preset': await actFeePreset(ds.n, ds.price); return;
      case 'save-settings': await actSaveSettings(); return;
      /* 손님 */
      case 'guest-exit': {
        if (NAV.on && NAV.depth > 0) { navBack(); return; } // 이전 화면이 있으면 그대로 뒤로
        S.view = 'app'; S.role = 'platform_owner'; S.storeId = null; S.tab = 'stores'; S.guest = null; S.guestStore = null; S.sheetKey = null;
        NAV.replaceNext = true; // QR로 바로 들어온 경우: 이 항목을 본사 화면으로 교체
        S.scrollReset = true; render(); return;
      }
      case 'g-field': S.guest.field = ds.field; S.guest.results = null; S.guest.loading = false; S.guest.live = false; render(); var gq = $('gQ'); if (gq) { gq.focus(); } guestSearchNow(false); return;
      case 'g-kind': S.guest.kind = ds.kind; S.guest.results = null; S.guest.loading = false; S.guest.live = false; render(); var gqk = $('gQ'); if (gqk) { gqk.focus(); } guestSearchNow(false); return;
      case 'g-more': guestLoadMore(); return;
      case 'g-table': {
        S.guest.table = String(ds.table);
        navReplaceCurrent(); // 같은 히스토리 항목의 주소(?table=…)만 교체
        S.scrollReset = false; render(); return;
      }
      case 'g-pick': {
        var res = S.guest && S.guest.results; var ix = parseInt(ds.idx, 10);
        if (!res || !res[ix]) return; openGuestSheet(res[ix]); return;
      }
      case 'g-direct-open': openGuestSheet(null); return;
      case 'g-key': { if (S.guestDraft) S.guestDraft.key_shift = Number(ds.key); var seg = $('gKeySeg'); if (seg) Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) { b.setAttribute('aria-pressed', b === node ? 'true' : 'false'); }); return; }
      case 'g-submit': await actGuestSubmit(); return;
      /* 멤버십 · 단골 CRM (사장님) */
      case 'mb-open': { mbStopPlayback(); S.mb = { view: 'admin' }; S.mbForm = ''; S.mbResetArmed = false; S.scrollReset = true; render(); return; }
      case 'mb-exit': { mbStopPlayback(); S.mb = null; S.mbForm = ''; S.mbResetArmed = false; S.scrollReset = true; render(); return; }
      case 'mb-view': { mbStopPlayback(); if (!S.mb) S.mb = { view: 'admin' }; S.mb.view = ds.view || 'admin'; S.mbForm = ''; S.mbResetArmed = false; S.scrollReset = true; render(); return; }
      case 'mb-filter': S.mbFilter = ds.grade || 'all'; render(); return;
      case 'mb-add-open': openMbAddSheet(); return;
      case 'mb-open-member': openMbMemberSheet(ds.id); return;
      case 'mb-visit-toggle': { S.mbForm = S.mbForm === 'visit' ? '' : 'visit'; mbRedrawSheet(); return; }
      case 'mb-media-toggle': { S.mbForm = S.mbForm === 'media' ? '' : 'media'; MB_PENDING.mediaFile = null; mbRedrawSheet(); return; }
      case 'mb-info-save': mbSaveInfo(); return;
      case 'mb-card-reset': mbCardReset(); return;
      case 'mb-csv': mbExportCsv(); return;
      case 'mb-reset-demo': { if (!S.mbResetArmed) { S.mbResetArmed = true; render(); } else { mbResetDemo(); } return; }
      case 'mb-qr-print': try { window.print(); } catch (erp) { } return;
      case 'mb-batch-demo': mbBatchDemo(); return;
      case 'mb-batch-assign': mbBatchAssign(); return;
      case 'mb-media-play': mbTogglePlay(ds.id); return;
      case 'mb-media-dl': mbDownloadMedia(ds.id); return;
      /* 손님 — 내 노래 보관함 ↔ 노래 신청 */
      case 'guest-pane': guestPane(ds.pane); return;
      case 'guest-vault-demo': {
        var gvn = $('gv-name'), gvp = $('gv-phone');
        if (gvn) gvn.value = '김민수(예시)'; if (gvp) gvp.value = ['010', '0000', '0101'].join('-');
        doGuestVaultLogin(); return;
      }
      case 'guest-vault-logout': guestVaultLogout(); return;
      /* TV 전광판 — 화면 항상 켜짐 */
      case 'wakelock-toggle': wlToggle(); return;
    }
  }
  document.addEventListener('click', function (e) {
    var node = e.target && e.target.closest ? e.target.closest('[data-act]') : null;
    if (!node) return;
    if (node.tagName === 'FORM') return; /* 폼은 submit 이벤트에서 처리 */
    if (node.disabled) return;
    var act = node.getAttribute('data-act');
    if (act === 'close-sheet' && node.classList.contains('backdrop')) { closeSheet(); return; }
    if (act === 'qr-print') { handleAct(act, node, e); return; }
    handleAct(act, node, e);
  });
  /* 멤버십 폼(방문 기록·MP3 업로드·새 고객 등록·손님 보관함 열기) — Enter 제출까지 처리 */
  document.addEventListener('submit', function (e) {
    var f = e.target;
    if (!f || !f.getAttribute) return;
    var act = f.getAttribute('data-act'); if (!act) return;
    e.preventDefault();
    if (act === 'mb-visit-add') mbSubmitVisit();
    else if (act === 'mb-media-add') mbSubmitMedia();
    else if (act === 'mb-add-member') mbSubmitAddMember();
    else if (act === 'guest-vault-login') doGuestVaultLogin();
  });
  /* 멤버십 파일 입력(명함 사진·MP3/영상·일괄 MP3) */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var f = t.getAttribute('data-mb-file'); if (!f) return;
    if (f === 'batch') { mbBatchFromFiles(t.files || []); try { t.value = ''; } catch (er0) { } return; }
    var file = t.files && t.files[0] ? t.files[0] : null;
    if (f === 'media-file') { MB_PENDING.mediaFile = file; var mn = $('mfName'); if (mn) mn.textContent = file ? file.name : '선택 안 함 (데모 음원)'; return; }
    if (!file) return;
    var fname = file.name || '';
    mbImageToDataUrl(file, function (dataUrl) {
      try { t.value = ''; } catch (er1) { }
      if (!dataUrl) { toast('이미지 파일을 읽지 못했어요. JPG·PNG 사진을 골라 주세요.'); return; }
      if (f === 'add-card') {
        MB_PENDING.addCard = dataUrl;
        var pv = $('amCardPrev'); if (pv) pv.innerHTML = '<img alt="첨부한 명함 미리보기" src="' + dataUrl + '">';
        var amn = $('amCardName'); if (amn) amn.textContent = fname + ' 첨부됨';
        toast('명함 사진을 첨부했어요.');
      } else if (f === 'member-card') {
        var k = S.sheetKey; var m = (k && k.t === 'mbMember') ? mbMemberById(k.id) : null; if (!m) return;
        m.cardDataUrl = dataUrl; mbSave(); mbRedrawSheet(); toast('명함 사진을 저장했어요.');
      }
    });
  });
  /* 단축키: Esc = 열린 시트 닫기 / 이전 화면 · Ctrl+B = 이전 화면 (입력창 밖에서만)
   * Alt+← 는 브라우저 기본 뒤로가기(popstate)에 그대로 맡깁니다. Backspace 는 삭제 키이므로 쓰지 않습니다. */
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (sheetOpenNow()) { e.preventDefault(); closeSheet(); return; }
      if (navCanBack()) { e.preventDefault(); navBack(); return; }
      return;
    }
    if (e.key && e.key.toLowerCase() === 'b' && e.ctrlKey && !e.metaKey && !e.altKey) {
      if (navIsEditing(e.target)) return;
      if (!navCanBack()) return;
      e.preventDefault(); navBack(); return;
    }
    if (e.key === 'Enter' && S.mode === 'supa' && !S.profile && $('f-pass') && document.activeElement === $('f-pass')) { handleAct('login-submit', $('f-pass'), e); }
  });
  window.addEventListener('popstate', function (e) {
    var st = e.state;
    if (st && st.__liveNav) {
      if (st.boot !== NAV.bootId || !NAV.on) return;
      NAV.depth = st.depth || 0; NAV.sig = st.sig || '';
      NAV.stack.length = NAV.depth;
      if (st.view) NAV.stack[NAV.depth] = { sig: NAV.sig, view: st.view };
      if (NAV.ignorePop > 0) { NAV.ignorePop -= 1; navUpdateBackBtn(); return; }
      if (st.view) navApplyView(st.view);
      navUpdateBackBtn();
      return;
    }
    // 상태 없는 옛 항목(직접 입력한 주소 등)은 주소를 기준으로 예전처럼 처리
    var hasStore = query('store') && query('mode') !== 'board';
    if (hasStore && S.view !== 'guest') {
      S.view = 'guest'; S.guestSlug = resolveStoreSlug(query('store')); S.guestTable = query('table') || '';
      S.guestStore = storeBySlug(S.guestSlug);
      S.guest = newGuestState(S.guestSlug, S.guestTable);
      S.guestPane = 'sing'; S.guestVault = null; S.guestVaultErr = ''; S.guestWelcome = '';
      S.sheetKey = null; S.scrollReset = true; render(); startPoll();
      navResetBase();
    } else if (!hasStore && query('mode') !== 'board' && S.view === 'guest') {
      S.view = 'app'; S.role = 'platform_owner'; S.storeId = null; S.tab = 'stores'; S.guest = null; S.guestStore = null;
      S.sheetKey = null; S.scrollReset = true; render();
      navResetBase();
    }
  });

  // 전역 노출 (QA·디버그 확인용, 비밀 없음)
  window.Live7080 = {
    state: S, boot: boot, refreshDemo: refreshDemo, orderedWaiting: orderedWaiting, calcFee: calcFee, maxPending: maxPending,
    guestLimitOn: guestLimitOn, guestBlockReason: guestBlockReason, catalogCount: function () { return catalog().length; },
    nav: function () { return { on: NAV.on, depth: NAV.depth, sig: NAV.sig, sheetKey: S.sheetKey }; },
    wake: function () { return { supported: wlSupported(), want: WL.want, state: WL.state, hasLock: !!WL.lock, requests: WL.requests, releases: WL.releases, note: WL.note || '' }; },
    membership: function () { return { ready: !!MBD, storeId: S.mbStoreId, members: MBD ? MBD.members.length : 0, playing: S.mbPlaying || null, pane: S.guestPane || 'sing', vault: S.guestVault || null }; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
