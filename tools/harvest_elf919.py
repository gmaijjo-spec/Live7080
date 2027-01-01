#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ELF-919(엘프 반주기 E-919) 수록곡 카탈로그 수집 스크립트 (이어받기 지원).

* 원본 소스: `mini-apps/elf-queue/app.py` 가 실시간 검색에 쓰던
  `https://m.elf.co.kr/dataroom/find_song.asp` (GoodsModelCd=E919) 를 그대로 사용.
  (`mini-apps/elf-queue/index.html` 안에는 곡 리스트가 내장되어 있지 않고
   검색 때마다 ELF 서버를 호출하는 구조여서, 같은 ELF-919 소스에서 실수록곡을 수집한다.)
* 사용: python3 tools/harvest_elf919.py [--budget 240]
  진행 상태는 data/.harvest_state.json 에 저장되고, 다음 실행 때 이어서 받는다.
* 결과: data/elf919-songs.js (window.ELF919_SONGS = [...]) + data/elf919-raw.json
"""
import argparse
import html
import json
import pathlib
import re
import time

import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
STATE = DATA / ".harvest_state.json"
URL = "https://m.elf.co.kr/dataroom/find_song.asp"
HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Linux; Android 13; SM-G991N) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
    ),
    "Referer": URL,
    "Accept-Language": "ko-KR,ko;q=0.9",
    "Accept": "text/html,application/xhtml+xml",
}
ROW_RE = re.compile(
    r'<td\s+class="num">\s*(\d+)\s*</td>\s*'
    r'<td\s+class="subject">\s*<strong\s+class="title">(.*?)</strong>\s*'
    r'<span\s+class="artist">(.*?)</span>\s*</td>\s*'
    r'<td\s+class="alignC">(.*?)</td>',
    re.S,
)

TROT = {"이미자", "나훈아", "남진", "송대관", "태진아", "윤복희", "패티김", "장미화"}
ROCK = {"김현식", "산울림", "들국화", "부활", "송골매", "신중현", "펄시스터즈", "시나위",
        "봄여름가을겨울", "임재범", "이승철", "한대수", "김추자", "장현"}
FOLK = {"김민기", "양희은", "서유석", "이장희", "정태춘", "안치환", "김광석", "조덕배",
        "유재하", "이문세", "이광조", "정훈희", "혜은이", "심수봉", "이은하", "최진희",
        "조용필", "변진섭", "신승훈", "이선희", "이은미", "박정운", "김완선", "소방차",
        "나미", "이범학", "박남정", "윤수일", "민해경"}

KOREAN_ARTISTS = [
    "이문세", "조용필", "이승철", "김현식", "유재하", "변진섭", "신승훈", "심수봉",
    "혜은이", "나훈아", "남진", "이미자", "송대관", "태진아", "이광조", "최진희",
    "조덕배", "이선희", "정훈희", "김추자", "펄시스터즈", "신중현", "송골매", "산울림",
    "들국화", "부활", "이은미", "임재범", "박정운", "김광석", "안치환", "정태춘",
    "김완선", "소방차", "나미", "이범학", "박남정", "윤수일", "민해경", "이은하",
    "윤복희", "패티김", "장현", "봄여름가을겨울", "시나위", "한대수", "양희은",
    "서유석", "이장희", "김민기",
]
POP_ARTISTS = [
    "Eagles", "Bee Gees", "Carpenters", "ABBA", "Queen", "Beatles", "Air Supply",
    "Lionel Richie", "Whitney Houston", "Michael Jackson", "Elton John", "Chicago",
    "Simon & Garfunkel", "Scorpions", "Bon Jovi", "George Michael", "Olivia Newton-John",
    "Barbra Streisand", "Andy Williams", "Nat King Cole", "Billy Joel", "Richard Marx",
]
KOREAN_TITLES = [
    "어쩌다 마주친 그대", "그대에게", "아름다운 강산", "젊은 태양", "기도", "바람과 구름",
    "밤이면 밤마다", "님과 함께", "홀로 남은 설국에서", "사랑했어요", "그건 사랑이었지",
    "내 나이가 어때서", "물안개", "동행", "사랑이 떠나가네", "삼포 가는 길",
    "내게 남은 사랑을 다 줄께", "쿨하게 헤어지는 방법", "시청앞 지하철역에서",
    "개똥벌레", "사람들은 모두 변하나봐", "사랑이 식어지면서", "오늘 같은 밤이면",
    "체념", "천년의 사랑", "사계", "화려한 날은 가고", "안녕", "친구", "내일",
    "그대 먼곳에", "사랑의 인사", "또 만났네요", "찻잔", "이름 없는 새", "한동안 뜸했었지",
    "나 그대에게 모두 드리리", "그저 바라볼 수만 있어도", "내 사랑 내 곁에",
    "행복한 사람", "그루터기", "아침 이슬", "상록수", "모란동백", "눈이 큰 아이",
    "서시", "옛사랑", "솔개", "사랑하기 때문에", "추억의 책장을 넘기며",
]
POP_TITLES = [
    "Hotel California", "Yesterday Once More", "Love Me Tender", "My Way", "Let It Be",
    "Dancing Queen", "Imagine", "What A Wonderful World", "Sailing", "Endless Love",
    "Unchained Melody", "Love Story", "Casablanca", "Sound Of Silence", "Take Me Home",
    "Right Here Waiting", "Still Loving You", "Always", "Top Of The World", "Close To You",
    "Hey Jude", "Yesterday",
]


def clean(s):
    s = re.sub(r"<[^>]+>", "", s or "")
    return re.sub(r"\s+", " ", html.unescape(s)).strip()


def genre_of(kind, artist):
    if kind == "3":
        return "팝송"
    if kind == "9":
        return "찬송가"
    a = artist.strip()
    if a in TROT:
        return "트로트"
    if a in ROCK:
        return "7080 록"
    if a in FOLK:
        return "7080 포크·발라드"
    return "7080"


def build_tasks():
    tasks = []
    for p in (1, 2, 3):
        tasks.append({"q": "", "key": "title", "kind": "0", "page": p, "src": "ELF-919 신곡 목록", "tag": "new"})
    for a in KOREAN_ARTISTS:
        for p in (1, 2):
            tasks.append({"q": a, "key": "singer", "kind": "0", "page": p, "src": "ELF-919 가수검색", "tag": "kr_artist"})
    for t in KOREAN_TITLES:
        tasks.append({"q": t, "key": "title", "kind": "0", "page": 1, "src": "ELF-919 제목검색", "tag": "kr_title"})
    for a in POP_ARTISTS:
        for p in (1, 2):
            tasks.append({"q": a, "key": "singer", "kind": "3", "page": p, "src": "ELF-919 팝송 가수검색", "tag": "pop_artist"})
    for t in POP_TITLES:
        tasks.append({"q": t, "key": "title", "kind": "3", "page": 1, "src": "ELF-919 팝송 제목검색", "tag": "pop_title"})
    for p in (1, 2):
        tasks.append({"q": "찬송가", "key": "title", "kind": "9", "page": p, "src": "ELF-919 찬송가", "tag": "hymn"})
    for i, t in enumerate(tasks):
        t["id"] = f'{t["tag"]}|{t["key"]}|{t["kind"]}|{t["q"]}|{t["page"]}'
    return tasks


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--budget", type=float, default=240.0)
    args = ap.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    state = {"results": {}, "latest_ver": ""}
    if STATE.exists():
        try:
            state = json.loads(STATE.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            pass
    results = state.get("results", {})
    tasks = build_tasks()
    todo = [t for t in tasks if t["id"] not in results]
    print(f"전체 {len(tasks)} · 완료 {len(tasks)-len(todo)} · 남음 {len(todo)}", flush=True)

    s = requests.Session()
    s.headers.update(HEADERS)
    try:
        s.get(URL, timeout=20)
    except Exception as e:  # noqa: BLE001
        print("GET 실패:", e, flush=True)

    started = time.time()
    last = 0.0
    n = 0
    for t in todo:
        if time.time() - started > args.budget:
            print("예산 소진 — 이어받기 대기", flush=True)
            break
        gap = 0.4 - (time.time() - last)
        if gap > 0:
            time.sleep(gap)
        last = time.time()
        rows = None
        for attempt in (1, 2):
            try:
                r = s.post(URL, data={
                    "Page": str(t["page"]), "GoodsModelCd": "E919",
                    "SongKind": t["kind"], "Key": t["key"], "keyword": t["q"],
                }, timeout=20)
                r.encoding = "utf-8"
                rows = [[a.strip(), clean(b), clean(c), clean(d)] for a, b, c, d in ROW_RE.findall(r.text or "")]
                break
            except Exception as e:  # noqa: BLE001
                if attempt == 2:
                    print("  실패:", t["q"], e, flush=True)
                else:
                    time.sleep(1.0)
        if rows is None:
            continue
        results[t["id"]] = {"rows": rows, "src": t["src"], "kind": t["kind"]}
        if t["tag"] == "new" and t["page"] == 1 and rows:
            state["latest_ver"] = rows[0][3]
        n += 1
        if n % 10 == 0:
            state["results"] = results
            STATE.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")
            print(f"  ... {n}건 수신 · 최근 {t['q'] or '신곡'} {len(rows)}곡", flush=True)

    state["results"] = results
    STATE.write_text(json.dumps(state, ensure_ascii=False), encoding="utf-8")

    # 조립
    songs = {}
    for tid, entry in results.items():
        kind = entry.get("kind", "0")
        for no, title, artist, ver in entry["rows"]:
            if not no or no in songs:
                continue
            songs[no] = {
                "elf_no": no, "title": title, "artist": artist,
                "genre": genre_of(kind, artist),
                "kind": {"0": "한국", "3": "팝송", "9": "찬송가"}.get(kind, "한국"),
                "default_key": "원키", "update_ver": ver or "기본",
                "source": entry.get("src", "ELF-919"),
            }
    items = sorted(songs.values(),
                   key=lambda x: (int(x["elf_no"]) if x["elf_no"].isdigit() else 999999999, x["title"]))
    pending = len(tasks) - len(results)
    latest = state.get("latest_ver") or "26125-1"
    js = (
        "/* ELF-919(엘프 반주기 E-919) 수록곡 카탈로그 — data/elf919-songs.js\n"
        " * 출처: m.elf.co.kr 수록곡 찾기(GoodsModelCd=E919) 실시간 검색 결과를 수집(tools/harvest_elf919.py).\n"
        " * 원본 미니앱(mini-apps/elf-queue)은 곡 리스트를 내장하지 않고 같은 ELF 검색을 실시간 호출하므로,\n"
        " * 동일 소스(ELF-919)에서 실제 수록곡(곡번호·곡명·가수·업데이트버전)을 모아 카탈로그로 분리했다.\n"
        " * 필드: elf_no(반주기 곡번호), title, artist, genre, kind(한국/팝송/찬송가), default_key, update_ver\n"
        f" * 수집: {time.strftime('%Y-%m-%d %H:%M KST')} · 총 {len(items)}곡 · 검색 {len(results)}회(남은 검색 {pending}회)\n"
        " */\n"
        "window.ELF919_META = " + json.dumps({
            "model": "ELF-919 (E919)",
            "version": latest,
            "count": len(items),
            "harvested_at": time.strftime("%Y-%m-%dT%H:%M:%S+09:00"),
            "source": "https://m.elf.co.kr/dataroom/find_song.asp (GoodsModelCd=E919)",
            "sync_policy": "매주 월요일 06:00 신곡 증분 동기화(예정)",
            "next_sync": "2027-01-04",
            "searches_collected": len(results),
            "searches_pending": pending,
        }, ensure_ascii=False) + ";\n"
        "window.ELF919_SONGS = " + json.dumps(items, ensure_ascii=False, separators=(",", ":")) + ";\n"
    )
    (DATA / "elf919-songs.js").write_text(js, encoding="utf-8")
    (DATA / "elf919-raw.json").write_text(json.dumps(
        {"meta": {"version": latest, "count": len(items), "pending": pending}, "songs": items},
        ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"DONE 총 {len(items)}곡 · 수집검색 {len(results)}/{len(tasks)} · 남음 {pending} · 최신버전 {latest}", flush=True)


if __name__ == "__main__":
    main()
