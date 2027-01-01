/* ═══════════════════════════════════════════════════════════════════════════
 * 라이브7080 — ELF-919 실시간 전곡 검색 프록시 (Supabase Edge Function)
 *
 *  · 엘프 반주기 E-919 공식 모바일 수록곡 찾기(m.elf.co.kr/dataroom/find_song.asp)를
 *    대신 호출해서 HTML 표를 JSON으로 바꿔 돌려줍니다. (브라우저 CORS 우회용)
 *  · 추가 의존성 0개 — Deno 표준 Deno.serve + fetch 만 사용합니다.
 *  · 배포: Supabase 대시보드 → Edge Functions → Deploy a new function → Via Editor
 *          → 이름 elf-search → 이 파일 전체 붙여넣기 → Verify JWT OFF → Deploy
 *          (자세한 순서는 같은 폴더의 README.md)
 *
 * 요청 (GET 쿼리 파라미터)
 *   q     검색어 (예: 멈추지 말아요 / 이문세 / 75964)
 *   key   title(곡명, 기본) | singer(가수) | number(곡번호)
 *   kind  0(한국, 기본) | 3(팝송) | 9(찬송가)
 *   page  쪽 번호 (기본 1, 1쪽에 10곡)
 *   ping=1 이면 ELF를 부르지 않고 배포 확인용 { ok:true, ping:true } 만 돌려줍니다.
 *
 * 성공 응답 (HTTP 200)
 *   { ok:true, query, key, kind, page, count, has_next,
 *     songs:[ { elf_no, title, artist, genre, kind, default_key:"원키", update_ver } ] }
 * 실패 응답 (HTTP 502 · 504 · 405)
 *   { ok:false, error:"사람이 읽을 수 있는 한국어 오류 메시지" }
 * ═══════════════════════════════════════════════════════════════════════════ */

const ELF_URL = "https://m.elf.co.kr/dataroom/find_song.asp";
const ELF_GOODS_MODEL_CD = "E919"; // ELF-919 반주기
const UPSTREAM_TIMEOUT_MS = 10000; // ELF 서버 응답은 10초까지만 기다린다
const MAX_QUERY_LEN = 60;
const MEM_CACHE_TTL_MS = 60 * 1000; // 같은 검색을 1분 안에 또 하면 ELF를 다시 부르지 않는다

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, accept",
  "Access-Control-Max-Age": "86400",
};

const JSON_HEADERS: Record<string, string> = {
  ...CORS_HEADERS,
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

/* ELF 수록곡 표의 한 줄(tr) 모양:
 *   <td class="num">75964</td>
 *   <td class="subject"><strong class="title">멈추지 말아요</strong> <span class="artist">김목경</span></td>
 *   <td class="alignC">25051-1</td>
 */
const ROW_RE =
  /<td\s+class="num">\s*(\d+)\s*<\/td>\s*<td\s+class="subject">\s*<strong\s+class="title">([\s\S]*?)<\/strong>\s*<span\s+class="artist">([\s\S]*?)<\/span>\s*<\/td>\s*<td\s+class="alignC">([\s\S]*?)<\/td>/g;

const VALID_KEYS = ["title", "singer", "number"];
const KIND_LABEL: Record<string, string> = { "0": "한국", "3": "팝송", "9": "찬송가" };

/* 장르 이름표 — tools/harvest_elf919.py 의 genre_of 와 같은 기준(기존 1,553곡 카탈로그와 동일) */
const TROT = new Set(["이미자", "나훈아", "남진", "송대관", "태진아", "윤복희", "패티김", "장미화"]);
const ROCK = new Set([
  "김현식", "산울림", "들국화", "부활", "송골매", "신중현", "펄시스터즈", "시나위",
  "봄여름가을겨울", "임재범", "이승철", "한대수", "김추자", "장현",
]);
const FOLK = new Set([
  "김민기", "양희은", "서유석", "이장희", "정태춘", "안치환", "김광석", "조덕배",
  "유재하", "이문세", "이광조", "정훈희", "혜은이", "심수봉", "이은하", "최진희",
  "조용필", "변진섭", "신승훈", "이선희", "이은미", "박정운", "김완선", "소방차",
  "나미", "이범학", "박남정", "윤수일", "민해경",
]);

interface Song {
  elf_no: string;
  title: string;
  artist: string;
  genre: string;
  kind: string;
  default_key: string;
  update_ver: string;
}

interface SearchResult {
  songs: Song[];
  has_next: boolean;
}

/* ───────────────────────────── HTML 정리 도우미 ───────────────────────────── */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: "\"",
  apos: "'",
  nbsp: " ",
};

/** &amp; &lt; &gt; &quot; &#39; &#x27; 같은 HTML 엔티티를 글자로 되돌린다. */
function decodeEntities(text: string): string {
  return String(text == null ? "" : text).replace(
    /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g,
    (whole: string, code: string): string => {
      if (code.charAt(0) === "#") {
        const isHex = code.charAt(1) === "x" || code.charAt(1) === "X";
        const cp = parseInt(isHex ? code.slice(2) : code.slice(1), isHex ? 16 : 10);
        if (Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff) return String.fromCodePoint(cp);
        return whole;
      }
      const key = code.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, key) ? NAMED_ENTITIES[key] : whole;
    },
  );
}

/** 태그를 지우고 엔티티를 풀고 연속 공백을 하나로 줄인다. */
function cleanHtml(raw: string): string {
  const noTags = String(raw == null ? "" : raw).replace(/<[^>]*>/g, "");
  return decodeEntities(noTags).replace(/\s+/g, " ").trim();
}

/** kind(0/3/9)와 가수 이름으로 장르 이름표를 정한다. */
function genreOf(kind: string, artist: string): string {
  if (kind === "3") return "팝송";
  if (kind === "9") return "찬송가";
  const a = String(artist || "").trim();
  if (TROT.has(a)) return "트로트";
  if (ROCK.has(a)) return "7080 록";
  if (FOLK.has(a)) return "7080 포크·발라드";
  return "7080";
}

/** ELF 응답 HTML에서 수록곡 줄만 뽑아 JSON 곡 목록으로 만든다. */
function parseSongs(html: string, kind: string): Song[] {
  const songs: Song[] = [];
  const seen = new Set<string>();
  ROW_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = ROW_RE.exec(html)) !== null) {
    const elfNo = String(m[1] || "").trim();
    const title = cleanHtml(m[2]);
    const artist = cleanHtml(m[3]);
    const updateVer = cleanHtml(m[4]) || "기본";
    if (!elfNo || !title) continue;
    if (seen.has(elfNo)) continue; // ELF가 같은 곡번호를 두 번 보내는 경우가 있어 한 곡으로 합친다
    seen.add(elfNo);
    songs.push({
      elf_no: elfNo,
      title: title,
      artist: artist,
      genre: genreOf(kind, artist),
      kind: KIND_LABEL[kind] || "한국",
      default_key: "원키",
      update_ver: updateVer,
    });
  }
  return songs;
}

/** 쪽 번호 넘김 표시(PagingArea)에 "다음 쪽"이 있는지 본다. */
function hasNextPage(html: string, page: number): boolean {
  const re = /javascript:\s*go\((\d+)\)/g;
  let maxPage = page;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > maxPage) maxPage = n;
  }
  return maxPage > page;
}

/* ───────────────────────────── ELF 호출 ───────────────────────────── */

const MEM_CACHE = new Map<string, { exp: number; result: SearchResult }>();

class TimeoutError extends Error {
  constructor() {
    super("ELF 응답 시간 초과");
    this.name = "TimeoutError";
  }
}

/** 그대로 사용자에게 보여줘도 되는 ELF 쪽 오류 (HTTP 상태 오류 등) */
class UpstreamError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UpstreamError";
  }
}

async function fetchElfHtml(q: string, key: string, kind: string, page: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const body = new URLSearchParams();
    body.set("Page", String(page));
    body.set("GoodsModelCd", ELF_GOODS_MODEL_CD);
    body.set("SongKind", kind);
    body.set("Key", key);
    body.set("keyword", q);
    const res = await fetch(ELF_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 13; SM-G991N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
        "Referer": ELF_URL,
        "Accept-Language": "ko-KR,ko;q=0.9",
        "Accept": "text/html,application/xhtml+xml",
      },
      body: body.toString(),
      redirect: "follow",
      signal: controller.signal,
    });
    if (!res.ok) throw new UpstreamError("ELF-919 서버 응답 오류 (HTTP " + res.status + ")");
    return await res.text();
  } catch (err) {
    if (controller.signal.aborted) throw new TimeoutError();
    if (err instanceof TimeoutError || err instanceof UpstreamError) throw err;
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error("ELF-919 서버에 연결하지 못했어요: " + msg);
  } finally {
    clearTimeout(timer);
  }
}

async function searchElf(q: string, key: string, kind: string, page: number): Promise<SearchResult> {
  const cacheKey = [q, key, kind, page].join("|");
  const hit = MEM_CACHE.get(cacheKey);
  if (hit && hit.exp > Date.now()) return hit.result;
  const html = await fetchElfHtml(q, key, kind, page);
  const result: SearchResult = { songs: parseSongs(html, kind), has_next: hasNextPage(html, page) };
  MEM_CACHE.set(cacheKey, { exp: Date.now() + MEM_CACHE_TTL_MS, result: result });
  if (MEM_CACHE.size > 200) {
    const now = Date.now();
    for (const [k, v] of MEM_CACHE) {
      if (v.exp <= now) MEM_CACHE.delete(k);
    }
  }
  return result;
}

/* ───────────────────────────── 요청 처리 ───────────────────────────── */

function jsonResponse(payload: unknown, status: number): Response {
  return new Response(JSON.stringify(payload), { status: status, headers: JSON_HEADERS });
}

function normalizeKey(raw: string | null): string {
  const k = String(raw == null ? "" : raw).trim().toLowerCase();
  return VALID_KEYS.indexOf(k) >= 0 ? k : "title";
}

function normalizeKind(raw: string | null): string {
  const k = String(raw == null ? "" : raw).trim();
  return (k === "0" || k === "3" || k === "9") ? k : "0";
}

function normalizePage(raw: string | null): number {
  const n = parseInt(String(raw == null ? "" : raw), 10);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(n, 500);
}

Deno.serve(async (req: Request): Promise<Response> => {
  // CORS 사전 요청(preflight)
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "HEAD") {
    return jsonResponse({ ok: false, error: "GET 또는 POST 요청만 받습니다." }, 405);
  }

  const params = new URL(req.url).searchParams;

  // 배포 확인용 — ELF를 부르지 않고 바로 응답
  if (params.get("ping") === "1") {
    return jsonResponse({ ok: true, ping: true, model: "ELF-919", time: new Date().toISOString() }, 200);
  }

  const q = String(params.get("q") == null ? "" : params.get("q")).trim().slice(0, MAX_QUERY_LEN);
  const key = normalizeKey(params.get("key"));
  const kind = normalizeKind(params.get("kind"));
  const page = normalizePage(params.get("page"));

  try {
    const result = await searchElf(q, key, kind, page);
    return jsonResponse({
      ok: true,
      query: q,
      key: key,
      kind: kind,
      page: page,
      count: result.songs.length,
      has_next: result.has_next,
      songs: result.songs,
    }, 200);
  } catch (err) {
    const isTimeout = err instanceof TimeoutError || (err instanceof Error && err.name === "TimeoutError");
    const detail = err instanceof Error ? err.message : String(err);
    const message = isTimeout
      ? "ELF-919 응답이 10초 안에 오지 않았어요. 잠시 후 다시 시도해 주세요."
      : detail;
    console.error("[elf-search] " + message);
    return jsonResponse({ ok: false, error: message }, isTimeout ? 504 : 502);
  }
});
