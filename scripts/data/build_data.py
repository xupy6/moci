#!/usr/bin/env python3
"""墨词 Moci · 词库数据管线。

从一个固定 commit 的 qwerty-learner 词表生成：
  public/data/books.json
  public/data/{gaokao,cet4,cet6,kaoyan,ielts}.json
  public/data/frequency.json          （仅溯源，不进入前端）

用法：
  python3 scripts/data/build_data.py
  python3 scripts/data/build_data.py --dicts /tmp/qwerty/public/dicts --out public/data

依赖：
  - Python 3.9+（仅标准库）
  - wordfreq（本脚本用 3.1.1 生成；词频排名来自它）
      pip install --user "wordfreq==3.1.1"

词表来源固定为：
  RealKai42/qwerty-learner @ 06dcad0c3dfc25e709dfe0413483c03d4277f8da
  public/dicts/*.json（GPL-3.0）

如果没有本地稀疏克隆，可执行：
  git clone --filter=blob:none --sparse https://github.com/RealKai42/qwerty-learner.git /tmp/qwerty
  git -C /tmp/qwerty sparse-checkout set public/dicts
  git -C /tmp/qwerty checkout 06dcad0c3dfc25e709dfe0413483c03d4277f8da

生成过程是确定性的（除 generatedAt 外）；同一份词表 + 同一版 wordfreq 得到同一份数据。
"""
from __future__ import annotations

import argparse
import bisect
import datetime as dt
import html
import importlib.metadata
import json
import os
import pathlib
import re
import sys
import unicodedata
from collections import Counter, OrderedDict

ROOT = pathlib.Path(__file__).resolve().parents[2]
DEFAULT_DICT_DIR = pathlib.Path(os.environ.get("QWERTY_DICTS", "/tmp/qwerty/public/dicts"))
DEFAULT_EN50K = pathlib.Path(
    os.environ.get("FREQUENCY_WORDS_50K", "/tmp/en_50k.txt")
)

QWERTY_COMMIT = "06dcad0c3dfc25e709dfe0413483c03d4277f8da"
QWERTY_REPO = "https://github.com/RealKai42/qwerty-learner"
QWERTY_BLOB = f"{QWERTY_REPO}/blob/{QWERTY_COMMIT}/public/dicts"

# ---------------------------------------------------------------------------
# 词表来源与书名（来源文件名 -> 中文说明）
# 名称取自 qwerty-learner 的 src/resources/dictionary.ts（同 commit）。
# ---------------------------------------------------------------------------
SOURCE_META = {
    "GaoKao_3500.json": "高考 3500 词",
    "GaoKaoZhenTiHeXinGaoPin.json": "高考历年真题核心高频",
    "gaokao-yuedu-gaopin.json": "高考英语阅读高频词汇",
    "CET4_T.json": "CET-4 大学英语四级词库",
    "CET6_T.json": "CET-6 大学英语六级词库",
    "KaoYan_3_T.json": "考研 研究生英语入学考试词库",
    "IELTS_3_T.json": "IELTS 雅思词库",
    "IELTSVocabularyBible.json": "雅思词汇真经",
    "IELTSKingLu807.json": "wanglu807 雅思词汇听力第 2 版",
    "IELTSLiuHongbo538.json": "刘洪波雅思 538 考点词（文件名 IELTSLiuHongbo538）",
}

# 「全部」词 = 下列来源的并集，顺序即词条释义/音标的优先级。
GAOKAO_ALL = [
    "GaoKao_3500.json",
    "GaoKaoZhenTiHeXinGaoPin.json",
    "gaokao-yuedu-gaopin.json",
]
CET4_ALL = ["CET4_T.json"] + GAOKAO_ALL
CET6_ALL = ["CET6_T.json"] + CET4_ALL
KAOYAN_ALL = ["KaoYan_3_T.json"] + CET6_ALL
IELTS_ALL = [
    "IELTS_3_T.json",
    "IELTSVocabularyBible.json",
    "IELTSKingLu807.json",
    "IELTSLiuHongbo538.json",
]

# 音标补全顺序：只用本管线已经引用的词表（不引入新词条与释义），
# 按「音标准确度高 → 低」排列；只在词条音标为空时补字段。
PHONE_FILL_ORDER = [
    "GaoKao_3500.json",
    "CET4_T.json",
    "CET6_T.json",
    "KaoYan_3_T.json",
    "IELTS_3_T.json",
    "IELTSVocabularyBible.json",
    "IELTSLiuHongbo538.json",
    "IELTSKingLu807.json",
    "GaoKaoZhenTiHeXinGaoPin.json",
    "gaokao-yuedu-gaopin.json",
]

# 高考精选：真题核心 + 阅读高频全部收录，不足 1500 时按词频从 3500 词补足。
GAOKAO_CORE_POOL = ["GaoKaoZhenTiHeXinGaoPin.json", "gaokao-yuedu-gaopin.json"]
GAOKAO_CORE_FILL = ["GaoKao_3500.json"]
GAOKAO_CORE_TARGET = 1500

BOOK_SPECS = [
    {
        "id": "gaokao",
        "name": "高考",
        "fullName": "高考英语",
        "englishName": "Gaokao English",
        "code": "GAOKAO",
        "tagline": "把散落在真题里的词，一个个捡回来。",
        "description": "以高考英语 3500 词为底，叠上历年真题核心词与阅读高频词；精选优先解决考前真题里的生词。",
        "selectedLabel": "真题高频精选",
        "selectedRule": "收录高考历年真题核心高频词与阅读高频词汇中的全部单词词条；不足 1500 个时，按英文词频从高考 3500 词中由高到低补足。",
        "selectedMode": "pool_fill",
        "selectedPool": GAOKAO_CORE_POOL,
        "selectedFill": GAOKAO_CORE_FILL,
        "selectedTarget": GAOKAO_CORE_TARGET,
        "allSources": GAOKAO_ALL,
    },
    {
        "id": "cet4",
        "name": "四级",
        "fullName": "大学英语四级",
        "englishName": "College English Test Band 4",
        "code": "CET4",
        "tagline": "四级不难，难的是每次都从 abandon 开始。",
        "description": "以 CET-4 词表为核心，全部词并入高考阶段全部词汇；适合四级备考，也适合高中词汇衔接复习。",
        "selectedLabel": "四级大纲核心",
        "selectedRule": "精选 = CET4_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 高考全部词（3500 词 + 真题核心 + 阅读高频）。",
        "selectedMode": "source",
        "selectedSource": "CET4_T.json",
        "allSources": CET4_ALL,
    },
    {
        "id": "cet6",
        "name": "六级",
        "fullName": "大学英语六级",
        "englishName": "College English Test Band 6",
        "code": "CET6",
        "tagline": "过了四级，再把句子读得更深一点。",
        "description": "以 CET-6 词表为核心，全部词逐层并入四级与高考基础词汇；适合六级冲刺与长难句阅读。",
        "selectedLabel": "六级大纲核心",
        "selectedRule": "精选 = CET6_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 四级全部词（含高考基础）。",
        "selectedMode": "source",
        "selectedSource": "CET6_T.json",
        "allSources": CET6_ALL,
    },
    {
        "id": "kaoyan",
        "name": "考研",
        "fullName": "考研英语",
        "englishName": "Postgraduate Entrance Exam",
        "code": "KAOYAN",
        "tagline": "把长难句里的词，一个个认出来。",
        "description": "以考研英语词表为核心，全部词逐层并入六级、四级与高考基础词汇；覆盖阅读、完形与写作的常见词。",
        "selectedLabel": "考研核心词",
        "selectedRule": "精选 = KaoYan_3_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪ 六级全部词（含四级与高考基础）。",
        "selectedMode": "source",
        "selectedSource": "KaoYan_3_T.json",
        "allSources": KAOYAN_ALL,
    },
    {
        "id": "ielts",
        "name": "雅思",
        "fullName": "雅思英语",
        "englishName": "International English Language Testing System",
        "code": "IELTS",
        "tagline": "从听力场景到学术阅读，把词用进答案里。",
        "description": "以 IELTS 词表为骨干，全部词并入《雅思词汇真经》、刘洪波 538 考点词与王陆 807 听力词汇；听说读写一起打底。",
        "selectedLabel": "雅思核心词",
        "selectedRule": "精选 = IELTS_3_T 词表中的全部单词词条（过滤短语与词性缩写）；全部词 = 精选 ∪《雅思词汇真经》∪ 刘洪波 538 考点词 ∪ 王陆 807 听力词汇。",
        "selectedMode": "source",
        "selectedSource": "IELTS_3_T.json",
        "allSources": IELTS_ALL,
    },
]

# ---------------------------------------------------------------------------
# 人工校对音标（manual IPA review by Moci）
#
# 只用于补全 uk/us 均为空的词条，不改写任何已有的音标。两类词：
#   1) qwerty 原表用「拼写」当音标（bed -> bed, best -> best ...），被
#      「音标不能等于拼写」的消毒规则清空；这些是基础词，人工确认后放回。
#   2) 原表本身缺音标（trooping、taxpayer、telephone-booth 与部分雅思词）。
# 值与来源：人工校对（2026-12，Moci 数据管线），可能与个别词典略有差异；
# 完整名单与说明见 docs/DATA.md。
# ---------------------------------------------------------------------------
MANUAL_IPA = {
    # 五本共有（20 个拼写型音标 + 4 个缺音标词）
    "bed": ("bed", "bed"),
    "best": ("best", "best"),
    "desk": ("desk", "desk"),
    "end": ("end", "end"),
    "help": ("help", "help"),
    "left": ("left", "left"),
    "let": ("let", "let"),
    "mend": ("mend", "mend"),
    "net": ("net", "net"),
    "pen": ("pen", "pen"),
    "pet": ("pet", "pet"),
    "red": ("red", "red"),
    "rest": ("rest", "rest"),
    "self": ("self", "self"),
    "step": ("step", "step"),
    "ten": ("ten", "ten"),
    "test": ("test", "test"),
    "vest": ("vest", "vest"),
    "west": ("west", "west"),
    "wet": ("wet", "wet"),
    "trooping": ("ˈtruːpɪŋ", "ˈtruːpɪŋ"),
    "vitally": ("ˈvaɪtəli", "ˈvaɪtəli"),
    "taxpayer": ("ˈtækspeɪə", "ˈtækspeɪər"),
    "telephone-booth": ("ˈtelɪfəʊn buːθ", "ˈtelɪfoʊn buːθ"),
    # 雅思补充
    "bag-packer": ("ˈbæɡ pækə", "ˈbæɡ pækər"),
    "bend": ("bend", "bend"),
    "breath-taking": ("ˈbreθ teɪkɪŋ", "ˈbreθ teɪkɪŋ"),
    "chemist's": ("ˈkemɪsts", "ˈkemɪsts"),
    "co-operation": ("kəʊˌɒpəˈreɪʃn", "koʊˌɑːpəˈreɪʃn"),
    "double-grill": ("ˈdʌbl ɡrɪl", "ˈdʌbl ɡrɪl"),
    "forbes": ("fɔːbz", "fɔːrbz"),
    "hard-hoofed": ("ˌhɑːd ˈhuːft", "ˌhɑːrd ˈhuːft"),
    "highly-trained": ("ˌhaɪli ˈtreɪnd", "ˌhaɪli ˈtreɪnd"),
    "hybridise": ("ˈhaɪbrɪdaɪz", "ˈhaɪbrɪdaɪz"),
    "kelp": ("kelp", "kelp"),
    "little-known": ("ˌlɪtl ˈnəʊn", "ˌlɪtl ˈnoʊn"),
    "look-in": ("ˈlʊk ɪn", "ˈlʊk ɪn"),
    "melbourne": ("ˈmelbən", "ˈmelbɜːrn"),
    "mesmerise": ("ˈmezməraɪz", "ˈmezməraɪz"),
    "newsletters": ("ˈnjuːzletəz", "ˈnuːzletərz"),
    "non-active": ("ˌnɒn ˈæktɪv", "ˌnɑːn ˈæktɪv"),
    "non-drinker": ("ˌnɒn ˈdrɪŋkə", "ˌnɒn ˈdrɪŋkər"),
    "oceanian": ("ˌəʊʃiˈeɪniən", "ˌoʊʃiˈeɪniən"),
    "powerpoint": ("ˈpaʊəpɔɪnt", "ˈpaʊərpɔɪnt"),
    "pre-booking": ("ˌpriː ˈbʊkɪŋ", "ˌpriː ˈbʊkɪŋ"),
    "queen's": ("kwiːnz", "kwiːnz"),
    "self-funded": ("ˌself ˈfʌndɪd", "ˌself ˈfʌndɪd"),
    "seven-screen": ("ˈsevn skriːn", "ˈsevn skriːn"),
    "shade-tolerant": ("ˈʃeɪd ˌtɒlərənt", "ˈʃeɪd ˌtɑːlərənt"),
    "short-day": ("ˌʃɔːt ˈdeɪ", "ˌʃɔːrt ˈdeɪ"),
    "spend": ("spend", "spend"),
    "stretching": ("ˈstretʃɪŋ", "ˈstretʃɪŋ"),
    "well-organized": ("ˌwel ˈɔːɡənaɪzd", "ˌwel ˈɔːrɡənaɪzd"),
    "wollongong": ("ˈwʊləŋɡɒŋ", "ˈwʊləŋɡɔːŋ"),
}

# ---------------------------------------------------------------------------
# 文本清洗
# ---------------------------------------------------------------------------
# 只保留「一个英文单词」：拉丁字母（含常见带音标字母）开头结尾，内部允许
# 撇号或连字符。中文释义、含空格短语、数字串、a./vs. 之类词性缩写、变形串
# （如 "arise arose arisen"）都会被过滤掉。专有名词大小写保留。
WORD_RE = re.compile(
    r"^[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+"
    r"(?:['\-][A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u024F]+)*$"
)
MAX_WORD_LEN = 48
TAG_RE = re.compile(r"<[^>]{0,300}>")
CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
# 音标里的英文注记，例如 "(for v.)"、"(for n. &adj.)"、"(occas.)"、"(also)"、"(canadian)"。
# 只匹配英文注释词，括号内合法的 IPA 可选项（(ə) / (r) / (l) 等）保留。
PHONE_NOTE_RE = re.compile(
    r"\(\s*(?:for\b[^)]*|also\b[^)]*|occas\.[^)]*|canadian\b[^)]*|US\b[^)]*|UK\b[^)]*"
    r"|AmE\b[^)]*|BrE\b[^)]*|esp\.[^)]*|pl\.[^)]*|sing\.[^)]*)\s*\)"
)
US_NOTE_RE = re.compile(r"\(\s*US\s*\)\s*([^;；]+)", re.I)
# 考研词表的释义带抓取残留：孤立 " A" 与不成对的 "<"、"“"。
# 该词表内没有 ">" 与 "”"（可配对），因此只对 KaoYan_3_T 做源级清理。
KAOYAN_TRAILING_A_RE_1 = re.compile(r"\s+A(?=\s*(?:[；;，,。、]|$))")
KAOYAN_TRAILING_A_RE_2 = re.compile(r"(?<=[\u4e00-\u9fff])A(?=\s*(?:[；;，,。、]|$))")


def clean_text(value) -> str:
    if value is None:
        return ""
    s = html.unescape(str(value))
    s = TAG_RE.sub("", s)
    s = s.replace("\u00a0", " ").replace("\u200b", "").replace("\ufeff", "")
    s = s.replace("\\n", " ").replace("\\t", " ")
    s = CONTROL_RE.sub("", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def clean_word(value) -> str:
    w = clean_text(value)
    w = w.replace("\u2018", "'").replace("\u2019", "'")
    return w


WRAP_PAIRS = {"[": "]", "(": ")", "{": "}", "<": ">"}


def strip_wrappers(s: str) -> str:
    """只去掉成对包裹的外层括号，避免把 "(for v.)" 末尾的 ")" 误删。"""
    s = s.strip()
    changed = True
    while changed and len(s) >= 2:
        changed = False
        if s[0] in WRAP_PAIRS and s[-1] == WRAP_PAIRS[s[0]]:
            s = s[1:-1].strip()
            changed = True
    return s


QUOTE_CHARS = "“”\""


def balance_quotes(t: str) -> str:
    """统一并配平中文引号（含 ASCII 双引号）。

    按出现顺序交替当“开/合”：源表里 ``表”存在"`` 会变成 ``表“存在”``。
    来源里已正确配对的 ``“鹰派”`` 等不受影响；若最后仍未闭合则补一个右引号。
    """
    if not any(ch in QUOTE_CHARS for ch in t):
        return t
    out = []
    in_quote = False
    for ch in t:
        if ch in QUOTE_CHARS:
            if in_quote:
                out.append("”")
                in_quote = False
            else:
                out.append("“")
                in_quote = True
        else:
            out.append(ch)
    if in_quote:
        out.append("”")
    return "".join(out)


def clean_trans(value, source: str = ""):
    """转成去重后的中文释义数组；尽量保留原文信息量与词性。"""
    if value is None:
        return []
    items = value if isinstance(value, (list, tuple)) else [value]
    out = []
    for item in items:
        t = clean_text(item)
        if source == "KaoYan_3_T.json":
            # 源表抓取残留：不成对的 "<"、"“" 与孤立 " A"（如 "缺席， 不在场；缺乏， 没有 A"）。
            t = t.replace("<", "").replace("“", "")
            t = KAOYAN_TRAILING_A_RE_1.sub("", t)
            t = KAOYAN_TRAILING_A_RE_2.sub("", t)
            t = re.sub(r"\s+([；;，,。、])", r"\1", t)
            t = re.sub(r"([；;])\s*[；;]+", r"\1", t)
            t = re.sub(r"([，,])\s*[，,]+", r"\1", t)
            t = re.sub(r"\s+", " ", t)
        t = balance_quotes(t)
        t = t.strip(" ;,，；、|")
        if not t or t in out:
            continue
        out.append(t)
    return out


def clean_phone(value, field: str = "") -> str:
    """音标清洗。

    - 去掉包裹的 [] / () / 斜杠，统一重音符号与标点间距。
    - 去掉英文注记："(for v.)"、"(for n. &adj.)"、"(occas.)"、"(also)" 等；
      若同一条音标里既有无注记的主读音、又有带注记的变体，只保留主读音。
    - qwerty 的 GaoKao_3500 把 "UK; (US) US" 写进 usphone；对 us 字段取
      "(US)" 后的读音，避免把 UK 读音当成 US。
    """
    s = clean_text(value)
    if not s:
        return ""
    # 只去掉成对包裹的外层括号/斜杠；不要 strip 掉注释末尾的 ")"（"əˈdɪkt (for v.)"
    # 若被误删右括号，注释就无法识别）。
    for _ in range(3):
        before = s
        s = strip_wrappers(s)
        s = s.strip("/").strip()
        if s == before:
            break

    # 特殊：us 字段里 "…; (US) …" 的主读音其实是 UK，取 (US) 后的部分。
    if field == "us":
        us_variants = [m.group(1).strip(" ,;") for m in US_NOTE_RE.finditer(s)]
        us_variants = [v for v in us_variants if v]
        if us_variants:
            s = "; ".join(us_variants)

    parts = [p.strip() for p in re.split(r"[;；]", s) if p.strip()]
    items = []
    for part in parts:
        has_note = bool(PHONE_NOTE_RE.search(part))
        stripped = PHONE_NOTE_RE.sub(" ", part)
        stripped = re.sub(r"\s+", " ", stripped).strip(" ,;")
        if stripped:
            items.append((stripped, has_note))
    if not items:
        return ""
    plain = [p for p, has_note in items if not has_note]
    chosen = plain if plain else [p for p, _ in items]
    s = "; ".join(chosen)
    s = s.replace("'", "ˈ")
    s = re.sub(r"\s*;\s*", "; ", s)
    s = re.sub(r"\s*,\s*", ", ", s)
    # 兜底：来源里若真的只有左括号、没有右括号，也把 "(for ..." 片段清掉。
    s = re.sub(
        r"\(\s*(?:for|also|occas|canadian|US|UK|AmE|BrE|esp|pl|sing)\b[^)]*", " ", s
    )
    s = re.sub(r"\s+", " ", s)
    return s.strip(" ,;")


def usable_phone(phone: str, word: str) -> bool:
    """过滤明显不是音标的脏值（例如个别词表把拼写填进 usphone）。"""
    if not phone:
        return False
    if phone.strip().lower() in (word.lower(), word.lower() + "."):
        return False
    return True


# ---------------------------------------------------------------------------
# 词表加载
# ---------------------------------------------------------------------------
def load_source(dict_dir: pathlib.Path, fname: str):
    path = dict_dir / fname
    if not path.exists():
        raise FileNotFoundError(f"缺少词表 {path}；请先按脚本头部说明检出 qwerty-learner")
    raw = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(raw, list):
        raise ValueError(f"{fname}: 顶层不是数组")
    stats = Counter()
    entries = OrderedDict()
    for item in raw:
        stats["rows"] += 1
        if not isinstance(item, dict):
            stats["not_dict"] += 1
            continue
        w = clean_word(item.get("name"))
        if not w:
            stats["empty_name"] += 1
            continue
        if not WORD_RE.match(w) or len(w) > MAX_WORD_LEN:
            stats["phrase" if " " in w else "nonword"] += 1
            continue
        tr = clean_trans(item.get("trans"), fname)
        if not tr:
            stats["no_trans"] += 1
            continue
        uk = clean_phone(item.get("ukphone"), "uk")
        us = clean_phone(item.get("usphone"), "us")
        if not usable_phone(uk, w):
            uk = ""
        if not usable_phone(us, w):
            us = ""
        key = w.lower()
        if key in entries:
            stats["dup"] += 1
            e = entries[key]
            if not e["uk"] and uk:
                e["uk"] = uk
            if not e["us"] and us:
                e["us"] = us
            continue
        entries[key] = {"w": w, "uk": uk, "us": us, "tr": tr}
    stats["kept"] = len(entries)
    return entries, stats


# ---------------------------------------------------------------------------
# 词频：wordfreq 英文 best(large) 词表的 Zipf 全量降序排名
# ---------------------------------------------------------------------------
class FrequencyProvider:
    def __init__(self, dict_dir: pathlib.Path, en50k_path: pathlib.Path):
        try:
            import wordfreq  # type: ignore
        except ImportError as exc:  # pragma: no cover
            raise SystemExit(
                "需要 wordfreq：pip install --user 'wordfreq==3.1.1'（生成时记录版本，便于复现）"
            ) from exc
        self.wf = wordfreq
        try:
            self.version = importlib.metadata.version("wordfreq")
        except Exception:  # noqa: BLE001
            self.version = getattr(wordfreq, "__version__", "unknown")

        wf_dict = wordfreq.get_frequency_dict("en", "best")
        ordered = sorted(wf_dict.items(), key=lambda kv: (-kv[1], kv[0]))
        # 查找用的小写 key（wordfreq 词表本身基本为小写）
        self.ranks = {w.lower(): i + 1 for i, (w, _) in enumerate(ordered)}
        self.max_rank = len(ordered)
        self._zipf_asc = sorted(wf_dict.values())

        self.fallback_50k = {}
        self.fallback_50k_available = False
        if en50k_path.exists():
            rows = []
            for line in en50k_path.read_text(encoding="utf-8", errors="ignore").splitlines():
                parts = line.rsplit(" ", 1)
                if len(parts) != 2:
                    continue
                word, count = parts[0].strip().lower(), parts[1].strip()
                if not word or not count.isdigit():
                    continue
                rows.append((int(count), word))
            rows.sort(key=lambda r: (-r[0], r[1]))
            self.fallback_50k = {w: i + 1 for i, (_, w) in enumerate(rows)}
            self.fallback_50k_available = True

        self.fallback_coca = {}
        coca_path = dict_dir / "coca20000.json"
        if coca_path.exists():
            coca = json.loads(coca_path.read_text(encoding="utf-8"))
            for i, item in enumerate(coca):
                if isinstance(item, dict):
                    w = clean_word(item.get("name")).lower()
                    if w and w not in self.fallback_coca:
                        self.fallback_coca[w] = i + 1

        self.cache = {}
        self.cache_source = {}
        self.usage = Counter()
        self.by_source = {}
        self._alpha = 0

    def _rank_from_zipf(self, zipf: float) -> int:
        # 近似：zipf 越高，排名越靠前。仅作查表失败时的兜底。
        idx = bisect.bisect_right(self._zipf_asc, zipf)
        rank = self.max_rank - idx + 1
        return max(1, min(self.max_rank, rank))

    def _compute(self, key: str, display: str):
        if key in self.ranks:
            return self.ranks[key], "wordfreq"
        variants = [
            unicodedata.normalize("NFC", key),
            key.replace("'", ""),
            key.replace("-", ""),
            display.lower(),
        ]
        for cand in variants:
            if cand in self.ranks:
                return self.ranks[cand], "wordfreq"
        try:
            zipf = float(self.wf.zipf_frequency(display, "en"))
        except Exception:  # noqa: BLE001
            zipf = 0.0
        if zipf > 0:
            return self._rank_from_zipf(zipf), "wordfreq-zipf"
        if key in self.fallback_50k:
            return self.max_rank + self.fallback_50k[key], "frequencywords-50k"
        if key in self.fallback_coca:
            return self.max_rank + 100000 + self.fallback_coca[key], "coca20000"
        self._alpha += 1
        return self.max_rank + 200000 + self._alpha, "alphabetical"

    def prefetch(self, words: dict) -> None:
        """words: lower key -> 显示用词形。按 key 排序后处理，保证兜底顺序稳定。"""
        for key in sorted(words):
            rank, src = self._compute(key, words[key])
            self.cache[key] = int(rank)
            self.cache_source[key] = src
            self.usage[src] += 1
            self.by_source.setdefault(src, []).append(key)

    def get(self, key: str) -> int:
        return self.cache[key]

    def source_of(self, key: str) -> str:
        return self.cache_source[key]

    def metadata(self) -> dict:
        return {
            "name": "wordfreq",
            "version": self.version,
            "url": "https://github.com/rspeer/wordfreq",
            "license": "Apache-2.0 (code) / CC-BY-SA-4.0 (data)",
            "wordlist": "en / best (large)",
            "rankedEntries": self.max_rank,
            "method": (
                "把 wordfreq 英文 best(large) 词表按 Zipf 频率降序排序（并列按字母序），"
                "取 1-based 全量排名作为 freq；1 = 最高频。"
                "wordfreq 查不到的个别词按 FrequencyWords en_50k → qwerty-learner coca20000 → 字母序兜底，"
                "排名接在全量词表之后。"
            ),
            "fallback": {
                "frequencywords-en50k": self.fallback_50k_available,
                "coca20000": bool(self.fallback_coca),
            },
        }


# ---------------------------------------------------------------------------
# 组书
# ---------------------------------------------------------------------------
def build_phone_fill(loaded: dict, order: list) -> dict:
    """从已引用的词表里汇总一份「音标补全表」（只补空字段，不改词条/释义）。"""
    fill = {}
    for fname in order:
        for key, e in loaded.get(fname, {}).items():
            slot = fill.setdefault(key, {"uk": "", "us": ""})
            if not slot["uk"] and e["uk"]:
                slot["uk"] = e["uk"]
            if not slot["us"] and e["us"]:
                slot["us"] = e["us"]
    return fill


def prepare_merged(book: dict, loaded: dict):
    """按来源优先级合并全书词条；音标缺失时用同书其它来源补齐。"""
    merged = OrderedDict()
    for fname in book["allSources"]:
        for key, e in loaded[fname].items():
            if key not in merged:
                merged[key] = {
                    "w": e["w"],
                    "uk": e["uk"],
                    "us": e["us"],
                    "tr": list(e["tr"]),
                }
            else:
                m = merged[key]
                if not m["uk"] and e["uk"]:
                    m["uk"] = e["uk"]
                if not m["us"] and e["us"]:
                    m["us"] = e["us"]
    return merged


def choose_selected(book: dict, loaded: dict, merged: dict, freq: FrequencyProvider) -> set:
    selected = set()
    if book["selectedMode"] == "source":
        selected.update(loaded[book["selectedSource"]].keys())
    elif book["selectedMode"] == "pool_fill":
        pool = {}
        for fname in book["selectedPool"]:
            pool.update(loaded[fname])
        selected.update(pool.keys())
        need = book["selectedTarget"] - len(selected)
        if need > 0:
            fill_words = []
            seen = set(selected)
            for fname in book["selectedFill"]:
                for key in loaded[fname].keys():
                    if key not in seen:
                        seen.add(key)
                        fill_words.append(key)
            fill_words.sort(key=lambda k: (freq.get(k), k))
            selected.update(fill_words[:need])
    else:
        raise ValueError(f"unknown selectedMode {book['selectedMode']}")
    # 精简版必须 ⊆ 全部
    return selected & set(merged.keys())


def make_book(
    book: dict,
    loaded: dict,
    merged: dict,
    freq: FrequencyProvider,
    generated_at: str,
    phone_fill: dict = None,
):
    selected = choose_selected(book, loaded, merged, freq)

    words = []
    phone_mirrored = 0
    phone_filled = 0
    manual_ipa = 0
    empty_phone = 0
    tr_no_cjk = 0
    for key, e in merged.items():
        uk, us = e["uk"], e["us"]
        if phone_fill is not None:
            gf = phone_fill.get(key)
            if gf:
                if not uk and gf["uk"]:
                    uk = gf["uk"]
                    phone_filled += 1
                if not us and gf["us"]:
                    us = gf["us"]
                    phone_filled += 1
        if not uk and not us and key in MANUAL_IPA:
            uk, us = MANUAL_IPA[key]
            manual_ipa += 1
        if not uk and us:
            uk = us
            phone_mirrored += 1
        elif not us and uk:
            us = uk
            phone_mirrored += 1
        if not uk and not us:
            empty_phone += 1
        if not any("\u4e00" <= ch <= "\u9fff" for ch in "".join(e["tr"])):
            tr_no_cjk += 1
        words.append(
            {
                "w": e["w"],
                "uk": uk,
                "us": us,
                "tr": e["tr"],
                "core": key in selected,
                "freq": freq.get(key),
            }
        )
    words.sort(key=lambda x: x["w"].lower())

    doc = {
        "id": book["id"],
        "name": book["name"],
        "generatedAt": generated_at,
        "words": words,
    }
    diagnostics = {
        "phone_mirrored": phone_mirrored,
        "phone_filled": phone_filled,
        "manual_ipa": manual_ipa,
        "empty_phone": empty_phone,
        "tr_no_cjk": tr_no_cjk,
        "selected": sum(1 for w in words if w["core"]),
        "all": len(words),
        "freq_sources": dict(Counter(freq.source_of(k) for k in merged.keys())),
    }
    return doc, diagnostics


def book_meta(book: dict, doc: dict) -> dict:
    return {
        "id": book["id"],
        "name": book["name"],
        "fullName": book["fullName"],
        "englishName": book["englishName"],
        "code": book["code"],
        "tagline": book["tagline"],
        "description": book["description"],
        "counts": {
            "selected": sum(1 for w in doc["words"] if w["core"]),
            "all": len(doc["words"]),
        },
        "selectedLabel": book["selectedLabel"],
        "selectedRule": book["selectedRule"],
        "sources": [
            {
                "file": fname,
                "name": SOURCE_META[fname],
                "url": f"{QWERTY_BLOB}/{fname}",
            }
            for fname in book["allSources"]
        ],
    }


# ---------------------------------------------------------------------------
# 自检
# ---------------------------------------------------------------------------
def validate(books_docs: dict, meta_list: list, out_dir: pathlib.Path, sizes: dict):
    errors = []
    ids = ["gaokao", "cet4", "cet6", "kaoyan", "ielts"]
    if [m["id"] for m in meta_list] != ids:
        errors.append("books order must be gaokao, cet4, cet6, kaoyan, ielts")
    for m in meta_list:
        doc = books_docs[m["id"]]
        words = doc["words"]
        if m["counts"]["selected"] > m["counts"]["all"]:
            errors.append(f"{m['id']}: selected > all")
        if m["counts"]["selected"] < 800:
            errors.append(f"{m['id']}: selected < 800")
        if m["counts"]["all"] <= 1000:
            errors.append(f"{m['id']}: all <= 1000")
        if m["counts"]["all"] != len(words):
            errors.append(f"{m['id']}: counts.all != len(words)")
        if m["counts"]["selected"] != sum(1 for w in words if w["core"]):
            errors.append(f"{m['id']}: counts.selected != core count")
        keys = [w["w"].lower() for w in words]
        if keys != sorted(keys):
            errors.append(f"{m['id']}: words not sorted A->Z")
        if len(keys) != len(set(keys)):
            errors.append(f"{m['id']}: duplicate w.toLowerCase()")
        for w in words:
            if not WORD_RE.match(w["w"]) or len(w["w"]) > MAX_WORD_LEN:
                errors.append(f"{m['id']}: bad word {w['w']!r}")
            if not isinstance(w["freq"], int) or w["freq"] < 1:
                errors.append(f"{m['id']}: bad freq {w['w']!r}")
            if not isinstance(w["core"], bool):
                errors.append(f"{m['id']}: core not bool {w['w']!r}")
            if not isinstance(w["tr"], list) or not w["tr"]:
                errors.append(f"{m['id']}: empty tr {w['w']!r}")
            if "/" in w["uk"] or "/" in w["us"]:
                errors.append(f"{m['id']}: slash in phone {w['w']!r}")
            if TAG_RE.search(w["w"]) or CONTROL_RE.search(w["w"]):
                errors.append(f"{m['id']}: control/html in w {w['w']!r}")
            for t in w["tr"]:
                if CONTROL_RE.search(t):
                    errors.append(f"{m['id']}: control char in tr {w['w']!r}")
        for fname in [f"{m['id']}.json"]:
            if sizes[fname] >= 1_600_000:
                errors.append(f"{fname}: {sizes[fname]} bytes >= 1.6MB")
    # 全部词嵌套：高考 ⊆ 四级 ⊆ 六级 ⊆ 考研
    wraps = [("gaokao", "cet4"), ("cet4", "cet6"), ("cet6", "kaoyan")]
    for small, big in wraps:
        s = {w["w"].lower() for w in books_docs[small]["words"]}
        b = {w["w"].lower() for w in books_docs[big]["words"]}
        if not s <= b:
            errors.append(f"all-list nesting broken: {small} not subset of {big}: {sorted(s - b)[:5]}")
    # 精选 ⊆ 全部（同一文件内 core ⊆ words 自明，这里再确认 core 词都能在 all 词表里找到）
    for m in meta_list:
        doc = books_docs[m["id"]]
        if sum(1 for w in doc["words"] if w["core"]) != m["counts"]["selected"]:
            errors.append(f"{m['id']}: core/selected mismatch")
    return errors


# ---------------------------------------------------------------------------
# 主流程
# ---------------------------------------------------------------------------
def dumps(obj, pretty: bool = False) -> str:
    if pretty:
        return json.dumps(obj, ensure_ascii=False, indent=2) + "\n"
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Build Moci vocabulary data")
    parser.add_argument("--dicts", type=pathlib.Path, default=DEFAULT_DICT_DIR)
    parser.add_argument("--out", type=pathlib.Path, default=ROOT / "public" / "data")
    parser.add_argument("--en50k", type=pathlib.Path, default=DEFAULT_EN50K)
    parser.add_argument(
        "--generated-at",
        default=os.environ.get("MOCI_GENERATED_AT"),
        help="ISO UTC 时间；默认当前时间（仅影响 generatedAt，不影响词表）",
    )
    args = parser.parse_args(argv)

    now = dt.datetime.now(dt.timezone.utc)
    generated_at = args.generated_at or now.strftime("%Y-%m-%dT%H:%M:%S.") + (
        f"{now.microsecond // 1000:03d}Z"
    )
    out_dir = args.out
    out_dir.mkdir(parents=True, exist_ok=True)
    dict_dir = args.dicts
    if not dict_dir.exists():
        raise SystemExit(
            f"词表目录不存在：{dict_dir}\n请先 sparse clone qwerty-learner @ {QWERTY_COMMIT}（见脚本头部）"
        )

    used_files = []
    for book in BOOK_SPECS:
        for fname in book["allSources"]:
            if fname not in used_files:
                used_files.append(fname)

    t0 = __import__("time").time()
    loaded = {}
    print("== sources ==")
    for fname in used_files:
        entries, stats = load_source(dict_dir, fname)
        loaded[fname] = entries
        print(
            f"{fname:34s} rows={stats['rows']:5d} kept={stats['kept']:5d} "
            f"phrase={stats['phrase']:4d} nonword={stats['nonword']:4d} "
            f"no_trans={stats['no_trans']:3d} dup={stats['dup']:3d}"
        )
    print(f"loaded in {__import__('time').time() - t0:.1f}s")

    freq = FrequencyProvider(dict_dir, args.en50k)
    print(
        f"\n== frequency ==\nwordfreq {freq.version}: {freq.max_rank} ranked entries; "
        f"en_50k fallback={'yes' if freq.fallback_50k_available else 'no'} "
        f"({len(freq.fallback_50k)} words); coca20000 fallback={len(freq.fallback_coca)} words"
    )

    phone_fill = build_phone_fill(loaded, PHONE_FILL_ORDER)
    print(
        f"phone fill lexicon: {len(phone_fill)} words "
        f"({sum(1 for e in phone_fill.values() if e['uk'])} with UK, "
        f"{sum(1 for e in phone_fill.values() if e['us'])} with US)"
    )

    prepared = {}
    all_display = {}
    for book in BOOK_SPECS:
        merged = prepare_merged(book, loaded)
        prepared[book["id"]] = merged
        for key, e in merged.items():
            all_display.setdefault(key, e["w"])
    freq.prefetch(all_display)
    print(f"freq usage: {dict(freq.usage)}")
    for src, words in sorted(freq.by_source.items()):
        if src != "wordfreq":
            print(f"  freq fallback [{src}] ({len(words)}): {', '.join(words[:12])}"
                  + (" …" if len(words) > 12 else ""))

    books_docs = {}
    diagnostics = {}
    for book in BOOK_SPECS:
        doc, diag = make_book(
            book,
            loaded,
            prepared[book["id"]],
            freq,
            generated_at,
            phone_fill=phone_fill,
        )
        books_docs[book["id"]] = doc
        diagnostics[book["id"]] = diag
        print(
            f"\n== {book['id']} ==\n  all={diag['all']} selected={diag['selected']} "
            f"phone_filled={diag['phone_filled']} phone_mirrored={diag['phone_mirrored']} "
            f"manual_ipa={diag['manual_ipa']} empty_phone={diag['empty_phone']} "
            f"tr_no_cjk={diag['tr_no_cjk']}\n"
            f"  freq_sources={diag['freq_sources']}"
        )

    meta_list = [book_meta(book, books_docs[book["id"]]) for book in BOOK_SPECS]
    books_doc = {
        "version": 1,
        "generatedAt": generated_at,
        "frequencySource": {
            "name": f"wordfreq {freq.version} (English best, Zipf 全量排名)",
            "url": "https://github.com/rspeer/wordfreq",
            "license": "Apache-2.0（代码）/ CC-BY-SA-4.0（数据）",
        },
        "books": meta_list,
    }

    writes = {"books.json": dumps(books_doc, pretty=True)}
    for book in BOOK_SPECS:
        writes[f"{book['id']}.json"] = dumps(books_docs[book["id"]])

    # 频率溯源文件（可选，不进入前端）
    freq_doc = {
        "generatedAt": generated_at,
        "source": freq.metadata(),
        "baseSource": {
            "name": "qwerty-learner",
            "url": QWERTY_REPO,
            "commit": QWERTY_COMMIT,
            "license": "GPL-3.0",
        },
        "fallbackWords": {
            src: words
            for src, words in sorted(freq.by_source.items())
            if src != "wordfreq"
        },
        "books": {
            book["id"]: {
                "words": diagnostics[book["id"]]["all"],
                "selected": diagnostics[book["id"]]["selected"],
                "freqSources": diagnostics[book["id"]]["freq_sources"],
            }
            for book in BOOK_SPECS
        },
    }
    writes["frequency.json"] = dumps(freq_doc, pretty=True)

    for fname, content in writes.items():
        (out_dir / fname).write_bytes(content.encode("utf-8"))

    sizes = {fname: (out_dir / fname).stat().st_size for fname in writes}
    print("\n== wrote ==")
    for fname, size in sizes.items():
        print(f"  {fname:18s} {size:8d} bytes ({size / 1024:.0f} KiB)")

    errors = validate(books_docs, meta_list, out_dir, sizes)
    # 无 BOM / 可解析 / 无控制字符
    for fname in writes:
        raw = (out_dir / fname).read_bytes()
        if raw.startswith(b"\xef\xbb\xbf"):
            errors.append(f"{fname}: has BOM")
        try:
            json.loads(raw.decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{fname}: invalid JSON: {exc}")

    print("\n== validation ==")
    warnings = []
    for book in BOOK_SPECS:
        d = diagnostics[book["id"]]
        if d["empty_phone"]:
            warnings.append(
                f"{book['id']}: {d['empty_phone']} word(s) still have empty UK+US after fill"
            )
    for w in warnings:
        print("  WARN:", w)
    if errors:
        for e in errors:
            print("  FAIL:", e)
        return 1
    print(
        "  PASS: counts, selected⊆all, sorting, uniqueness, freq>=1, phone format, "
        "BOM, JSON, nested all-lists, file size"
    )
    total_unique = set()
    for doc in books_docs.values():
        total_unique.update(w["w"].lower() for w in doc["words"])
    print(f"  unique words across 5 books: {len(total_unique)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
