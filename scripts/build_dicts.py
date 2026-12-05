#!/usr/bin/env python3
"""
Fetch open-source basic & exam wordbooks from kajweb/dict and normalize them
into compact offline JSON files under public/dicts/.

Generates:
  - public/dicts/catalog.json
  - public/dicts/<book_id>.json
  - public/dicts/lookup.json
"""

from __future__ import annotations

import io
import json
import urllib.request
import zipfile
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT_DIR / "public" / "dicts"

BASE_URL = "https://raw.githubusercontent.com/kajweb/dict/master/book/"

BOOKS: list[dict[str, Any]] = [
    {
        "id": "primary",
        "category": "basic",
        "title": "小学基础词汇",
        "subtitle": "人教版 3-6 年级日常启蒙",
        "urls": [
            f"{BASE_URL}1521164661774_PEPXiaoXue3_1.zip",
            f"{BASE_URL}1521164656604_PEPXiaoXue3_2.zip",
            f"{BASE_URL}1521164677447_PEPXiaoXue4_1.zip",
            f"{BASE_URL}1521164663086_PEPXiaoXue4_2.zip",
            f"{BASE_URL}1530101080610_PEPXiaoXue5_1.zip",
            f"{BASE_URL}1530101073491_PEPXiaoXue5_2.zip",
            f"{BASE_URL}1530101075331_PEPXiaoXue6_1.zip",
            f"{BASE_URL}1521164632445_PEPXiaoXue6_2.zip",
        ],
    },
    {
        "id": "chuzhong",
        "category": "basic",
        "title": "初中核心词汇",
        "subtitle": "中考大纲核心词汇",
        "url": f"{BASE_URL}1521164652700_ChuZhong_3.zip",
    },
    {
        "id": "gaozhong",
        "category": "basic",
        "title": "高中核心词汇",
        "subtitle": "高考 3500 核心词汇",
        "url": f"{BASE_URL}1521164675301_GaoZhong_2.zip",
    },
    {
        "id": "cet4",
        "category": "exam",
        "title": "四级核心词汇",
        "subtitle": "大学英语四级高频核心",
        "url": f"{BASE_URL}1521164643060_CET4_3.zip",
    },
    {
        "id": "cet6",
        "category": "exam",
        "title": "六级核心词汇",
        "subtitle": "大学英语六级高频核心",
        "url": f"{BASE_URL}1521164633851_CET6_3.zip",
    },
    {
        "id": "kaoyan",
        "category": "exam",
        "title": "考研核心词汇",
        "subtitle": "全国硕士研究生入学考试",
        "url": f"{BASE_URL}1521164658897_KaoYan_3.zip",
    },
    {
        "id": "ielts",
        "category": "exam",
        "title": "雅思核心词汇",
        "subtitle": "IELTS 学术高频词汇",
        "url": f"{BASE_URL}1521164666922_IELTS_3.zip",
    },
    {
        "id": "toefl",
        "category": "exam",
        "title": "托福核心词汇",
        "subtitle": "TOEFL iBT 核心词汇",
        "url": f"{BASE_URL}1521164667985_TOEFL_3.zip",
    },
    {
        "id": "gre",
        "category": "exam",
        "title": "GRE 核心词汇",
        "subtitle": "GRE 高阶学术词汇",
        "url": f"{BASE_URL}1521164677706_GRE_3.zip",
    },
]


def clean_str(val: Any) -> str:
    if not isinstance(val, str):
        return ""
    return " ".join(val.strip().split())


def normalize_entry(raw_line: str) -> dict[str, Any] | None:
    raw = json.loads(raw_line)
    head_word = clean_str(raw.get("headWord", ""))
    if not head_word:
        return None

    content = raw.get("content", {}).get("word", {}).get("content", {})
    if not isinstance(content, dict):
        content = {}

    us = clean_str(content.get("usphone", ""))
    uk = clean_str(content.get("ukphone", ""))

    trans_list = []
    for item in content.get("trans") or []:
        if not isinstance(item, dict):
            continue
        cn = clean_str(item.get("tranCn", ""))
        pos = clean_str(item.get("pos", ""))
        en = clean_str(item.get("tranOther", ""))
        if not cn and not en:
            continue
        t_obj: dict[str, str] = {"p": pos, "c": cn}
        if en:
            t_obj["e"] = en
        trans_list.append(t_obj)

    if not trans_list:
        return None

    sentences = []
    raw_sentences = (content.get("sentence") or {}).get("sentences") or []
    for item in raw_sentences[:2]:
        if not isinstance(item, dict):
            continue
        s_en = clean_str(item.get("sContent", ""))
        s_cn = clean_str(item.get("sCn", ""))
        if s_en:
            sentences.append({"e": s_en, "c": s_cn})

    phrases = []
    raw_phrases = (content.get("phrase") or {}).get("phrases") or []
    for item in raw_phrases[:3]:
        if not isinstance(item, dict):
            continue
        p_en = clean_str(item.get("pContent", ""))
        p_cn = clean_str(item.get("pCn", ""))
        if p_en and p_cn:
            phrases.append({"e": p_en, "c": p_cn})

    rem_val = clean_str((content.get("remMethod") or {}).get("val", ""))

    rels = []
    raw_rels = (content.get("relWord") or {}).get("rels") or []
    for rel_group in raw_rels:
        if not isinstance(rel_group, dict):
            continue
        pos = clean_str(rel_group.get("pos", ""))
        for wd in rel_group.get("words") or []:
            if not isinstance(wd, dict):
                continue
            hwd = clean_str(wd.get("hwd", ""))
            tran = clean_str(wd.get("tran", ""))
            if hwd and tran:
                rels.append({"p": pos, "w": hwd, "c": tran})
            if len(rels) >= 4:
                break
        if len(rels) >= 4:
            break

    entry: dict[str, Any] = {
        "w": head_word,
        "t": trans_list,
    }
    if us:
        entry["us"] = us
    if uk:
        entry["uk"] = uk
    if sentences:
        entry["s"] = sentences
    if phrases:
        entry["ph"] = phrases
    if rem_val:
        entry["r"] = rem_val
    if rels:
        entry["rel"] = rels
    return entry


def entry_richness(entry: dict[str, Any]) -> int:
    return (
        len(entry.get("t", [])) * 2
        + len(entry.get("s", [])) * 2
        + len(entry.get("ph", []))
        + (2 if entry.get("r") else 0)
        + len(entry.get("rel", []))
    )


def download_and_parse_urls(urls: list[str]) -> list[dict[str, Any]]:
    entries_by_key: dict[str, dict[str, Any]] = {}
    ordered_keys: list[str] = []

    for url in urls:
        req = urllib.request.Request(url, headers={"User-Agent": "GemiWords-Builder/1.0"})
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = resp.read()

        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            json_names = [n for n in zf.namelist() if n.endswith(".json")]
            target_name = json_names[0] if json_names else zf.namelist()[0]
            raw_text = zf.read(target_name).decode("utf-8")

        for line in raw_text.splitlines():
            line = line.strip()
            if not line:
                continue
            entry = normalize_entry(line)
            if not entry:
                continue
            key = entry["w"].lower()
            existing = entries_by_key.get(key)
            if existing is None:
                entries_by_key[key] = entry
                ordered_keys.append(key)
            elif entry_richness(entry) > entry_richness(existing):
                entries_by_key[key] = entry

    return [entries_by_key[k] for k in ordered_keys]


def enrich_from_lookup(
    entry: dict[str, Any], lookup: dict[str, dict[str, Any]]
) -> dict[str, Any]:
    rich = lookup.get(entry["w"].lower())
    if not rich:
        return entry

    merged = dict(entry)
    for field in ("us", "uk", "s", "ph", "r", "rel"):
        if not merged.get(field) and rich.get(field):
            merged[field] = rich[field]

    # Backfill POS tags (e.g. primary school book lacks pos) if lookup has them
    if all(not t.get("p") for t in merged.get("t", [])) and any(
        t.get("p") for t in rich.get("t", [])
    ):
        merged["t"] = rich["t"]

    return merged


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    catalog: list[dict[str, Any]] = []
    lookup: dict[str, dict[str, Any]] = {}
    book_entries: dict[str, list[dict[str, Any]]] = {}

    for book in BOOKS:
        urls = book.get("urls") or [book["url"]]
        print(f"Downloading {book['id']} ({len(urls)} archive(s)) ...")
        entries = download_and_parse_urls(urls)
        book_entries[book["id"]] = entries

        for entry in entries:
            key = entry["w"].lower()
            existing = lookup.get(key)
            if existing is None or entry_richness(entry) > entry_richness(existing):
                lookup[key] = entry

    # Second pass: cross-book enrichment using richest entries across all books
    for book in BOOKS:
        bid = book["id"]
        enriched = [enrich_from_lookup(e, lookup) for e in book_entries[bid]]
        file_name = f"{bid}.json"
        out_path = OUT_DIR / file_name
        out_path.write_text(
            json.dumps(enriched, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        size_kb = out_path.stat().st_size / 1024
        print(f"  -> {file_name}: {len(enriched)} words ({size_kb:.1f} KB)")

        catalog.append(
            {
                "id": bid,
                "category": book["category"],
                "title": book["title"],
                "subtitle": book["subtitle"],
                "count": len(enriched),
                "file": file_name,
            }
        )

    catalog_path = OUT_DIR / "catalog.json"
    catalog_path.write_text(
        json.dumps(catalog, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )

    lookup_path = OUT_DIR / "lookup.json"
    lookup_path.write_text(
        json.dumps(lookup, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    lookup_kb = lookup_path.stat().st_size / 1024
    print(f"Generated lookup.json: {len(lookup)} unique words ({lookup_kb:.1f} KB)")


if __name__ == "__main__":
    main()
