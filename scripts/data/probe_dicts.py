#!/usr/bin/env python3
"""Inspect candidate qwerty-learner dictionaries before committing to a merge plan.

Read-only, stdlib only. Usage:
    python3 scripts/data/probe_dicts.py [dicts_dir]
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sys
from collections import Counter

DICT_DIR = pathlib.Path(
    sys.argv[1] if len(sys.argv) > 1 else os.environ.get("QWERTY_DICTS", "/tmp/qwerty/public/dicts")
)

SINGLE_WORD = re.compile(r"^[A-Za-z][A-Za-z'\-]*$")
DOTTED = re.compile(r"^(?:[A-Za-z]\.){2,}$")

CANDIDATES = [
    "GaoKao_3500.json",
    "GaoKaoZhenTiHeXinGaoPin.json",
    "gaokao-yuedu-gaopin.json",
    "CET4_T.json",
    "CET6_T.json",
    "KaoYan_3_T.json",
    "KaoYan_2024.json",
    "KaoYanShanGuo_2023.json",
    "2024HongBao_T1.json",
    "2024HongBao_T2.json",
    "2025KaoYanHongBaoShu.json",
    "kaoyanshanguo2025.json",
    "IELTS_3_T.json",
    "IELTS_XDF_7000.json",
    "IELTSVocabularyBible.json",
    "HeQiong_IELTS.json",
    "IELTSLiuHongbo538.json",
    "IELTSKingLu807.json",
    "IELTS9988wangyong.json",
    "IELTS_WANG_3.json",
    "IELTS_WANG_4.json",
    "IELTS_WANG_5.json",
    "IELTS_WANG_11.json",
    "DuckCircle_IELTS.json",
    "ielts-real-1.json",
    "ielts-real-2.json",
    "ielts-real-3.json",
    "ielts-real-4.json",
    "ielts-real-5.json",
    "ielts-real-high.json",
    "ielts-807.json",
    "coca20000.json",
    "top2000words.json",
    "common5000.json",
]


def load(fn: str):
    p = DICT_DIR / fn
    if not p.exists():
        return None
    try:
        return json.loads(p.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"  !! {fn}: parse error {exc}")
        return None


def analyze(fn: str):
    data = load(fn)
    if data is None:
        return None
    if not isinstance(data, list):
        print(f"  !! {fn}: top-level is {type(data).__name__}, not list")
        return None
    rows = []
    bad = []
    for e in data:
        if not isinstance(e, dict):
            continue
        name = str(e.get("name") or "").strip()
        rows.append((name, e))
        if not (SINGLE_WORD.match(name) or DOTTED.match(name)):
            bad.append(name)
    names = [n for n, _ in rows]
    low = [n.lower() for n in names]
    trans_types = Counter(type(e.get("trans")).__name__ for _, e in rows)
    missing_trans = sum(1 for _, e in rows if not e.get("trans"))
    missing_uk = sum(1 for _, e in rows if not str(e.get("ukphone") or "").strip())
    missing_us = sum(1 for _, e in rows if not str(e.get("usphone") or "").strip())
    no_phone = sum(
        1
        for _, e in rows
        if not str(e.get("ukphone") or "").strip() and not str(e.get("usphone") or "").strip()
    )
    phrase = sum(1 for n in names if " " in n)
    print(
        f"{fn:36s} rows={len(rows):5d} uniq={len(set(low)):5d} "
        f"phrase={phrase:4d} nonword={len(bad):4d} missTrans={missing_trans:3d} "
        f"missUK={missing_uk:4d} missUS={missing_us:4d} noPhone={no_phone:3d} "
        f"transTypes={dict(trans_types)}"
    )
    if bad:
        print(f"    bad sample: {bad[:12]}")
    return {n.lower(): (n, e) for n, e in rows if n}


def main():
    print(f"dict dir: {DICT_DIR}")
    sets = {}
    for fn in CANDIDATES:
        s = analyze(fn)
        if s:
            sets[fn] = s

    def union(*files):
        out = {}
        for f in files:
            for k, v in sets.get(f, {}).items():
                out.setdefault(k, v)
        return out

    if not sets:
        print("no candidate files found")
        return

    print("\n--- proposed unions ---")
    gaokao_all = union("GaoKao_3500.json", "GaoKaoZhenTiHeXinGaoPin.json", "gaokao-yuedu-gaopin.json")
    gaokao_core = union("GaoKaoZhenTiHeXinGaoPin.json", "gaokao-yuedu-gaopin.json")
    cet4_all = dict(gaokao_all)
    cet4_all.update(sets.get("CET4_T.json", {}))
    cet6_all = dict(cet4_all)
    cet6_all.update(sets.get("CET6_T.json", {}))
    kaoyan_all = dict(cet6_all)
    kaoyan_all.update(sets.get("KaoYan_3_T.json", {}))
    print(
        f"gaokao: GaoKao_3500={len(sets.get('GaoKao_3500.json', {}))} "
        f"真题核心={len(sets.get('GaoKaoZhenTiHeXinGaoPin.json', {}))} "
        f"阅读高频={len(sets.get('gaokao-yuedu-gaopin.json', {}))} "
        f"core_union={len(gaokao_core)} all_union={len(gaokao_all)}"
    )
    print(f"cet4_all(gaokao_all+CET4_T)={len(cet4_all)}")
    print(f"cet6_all(cet4_all+CET6_T)={len(cet6_all)}")
    print(f"kaoyan_all(cet6_all+KaoYan_3_T)={len(kaoyan_all)}")
    for f in ["GaoKao_3500.json", "CET4_T.json", "CET6_T.json", "KaoYan_3_T.json", "IELTS_3_T.json"]:
        print(f"selected {f}: {len(sets.get(f, {}))}")

    print("\n--- IELTS candidate unions ---")
    ielts_bases = [
        "IELTS_3_T.json",
        "IELTSVocabularyBible.json",
        "IELTSLiuHongbo538.json",
        "IELTSKingLu807.json",
        "IELTS9988wangyong.json",
        "HeQiong_IELTS.json",
        "IELTS_WANG_3.json",
        "IELTS_WANG_4.json",
        "IELTS_WANG_5.json",
        "IELTS_WANG_11.json",
        "DuckCircle_IELTS.json",
    ]
    for combo in [
        ("IELTS_3_T.json", "IELTSVocabularyBible.json"),
        ("IELTS_3_T.json", "IELTSVocabularyBible.json", "IELTSLiuHongbo538.json", "IELTSKingLu807.json"),
        (
            "IELTS_3_T.json",
            "IELTSVocabularyBible.json",
            "IELTSLiuHongbo538.json",
            "IELTSKingLu807.json",
            "IELTS9988wangyong.json",
        ),
        tuple(ielts_bases),
    ]:
        print(f"union({', '.join(combo)}) = {len(union(*combo))}")

    print("\n--- overlap of IELTS extras with IELTS_3_T ---")
    base = set(sets.get("IELTS_3_T.json", {}))
    for f in ielts_bases[1:]:
        s = set(sets.get(f, {}))
        print(f"  {f:32s} n={len(s):5d} new_vs_3T={len(s - base):5d} overlap={len(s & base):5d}")


if __name__ == "__main__":
    main()
