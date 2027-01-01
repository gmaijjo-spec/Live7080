#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""ELF-919 1,553곡 → Supabase songs_catalog 업로드.

  서비스 키는 저장소·브라우저에 두지 않고 실행할 때 환경변수로만 넘긴다.
    SUPABASE_URL=https://<프로젝트>.supabase.co \
    SUPABASE_SERVICE_ROLE_KEY=<service_role 키> python3 tools/upload_elf919.py

  · data/elf919-raw.json 의 songs 를 elf_no 기준 upsert (500곡씩)
  · is_custom=true 수동 추가곡은 건드리지 않는다.
"""
import datetime
import json
import os
import pathlib
import sys

import requests

ROOT = pathlib.Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "elf919-raw.json"
URL = os.environ.get("SUPABASE_URL", "").rstrip("/")
KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")


def main():
    if not URL or not KEY:
        print("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다.")
        sys.exit(2)
    data = json.loads(RAW.read_text(encoding="utf-8"))
    songs = data.get("songs") or []
    if not songs:
        print("data/elf919-raw.json 에 곡이 없습니다.")
        sys.exit(2)
    now = datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")
    batch = "2027-W01"
    rows = []
    for s in songs:
        rows.append({
            "elf_no": str(s["elf_no"]), "title": s["title"], "artist": s.get("artist", ""),
            "genre": s.get("genre", "7080"), "kind": s.get("kind", "한국"),
            "default_key": s.get("default_key", "원키"), "update_ver": s.get("update_ver", "기본"),
            "source": "ELF-919", "is_custom": False, "active": True,
            "sync_batch": batch, "synced_at": now,
        })
    headers = {"apikey": KEY, "Authorization": "Bearer " + KEY, "Content-Type": "application/json",
               "Prefer": "resolution=merge-duplicates,return=minimal"}
    endpoint = URL + "/rest/v1/songs_catalog?on_conflict=elf_no"
    ok = 0
    for i in range(0, len(rows), 500):
        chunk = rows[i:i + 500]
        r = requests.post(endpoint, headers=headers, data=json.dumps(chunk, ensure_ascii=False).encode("utf-8"), timeout=60)
        if r.status_code not in (200, 201, 204):
            print("업로드 실패", i, r.status_code, r.text[:300])
            sys.exit(1)
        ok += len(chunk)
        print(f"  업로드 {ok}/{len(rows)}")
    print(f"DONE songs_catalog upsert {ok}곡 · batch {batch}")


if __name__ == "__main__":
    main()
