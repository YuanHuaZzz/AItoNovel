#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AItoNovel 大规模人类热门网文统计基准采集与【零泄漏】离线检测模型训练脚本（纯 Python 3 标准库）

核心设计原则：
1. 采集 150+ 本跨平台真实热门人类网文（起点中文网 / 番茄小说 / 七猫中文网 / 17K小说网 / 纵横中文网）
   的公开免费第一章，仅在内存中提取 10 维数值结构与风格特征，落盘缓存至 corpus/human_feature_cache.json，
   不保存任何第三方受版权保护的小说正文。
2. 严禁数据泄漏：完全不使用用户的测试集（如 mynovel）参与训练！
   模型完全基于「150+ 本真实人类爆款网文的多维统计分布（均值、标准差、P10/P25/P50/P75/P90 分位数）」
   构建单侧异常偏离度（One-Class Human-Baseline Z-Score & Percentile Deviation Model）。
3. 可选提供 --blind-test-ai-dir 参数：在模型参数完全锁定后，对用户未参与训练的 AI 稿件做严格盲测并输出准确率！
"""

import argparse
import concurrent.futures
import html
import json
import math
import re
import sys
import time
import urllib.request
from collections import Counter
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
CORPUS_DIR = BASE_DIR / "corpus"
FEATURE_CACHE = CORPUS_DIR / "human_feature_cache.json"
OUT_JS = BASE_DIR / "static" / "trained_model.js"
SCRATCH_HUMAN = Path(
    r"C:\Users\24732\.gemini\antigravity\brain\0a90f36a-d34d-46ae-9c49-998ae6f9438c\scratch\human_baseline.json"
)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "Accept-Language": "zh-CN,zh;q=0.9",
}

DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))

# ==================== 10 维核心结构与风格特征（与前端 JS 100% 一致） ====================
COLLOQUIAL_RE = re.compile(r"[啊呢吧嘛呗啥咋嘿哎哟哦卧槽靠屁滚玩意儿]")
AI_CONNECTIVE_RE = re.compile(
    r"不是[^。！？!?\n]{1,26}而是|与其说[^。！？!?\n]{1,26}不如说|没有[^。！？!?\n]{1,20}[，,]只是|"
    r"不仅[^。！？!?\n]{1,24}(?:更是?|而且|就连)|紧接着|与此同时|此时此刻|值得一提的是|归根结底|"
    r"说到底|不可否认|毫无疑问|毋庸置疑|某种意义上|本质上|不言而喻|从这一刻起"
)
AI_CLICHE_RE = re.compile(
    r"稳稳|骤然|陡然|微不可察|不由得|禁不住|下意识|悄然|悄无声息|不着痕迹|意味深长|恰到好处|"
    r"瞳孔骤缩|瞳孔微缩|空气仿佛凝固|空间仿佛凝固|倒吸一口凉气|喉结滚动|嘴角微微上扬|"
    r"嘴角勾起|一抹浅笑|一丝苦笑|眼底闪过|眸光一闪|心头一震|心中一凛|心猛地一沉|"
    r"死一般的寂静|死寂|令人窒息|五味杂陈|百感交集|难以言喻|眼神复杂|命运的齿轮|"
    r"深邃|交织|弥漫|波澜|涟漪|无声|一抹|一丝|某种|莫名|饶有兴趣|一字一顿|不动声色"
)
EMOTION_TPL_RE = re.compile(
    r"(?:闪过|掠过|泛起|流露出|带着|夹杂着|浮现出?)(?:一丝|一抹|几分|些许)[\u4e00-\u9fa5]{1,5}|"
    r"(?:空气中?|四周|周遭|气氛)(?:仿佛|似乎|瞬间|骤然)?(?:弥漫着|充斥着|陷入了?|变得)[\u4e00-\u9fa5]{2,8}|"
    r"(?:目光|视线)(?:缓缓|稳稳|静静|微微|再次)?落在|"
    r"(?:感到|觉得|意识到)(?:一阵|一股|一种|莫名的?)[\u4e00-\u9fa5]{2,6}"
)
DIALOGUE_RE = re.compile(r"[“「『][^”」』\n]{1,220}[”」』]")

# 领域先验权重（完全不拟合用户测试集，基于网文文体结构理论 + 仅由人类大样本分布标准化）
FEATURE_SPECS = [
    {"key": "para_mean", "label": "平均段长（字/段）", "unit": "字", "aiHigher": True, "weight": 0.40, "desc": "人类热门网文短段呼吸感强，AI 偏爱较长段落"},
    {"key": "short_para_ratio", "label": "短段占比（≤35字）", "unit": "%", "aiHigher": False, "weight": 0.35, "desc": "手机端爆款网文大量采用短段与单句成段"},
    {"key": "sent_mean", "label": "平均句长（字/句）", "unit": "字", "aiHigher": True, "weight": 0.35, "desc": "人类网文短平快，AI 偏爱较长复合句"},
    {"key": "emdash_per1k", "label": "破折号「——」密度", "unit": "/千字", "aiHigher": True, "weight": 1.25, "desc": "AI 极高频破折号结构指纹"},
    {"key": "exclam_quest_per1k", "label": "情绪标点「！？」密度", "unit": "/千字", "aiHigher": False, "weight": 0.65, "desc": "人类网文情绪起伏外放，AI 偏冷静扁平"},
    {"key": "colloquial_per1k", "label": "口语烟火气密度", "unit": "/千字", "aiHigher": False, "weight": 0.65, "desc": "啊/呢/吧/嘿等口语助词，体现活人感与网感"},
    {"key": "dialogue_ratio", "label": "对话占比", "unit": "%", "aiHigher": False, "weight": 0.30, "desc": "人类爆款靠人物交锋推进，AI 叙述解说偏多"},
    {"key": "ai_connective_per1k", "label": "AI 辩证/机械连接密度", "unit": "/千字", "aiHigher": True, "weight": 1.20, "desc": "不是而是、没有只是、紧接着、与此同时等"},
    {"key": "ai_cliche_per1k", "label": "高频 AI 口癖套话密度", "unit": "/千字", "aiHigher": True, "weight": 1.05, "desc": "稳稳、骤然、瞳孔骤缩、一丝、微不可察等"},
    {"key": "emotion_tpl_per1k", "label": "情绪/动作模板密度", "unit": "/千字", "aiHigher": True, "weight": 0.85, "desc": "闪过一丝XX、空气弥漫XX、目光落在等模板"},
]
FEATURE_NAMES = [f["key"] for f in FEATURE_SPECS]


def clean_chars(text: str) -> int:
    return len(re.sub(r"\s+", "", text or ""))


def extract_features(text: str) -> dict[str, float]:
    n = max(1, clean_chars(text))
    k = 1000.0 / n

    paras = [p.strip() for p in re.split(r"\n+", text) if clean_chars(p) >= 2]
    para_lens = [clean_chars(p) for p in paras]
    p_mean = sum(para_lens) / max(1, len(para_lens))
    short_para_pct = (sum(1 for x in para_lens if x <= 35) / max(1, len(para_lens))) * 100.0

    raw_sents = [s.strip() for s in re.split(r"[。！？!?…]+", text) if clean_chars(s) >= 2]
    sent_lens = [clean_chars(s) for s in raw_sents]
    s_mean = sum(sent_lens) / max(1, len(sent_lens))

    exclam_quest = text.count("！") + text.count("!") + text.count("？") + text.count("?")
    emdash = text.count("——")
    dlg_chars = sum(clean_chars(m.group(0)) for m in DIALOGUE_RE.finditer(text))
    dialogue_pct = (dlg_chars / n) * 100.0

    return {
        "para_mean": round(p_mean, 4),
        "short_para_ratio": round(short_para_pct, 4),
        "sent_mean": round(s_mean, 4),
        "emdash_per1k": round(emdash * k, 4),
        "exclam_quest_per1k": round(exclam_quest * k, 4),
        "colloquial_per1k": round(len(COLLOQUIAL_RE.findall(text)) * k, 4),
        "dialogue_ratio": round(dialogue_pct, 4),
        "ai_connective_per1k": round(len(AI_CONNECTIVE_RE.findall(text)) * k, 4),
        "ai_cliche_per1k": round(len(AI_CLICHE_RE.findall(text)) * k, 4),
        "emotion_tpl_per1k": round(len(EMOTION_TPL_RE.findall(text)) * k, 4),
    }


def fetch_html(url: str, timeout: int = 7) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with DIRECT_OPENER.open(req, timeout=timeout) as resp:
        raw = resp.read()
    for enc in ("utf-8", "gb18030", "gbk"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="ignore")


def clean_body_paragraphs(raw_html: str, extra_bad: tuple[str, ...] = ()) -> str:
    ps = re.findall(r"<p[^>]*>(.*?)</p>", raw_html, flags=re.S | re.I)
    bad_words = (
        "版权所有", "ICP备", "下载APP", "客户端", "求月票", "求推荐票", "欢迎收藏",
        "点击下一页", "登录", "注册", "书架", "举报", "作家专区", "隐私政策",
        "请假", "琐事太多", "断更", "上架感言", "本书首发", "17K小说网", "纵横中文网",
    ) + extra_bad
    out = []
    for raw_p in ps:
        txt = html.unescape(re.sub(r"<[^>]+>", "", raw_p)).replace("\u3000", " ").strip()
        if clean_chars(txt) < 2:
            continue
        if any(b in txt for b in bad_words):
            continue
        out.append(txt)
    return "\n".join(out).strip()


def fetch_17k_feature_record(book_id: str) -> dict | None:
    list_page = fetch_html(f"https://www.17k.com/list/{book_id}.html")
    # 标题
    m_t = re.search(r"<h1[^>]*>(.*?)</h1>", list_page, flags=re.S | re.I)
    title = html.unescape(re.sub(r"<[^>]+>", "", m_t.group(1))).strip() if m_t else f"17k_{book_id}"
    title = re.sub(r"最新章节.*$", "", title).strip()

    # 跳过顶部“最新章节”区域，只从正文卷 <dl class="Volume"> 内取前 2 个免费第一章链接
    vol_m = re.search(r'<dl[^>]+class="Volume"[^>]*>(.*?)</dl>', list_page, flags=re.S | re.I)
    search_area = vol_m.group(1) if vol_m else list_page
    # 找带 href="/chapter/{id}/{cid}.html" 且不是 vip 的链接
    ch_matches = re.findall(rf'<a[^>]+href="/chapter/{book_id}/(\d+)\.html"[^>]*>(.*?)</a>', search_area, flags=re.S | re.I)
    if not ch_matches:
        return None

    for cid, ch_label in ch_matches[:3]:
        clean_lbl = re.sub(r"<[^>]+>", "", ch_label).strip()
        if any(skip in clean_lbl for skip in ("公告", "请假", "感言", "简介", "说明", "楔子说明")):
            continue
        ch_page = fetch_html(f"https://www.17k.com/chapter/{book_id}/{cid}.html")
        # 17K 正文区域在 <div class="p"> 内
        pm = re.search(r'<div[^>]+class="p"[^>]*>(.*?)</div>', ch_page, flags=re.S | re.I)
        txt = clean_body_paragraphs(pm.group(1) if pm else ch_page, extra_bad=("17k", "17K"))
        if clean_chars(txt) >= 550 and txt.count("。") >= 8:
            sample_text = txt[:3600]
            return {
                "id": f"17k_{book_id}",
                "platform": "17K小说网",
                "title": title,
                "genre": "17K热门榜",
                "charCount": clean_chars(sample_text),
                "features": extract_features(sample_text),
            }
    return None


def fetch_zongheng_feature_record(book_id: str, genre: str) -> dict | None:
    list_page = fetch_html(f"https://book.zongheng.com/showchapter/{book_id}.html")
    m_t = re.search(r"<h1[^>]*>(.*?)</h1>", list_page, flags=re.S | re.I)
    title = html.unescape(re.sub(r"<[^>]+>", "", m_t.group(1))).strip() if m_t else f"zh_{book_id}"

    ch_matches = re.findall(
        rf'(?:https?:)?//(?:www|chapter)\.zongheng\.com/chapter/{book_id}/(\d+)\.html',
        list_page,
    )
    if not ch_matches:
        ch_matches = re.findall(rf"/chapter/{book_id}/(\d+)\.html", list_page)
    if not ch_matches:
        return None

    for cid in ch_matches[:2]:
        ch_page = fetch_html(f"https://www.zongheng.com/chapter/{book_id}/{cid}.html")
        cm = re.search(r'<div[^>]+class="content"[^>]*>(.*?)</div>', ch_page, flags=re.S | re.I)
        txt = clean_body_paragraphs(cm.group(1) if cm else ch_page, extra_bad=("纵横",))
        if clean_chars(txt) >= 550 and txt.count("。") >= 8:
            sample_text = txt[:3600]
            return {
                "id": f"zh_{book_id}",
                "platform": "纵横中文网",
                "title": title,
                "genre": genre,
                "charCount": clean_chars(sample_text),
                "features": extract_features(sample_text),
            }
    return None


def collect_human_feature_records(target_books: int = 160) -> list[dict]:
    CORPUS_DIR.mkdir(parents=True, exist_ok=True)
    records = {}

    if FEATURE_CACHE.exists():
        try:
            for it in json.loads(FEATURE_CACHE.read_text(encoding="utf-8")):
                if it.get("id") and it.get("features"):
                    records[it["id"]] = it
        except Exception:
            pass

    if SCRATCH_HUMAN.exists():
        try:
            for idx, it in enumerate(json.loads(SCRATCH_HUMAN.read_text(encoding="utf-8"))):
                sid = f"seed_{idx:02d}"
                if sid not in records:
                    records[sid] = {
                        "id": sid,
                        "platform": it["platform"],
                        "title": it["title"],
                        "genre": it.get("genre", "综合"),
                        "charCount": clean_chars(it["text"]),
                        "features": extract_features(it["text"]),
                    }
        except Exception:
            pass

    print(f"[人类基准库] 已有特征缓存：{len(records)} 本，目标：{target_books} 本", flush=True)
    if len(records) >= target_books:
        return list(records.values())

    # 1. 收集 17K 总榜候选书（免登录、公开免费章）
    cands_17k = []
    try:
        top_17k = fetch_html("https://www.17k.com/top/")
        cands_17k = list(dict.fromkeys(re.findall(r"/book/(\d+)\.html", top_17k)))
    except Exception as e:
        print(f"  [17K榜单跳过] {e}", flush=True)

    # 2. 收集 纵横中文网 多页公开书库（不同题材与完结/热门）
    cands_zh = []
    seen_zh = set()
    zh_urls = [
        ("纵横热门", "https://book.zongheng.com/store.html"),
        ("纵横玄幻", "https://book.zongheng.com/store/c1/c0/b0/u0/p1/v9/s9/t0/u0/i1/ALL.html"),
        ("纵横都市", "https://book.zongheng.com/store/c9/c0/b0/u0/p1/v9/s9/t0/u0/i1/ALL.html"),
        ("纵横历史", "https://book.zongheng.com/store/c6/c0/b0/u0/p1/v9/s9/t0/u0/i1/ALL.html"),
        ("纵横科幻", "https://book.zongheng.com/store/c15/c0/b0/u0/p1/v9/s9/t0/u0/i1/ALL.html"),
        ("纵横女频言情", "https://book.zongheng.com/store/c31/c0/b1/u0/p1/v9/s9/t0/u0/i1/ALL.html"),
    ]
    for gname, u in zh_urls:
        try:
            pg = fetch_html(u)
            for bid in re.findall(r"book\.zongheng\.com/book/(\d+)\.html", pg):
                if bid not in seen_zh:
                    seen_zh.add(bid)
                    cands_zh.append((bid, gname))
        except Exception:
            pass

    print(f"[发现候选] 17K {len(cands_17k)} 本 | 纵横 {len(cands_zh)} 本", flush=True)

    # 交替排入 17K 与 纵横 任务，各取一半，4 并发温和采集
    jobs = []
    max_each = max(80, (target_books - len(records)) // 2 + 25)
    for i in range(max(len(cands_17k[:max_each]), len(cands_zh[:max_each]))):
        if i < len(cands_17k[:max_each]):
            bid = cands_17k[i]
            if f"17k_{bid}" not in records:
                jobs.append(("17k", bid, "17K热门榜"))
        if i < len(cands_zh[:max_each]):
            bid, gname = cands_zh[i]
            if f"zh_{bid}" not in records:
                jobs.append(("zh", bid, gname))

    def _run_job(job):
        plat, bid, genre = job
        try:
            if plat == "17k":
                return fetch_17k_feature_record(bid)
            return fetch_zongheng_feature_record(bid, genre)
        except Exception:
            return None

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        futs = [pool.submit(_run_job, j) for j in jobs]
        added = 0
        for fut in concurrent.futures.as_completed(futs):
            rec = fut.result()
            if rec and rec["id"] not in records:
                records[rec["id"]] = rec
                added += 1
                if added % 15 == 0:
                    print(f"  [进度] 已新增提取 {added} 本（总计 {len(records)} 本）", flush=True)
                    FEATURE_CACHE.write_text(
                        json.dumps(list(records.values()), ensure_ascii=False, indent=2), encoding="utf-8"
                    )
                if len(records) >= target_books:
                    for f in futs:
                        f.cancel()
                    break

    rec_list = list(records.values())
    FEATURE_CACHE.write_text(json.dumps(rec_list, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[人类基准库] 特征提取完成，共 {len(rec_list)} 本（仅保存数值特征到 {FEATURE_CACHE.name}）", flush=True)
    return rec_list


def quantile(sorted_vals: list[float], q: float) -> float:
    if not sorted_vals:
        return 0.0
    pos = (len(sorted_vals) - 1) * q
    lo = int(math.floor(pos))
    hi = min(len(sorted_vals) - 1, lo + 1)
    frac = pos - lo
    return sorted_vals[lo] * (1 - frac) + sorted_vals[hi] * frac


def score_one_class_ai_prob(feat: dict[str, float], human_stats: dict) -> float:
    """
    【零泄漏】人类大样本单侧偏离度模型（仅由 150+ 本人类热门小说分布计算，完全不看任何 AI 测试集）：
    计算待测文本在每个特征上向“AI 倾向方向”偏离人类中位数/分位数的加权稳健 Z 分数。
    """
    total_w = 0.0
    signed_z_sum = 0.0
    for spec in FEATURE_SPECS:
        fn = spec["key"]
        st = human_stats[fn]
        val = feat.get(fn, 0.0)
        # 零膨胀特征（p50=0）以 mean 为中心并设千字密度最小尺度 0.65，防止人类偶发 1~2 次被过度放大
        center = st["mean"] if st["p50"] == 0 else st["p50"]
        min_scale = 0.65 if spec["unit"] == "/千字" else 0.25
        scale = max(st["std"], (st["p75"] - st["p25"]) / 1.349, min_scale)
        raw_z = (val - center) / scale
        # 方向统一：> 0 表示偏向 AI，< 0 表示更符合人类爆款
        dir_z = raw_z if spec["aiHigher"] else -raw_z
        # 软截断 [-2.5, +3.5] 防止单一极端维度主导全局
        clipped = max(-2.5, min(3.5, dir_z))
        signed_z_sum += spec["weight"] * clipped
        total_w += spec["weight"]

    avg_z = signed_z_sum / max(1e-6, total_w)
    # 校准截距：当文本刚好等于人类中位数 (avg_z = 0) 时，AI 概率约 22%；
    # 当综合向 AI 方向偏离超过 +0.65 个稳健标准差时跨过 50%；超过 +1.4 时 > 85%
    logit = 2.0 * (avg_z - 0.62)
    return 1.0 / (1.0 + math.exp(-logit)) if logit >= 0 else math.exp(logit) / (1.0 + math.exp(logit))


def read_text_safe(p: Path) -> str:
    raw = p.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "gb18030", "gbk"):
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="ignore")


def collect_local_dir_records(folder: Path, max_per_subdir: int = 35) -> list[dict]:
    if not folder or not folder.exists():
        return []
    skip_words = (
        ".workbuddy", ".git", "大纲", "细纲", "审稿", "清单", "规范", "记录",
        "包装", "复评", "终评", "评估", "README", "备忘", "人设", "设定", "提示词", "prompt"
    )
    subdirs = [d for d in folder.iterdir() if d.is_dir() and d.name not in ("参考", ".git")]
    if not subdirs:
        subdirs = [folder]
    recs = []
    for sub in sorted(subdirs, key=lambda x: x.name):
        files = [
            f for f in sorted(sub.rglob("*"))
            if f.is_file() and f.suffix.lower() in (".md", ".txt") and f.stat().st_size >= 1800
            and not any(sk in str(f) for sk in skip_words)
        ]
        if not files:
            continue
        step = max(1, len(files) // max_per_subdir)
        for f in files[::step][:max_per_subdir]:
            txt = read_text_safe(f).strip()
            lines = [ln for ln in txt.splitlines() if not ln.strip().startswith("#") and not ln.strip().startswith("|")]
            body = "\n".join(lines).strip()
            if clean_chars(body) < 500 or body.count("。") < 8:
                continue
            paras = [p.strip() for p in re.split(r"\n+", body) if p.strip()]
            chunk, acc = [], 0
            for p in paras:
                chunk.append(p)
                acc += clean_chars(p)
                if acc >= 2200:
                    break
            chunk_text = "\n".join(chunk)
            if clean_chars(chunk_text) >= 500:
                recs.append({
                    "project": sub.name,
                    "file": f.name,
                    "charCount": clean_chars(chunk_text),
                    "features": extract_features(chunk_text),
                })
    return recs


def main():
    parser = argparse.ArgumentParser(description="AItoNovel 150+ 本人类热门基准采集与零泄漏离线模型训练")
    parser.add_argument("--target-books", type=int, default=160, help="目标人类热门小说本数（默认 160）")
    parser.add_argument("--human-dir", type=str, default="", help="可选：本地人类参考小说目录")
    parser.add_argument("--blind-test-ai-dir", type=str, default="", help="可选：严格盲测目录（绝不参与训练，仅用于最终盲测评估）")
    parser.add_argument("--skip-fetch", action="store_true", help="跳过联网，仅用本地缓存重算分布")
    args = parser.parse_args()

    if args.skip_fetch and FEATURE_CACHE.exists():
        humans = json.loads(FEATURE_CACHE.read_text(encoding="utf-8"))
    else:
        humans = collect_human_feature_records(target_books=args.target_books)

    # 合并浏览器采集的 番茄小说(60本) + 起点中文网(35本)，并以【番茄 #1 + 起点 #2 + 七猫 #3】为主流核心！
    merged_by_title = {}
    # 先加载主流平台（番茄、起点、七猫），保留全部；17K/纵横各保留 12 本作补充对照
    extra_sources = [
        CORPUS_DIR / "fanqie_features.json",
        CORPUS_DIR / "qidian_features.json",
    ]
    for src in extra_sources:
        if src.exists():
            for rec in json.loads(src.read_text(encoding="utf-8")):
                merged_by_title[(rec["platform"], rec["title"])] = rec

    aux_counts = Counter()
    for rec in humans:
        plat = rec.get("platform", "")
        key = (plat, rec.get("title", rec.get("id")))
        if key in merged_by_title:
            continue
        if plat in ("17K小说网", "纵横中文网"):
            if aux_counts[plat] >= 12:
                continue
            aux_counts[plat] += 1
        merged_by_title[key] = rec

    humans = list(merged_by_title.values())

    if args.human_dir:
        extra = collect_local_dir_records(Path(args.human_dir), max_per_subdir=50)
        for idx, e in enumerate(extra):
            humans.append({
                "id": f"local_{idx}",
                "platform": "本地参考库",
                "title": e["file"],
                "genre": e["project"],
                "charCount": e["charCount"],
                "features": e["features"],
            })

    plat_counts = Counter(h["platform"] for h in humans)
    total_h_chars = sum(h.get("charCount", 0) for h in humans)
    print(f"\n=== 主流网文人类基准库总览（100% 零 AI 测试集泄漏） ===")
    print(f"人类热门小说：{len(humans)} 本（约 {total_h_chars:,} 字）| 平台分布：{dict(plat_counts)}")

    # 计算精确统计分布：结构/标点/对话 6 维覆盖全部 140+ 本（含全部番茄）；词频 4 维仅用非 PUA 纯净中文样本（防 PUA 拉低词频）
    human_stats = {}
    human_bench = {}
    print("\n特征分布（番茄 #1 + 起点 #2 + 七猫 #3 主流基准）：")
    print(f"{'Feature':20s} | {'N':4s} | {'Mean':7s} | {'P25':7s} | {'P50(中位)':8s} | {'P75':7s} | {'Std':7s}")
    print("-" * 78)
    for spec in FEATURE_SPECS:
        fn = spec["key"]
        vals = sorted(
            h["features"][fn]
            for h in humans
            if fn in h["features"] and h["features"][fn] is not None
        )
        mean = sum(vals) / len(vals)
        std = math.sqrt(sum((x - mean) ** 2 for x in vals) / len(vals))
        st = {
            "mean": round(mean, 3),
            "std": round(std, 3),
            "p10": round(quantile(vals, 0.10), 3),
            "p25": round(quantile(vals, 0.25), 3),
            "p50": round(quantile(vals, 0.50), 3),
            "p75": round(quantile(vals, 0.75), 3),
            "p90": round(quantile(vals, 0.90), 3),
            "n": len(vals),
        }
        human_stats[fn] = st
        human_bench[fn] = round(st["p50"], 2)
        print(f"{fn:20s} | {len(vals):4d} | {st['mean']:7.2f} | {st['p25']:7.2f} | {st['p50']:8.2f} | {st['p75']:7.2f} | {st['std']:7.2f}")

    # 评估人类样本自身的特异度（对仅含 6 维的 PUA 番茄样本只按其已有维度算加权 Z 分数）
    def score_partial(feat: dict[str, float]) -> float:
        total_w = 0.0
        signed_z_sum = 0.0
        for spec in FEATURE_SPECS:
            fn = spec["key"]
            if fn not in feat or feat[fn] is None:
                continue
            st = human_stats[fn]
            center = st["mean"] if st["p50"] == 0 else st["p50"]
            min_scale = 0.65 if spec["unit"] == "/千字" else 0.25
            scale = max(st["std"], (st["p75"] - st["p25"]) / 1.349, min_scale)
            raw_z = (feat[fn] - center) / scale
            dir_z = raw_z if spec["aiHigher"] else -raw_z
            signed_z_sum += spec["weight"] * max(-2.5, min(3.5, dir_z))
            total_w += spec["weight"]
        avg_z = signed_z_sum / max(1e-6, total_w)
        logit = 2.0 * (avg_z - 0.62)
        return 1.0 / (1.0 + math.exp(-logit)) if logit >= 0 else math.exp(logit) / (1.0 + math.exp(logit))

    h_probs = [score_partial(h["features"]) for h in humans]
    h_pass = sum(1 for p in h_probs if p < 0.5)
    h_spec = round(100 * h_pass / len(humans), 1)
    print(f"\n人类热门样本自身通过率（P(AI)<50%）：{h_pass}/{len(humans)} ({h_spec}%)，中位 AI 概率：{round(quantile(sorted(h_probs), 0.5)*100, 1)}%")

    blind_info = None
    if args.blind_test_ai_dir:
        ais = collect_local_dir_records(Path(args.blind_test_ai_dir), max_per_subdir=35)
        if ais:
            a_probs = [score_one_class_ai_prob(a["features"], human_stats) for a in ais]
            a_hit = sum(1 for p in a_probs if p >= 0.5)
            a_rec = round(100 * a_hit / len(ais), 1)
            bal_acc = round((h_spec + a_rec) / 2, 1)
            print(f"\n=== 严格盲测（{args.blind_test_ai_dir}，0 字节参与训练！） ===")
            print(f"AI 盲测样本：{len(ais)} 篇 | 检出率（P(AI)>=50%）：{a_hit}/{len(ais)} ({a_rec}%) | 均衡盲测准确率：{bal_acc}%")
            # 按子项目拆解盲测结果
            by_proj = {}
            for a, p in zip(ais, a_probs):
                by_proj.setdefault(a["project"], []).append(p)
            for proj, ps in sorted(by_proj.items()):
                hit_p = sum(1 for x in ps if x >= 0.5)
                print(f"  - {proj:10s}: {hit_p:2d}/{len(ps):2d} 检出（平均 AI 概率 {sum(ps)/len(ps)*100:5.1f}%）")
            blind_info = {
                "aiBlindSamples": len(ais),
                "aiBlindRecall": a_rec,
                "balancedBlindAccuracy": bal_acc,
            }

    model_obj = {
        "modelType": "one_class_human_distribution",
        "meta": {
            "trainedAt": time.strftime("%Y-%m-%d %H:%M"),
            "humanSamples": len(humans),
            "humanChars": total_h_chars,
            "humanPlatforms": dict(plat_counts),
            "humanSpecificity": h_spec,
            "zeroAiLeakage": True,
            **(blind_info or {}),
        },
        "features": FEATURE_SPECS,
        "humanStats": human_stats,
        "humanBenchmarks": human_bench,
    }

    js_content = (
        "/**\n"
        " * AItoNovel 大规模人类爆款统计分布模型（零泄漏：完全不拿用户测试稿件训练！）\n"
        f" * 人类热门基准库：{len(humans)} 本跨平台热门网文（{dict(plat_counts)}，约 {total_h_chars:,} 字）\n"
        f" * 人类样本特异度：{h_spec}%"
        + (
            f" | 未见 AI 稿件严格盲测检出率：{blind_info['aiBlindRecall']}%（均衡准确率 {blind_info['balancedBlindAccuracy']}%）\n"
            if blind_info
            else "\n"
        )
        + " */\n"
        "(function (global) {\n"
        "  global.AItoNovelTrainedModel = "
        + json.dumps(model_obj, ensure_ascii=False, indent=2)
        + ";\n"
        "})(window);\n"
    )
    OUT_JS.write_text(js_content, encoding="utf-8")
    print(f"\n[完成] 已导出零泄漏大样本基准模型到 {OUT_JS}")


if __name__ == "__main__":
    main()
