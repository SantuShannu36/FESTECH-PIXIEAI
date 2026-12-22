#!/usr/bin/env python3
"""
Pixie AI — Python NLP & Infographic Image Generation Studio
Uses Pillow, NumPy, Matplotlib, scikit-learn (TF-IDF), and VADER Sentiment.
Reads a JSON payload from stdin and writes a JSON response to stdout.
"""

from __future__ import annotations

import base64
import io
import json
import os
import re
import sys
import time
from collections import Counter
from typing import Any

import numpy as np

# Use importlib.metadata so status checks finish in ~15ms without importing heavy libraries (e.g. torch)
def _try_import(dist_name: str):
    try:
        from importlib import metadata

        return metadata.version(dist_name)
    except Exception:
        return None


def get_status() -> dict[str, Any]:
    return {
        "ok": True,
        "pythonVersion": sys.version.split()[0],
        "libraries": {
            "pillow": _try_import("pillow"),
            "numpy": _try_import("numpy"),
            "matplotlib": _try_import("matplotlib"),
            "scikit_learn": _try_import("scikit-learn"),
            "vaderSentiment": _try_import("vaderSentiment"),
            "torch": _try_import("torch"),
            "transformers": _try_import("transformers"),
        },
    }


def _collect_corpus(dataset: dict[str, Any]) -> tuple[list[str], str]:
    segments: list[str] = []
    for key in ("title", "subtitle", "domainCategory", "summary"):
        val = str(dataset.get(key) or "").strip()
        if val:
            segments.append(val)

    for ins in dataset.get("insights") or []:
        t = str(ins).strip()
        if t:
            segments.append(t)

    blueprint = dataset.get("blueprint") or {}
    if blueprint.get("executiveBrief"):
        segments.append(str(blueprint["executiveBrief"]).strip())

    cols = dataset.get("columns") or []
    rows = dataset.get("rows") or []
    text_cols = [c.get("key") for c in cols if c.get("type") in ("text", "status", None)]
    for row in rows[:150]:
        parts = []
        for ck in text_cols:
            v = str(row.get(ck) or "").strip()
            if v and v not in ("—", "-"):
                parts.append(v)
        if parts:
            segments.append(" ".join(parts))

    raw_preview = str(dataset.get("rawTextPreview") or "").strip()
    if raw_preview and len(segments) < 5:
        segments.append(raw_preview[:4000])

    full_text = "\n".join(segments)
    return segments, full_text


def _extract_entities(full_text: str, dataset: dict[str, Any]) -> dict[str, list[str]]:
    emails = sorted(set(re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", full_text)))[:10]
    currencies = sorted(set(re.findall(r"[$€£¥₹]\s?\d[\d,]*(?:\.\d{1,2})?", full_text)))[:10]
    percentages = sorted(set(re.findall(r"\b\d+(?:\.\d+)?%", full_text)))[:10]
    dates = sorted(
        set(
            re.findall(
                r"\b(?:\d{4}-\d{2}-\d{2}|\d{1,2}/\d{1,2}/\d{2,4}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{2,4})\b",
                full_text,
            )
        )
    )[:10]

    # Proper noun / multi-word capitalized entity candidates
    stop_starts = {
        "The", "This", "That", "These", "Those", "Total", "Average", "Missing",
        "Extracted", "Summary", "Source", "Report", "Table", "Row", "Column",
        "All", "None", "Pending", "Approved", "Paid", "Overdue", "Active",
    }
    entity_candidates = re.findall(r"\b[A-Z][a-z]+(?:\s+[A-Z&][a-zA-Z]*){0,2}\b", full_text)
    filtered = [
        e.strip()
        for e in entity_candidates
        if len(e.strip()) >= 3 and e.strip().split()[0] not in stop_starts
    ]
    top_entities = [name for name, _ in Counter(filtered).most_common(12)]

    # Pull distinct categorical column labels if available
    cols = dataset.get("columns") or []
    rows = dataset.get("rows") or []
    categories: list[str] = []
    for col in cols:
        if col.get("type") in ("status", "text"):
            vals = [str(r.get(col["key"]) or "").strip() for r in rows[:100]]
            uniq = {v for v in vals if v and len(v) <= 28}
            if 2 <= len(uniq) <= 8:
                categories.extend(sorted(uniq)[:6])
                break

    return {
        "emails": emails,
        "currencies": currencies,
        "percentages": percentages,
        "dates": dates,
        "entities": top_entities,
        "categories": categories[:8],
    }


def _extract_keywords(segments: list[str], full_text: str) -> list[dict[str, Any]]:
    cleaned_docs = [re.sub(r"[^A-Za-z\s]", " ", s) for s in segments]
    cleaned_docs = [d.strip() for d in cleaned_docs if len(d.strip()) >= 3]
    if not cleaned_docs:
        return []

    try:
        from sklearn.feature_extraction.text import TfidfVectorizer

        vectorizer = TfidfVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            max_features=120,
            token_pattern=r"(?u)\b[a-zA-Z]{3,}\b",
        )
        matrix = vectorizer.fit_transform(cleaned_docs)
        scores = np.asarray(matrix.mean(axis=0)).ravel()
        terms = vectorizer.get_feature_names_out()
        ranked_idx = np.argsort(scores)[::-1][:12]
        out = []
        max_score = float(scores[ranked_idx[0]]) if len(ranked_idx) > 0 and scores[ranked_idx[0]] > 0 else 1.0
        for idx in ranked_idx:
            sc = float(scores[idx])
            if sc <= 0:
                continue
            out.append(
                {
                    "term": str(terms[idx]),
                    "score": round(sc / max_score, 3),
                }
            )
        if out:
            return out
    except Exception:
        pass

    # Fallback frequency counter if TF-IDF gets degenerate input
    basic_stop = {
        "the", "and", "for", "with", "that", "this", "from", "are", "was",
        "were", "have", "has", "not", "but", "into", "across", "per", "all",
    }
    words = [w.lower() for w in re.findall(r"\b[a-zA-Z]{3,}\b", full_text)]
    counts = Counter(w for w in words if w not in basic_stop).most_common(12)
    max_c = counts[0][1] if counts else 1
    return [{"term": w, "score": round(c / max_c, 3)} for w, c in counts]


def _numeric_stats(dataset: dict[str, Any]) -> list[dict[str, Any]]:
    cols = dataset.get("columns") or []
    rows = dataset.get("rows") or []
    stats_list: list[dict[str, Any]] = []
    for col in cols:
        if col.get("type") not in ("number", "currency", "percentage"):
            continue
        vals = []
        for r in rows:
            raw = str(r.get(col["key"]) or "").replace(",", "").replace("$", "").replace("€", "").replace("£", "").replace("₹", "").replace("%", "").strip()
            if not raw:
                continue
            try:
                vals.append(float(raw))
            except ValueError:
                continue
        if len(vals) >= 2:
            arr = np.array(vals, dtype=np.float64)
            stats_list.append(
                {
                    "column": str(col.get("label") or col.get("key")),
                    "count": int(arr.size),
                    "mean": round(float(np.mean(arr)), 2),
                    "median": round(float(np.median(arr)), 2),
                    "min": round(float(np.min(arr)), 2),
                    "max": round(float(np.max(arr)), 2),
                    "std": round(float(np.std(arr)), 2),
                }
            )
    return stats_list[:4]


def run_nlp(dataset: dict[str, Any]) -> dict[str, Any]:
    started = time.perf_counter()
    segments, full_text = _collect_corpus(dataset)

    # 1. VADER Sentiment Analysis
    pos_score = neu_score = neg_score = compound = 0.0
    label = "Neutral"
    highlights: list[dict[str, Any]] = []
    try:
        from vaderSentiment.vaderSentiment import SentimentIntensityAnalyzer

        analyzer = SentimentIntensityAnalyzer()
        overall = analyzer.polarity_scores(full_text[:12000] or dataset.get("title") or "")
        pos_score = round(overall["pos"] * 100, 1)
        neu_score = round(overall["neu"] * 100, 1)
        neg_score = round(overall["neg"] * 100, 1)
        compound = round(overall["compound"], 3)
        if compound >= 0.05:
            label = "Positive"
        elif compound <= -0.05:
            label = "Negative"
        else:
            label = "Neutral"

        # Sample top insights / summary statements with individual scores
        for seg in segments[:5]:
            if len(seg) < 12:
                continue
            s = analyzer.polarity_scores(seg)
            highlights.append(
                {
                    "text": seg[:130] + ("…" if len(seg) > 130 else ""),
                    "compound": round(s["compound"], 3),
                    "tone": "Positive" if s["compound"] >= 0.05 else ("Negative" if s["compound"] <= -0.05 else "Neutral"),
                }
            )
    except Exception:
        neu_score = 100.0

    # 2. Keywords via scikit-learn TF-IDF
    keywords = _extract_keywords(segments, full_text)

    # 3. Entity & pattern extraction
    entities = _extract_entities(full_text, dataset)

    # 4. Text + NumPy statistical profiling
    tokens = re.findall(r"\b\w+\b", full_text.lower())
    unique_tokens = len(set(tokens))
    word_count = len(tokens)
    rows = dataset.get("rows") or []
    lexical_richness = round((unique_tokens / max(1, word_count)) * 100, 1)
    numeric_profiles = _numeric_stats(dataset)

    # 5. Synthesized NLP executive bullets
    summary_bullets: list[str] = []
    summary_bullets.append(
        f"Overall tone reads {label} (VADER compound {compound:+.2f}) across {word_count} analyzed tokens."
    )
    if keywords:
        top3 = ", ".join(k["term"] for k in keywords[:3])
        summary_bullets.append(f"Top TF-IDF concepts: {top3}.")
    if numeric_profiles:
        p0 = numeric_profiles[0]
        summary_bullets.append(
            f"{p0['column']} averages {p0['mean']} (median {p0['median']}, range {p0['min']}–{p0['max']})."
        )
    if entities["emails"]:
        summary_bullets.append(f"Detected {len(entities['emails'])} unique email address(es).")
    if entities["currencies"]:
        summary_bullets.append(f"Detected {len(entities['currencies'])} currency figure(s).")

    ms = int((time.perf_counter() - started) * 1000)
    return {
        "ok": True,
        "engine": "Python (VADER + scikit-learn TF-IDF + NumPy)",
        "processingMs": ms,
        "sentiment": {
            "label": label,
            "compound": compound,
            "positivePct": pos_score,
            "neutralPct": neu_score,
            "negativePct": neg_score,
            "highlights": highlights,
        },
        "keywords": keywords,
        "entities": entities,
        "numericStats": numeric_profiles,
        "stats": {
            "wordCount": word_count,
            "uniqueWords": unique_tokens,
            "lexicalRichnessPct": lexical_richness,
            "segmentCount": len(segments),
            "rowCount": len(rows),
        },
        "summaryBullets": summary_bullets,
    }


def _load_font(size: int, bold: bool = False):
    from PIL import ImageFont

    win_fonts = "C:/Windows/Fonts"
    candidates = (
        [
            os.path.join(win_fonts, "segoeuib.ttf"),
            os.path.join(win_fonts, "arialbd.ttf"),
            os.path.join(win_fonts, "calibrib.ttf"),
        ]
        if bold
        else [
            os.path.join(win_fonts, "segoeui.ttf"),
            os.path.join(win_fonts, "arial.ttf"),
            os.path.join(win_fonts, "calibri.ttf"),
        ]
    )
    for path in candidates:
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size=size)
            except Exception:
                pass

    # Cross-platform fallback bundled inside matplotlib
    try:
        import matplotlib

        mpl_fonts = os.path.join(os.path.dirname(matplotlib.__file__), "mpl-data", "fonts", "ttf")
        name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
        p = os.path.join(mpl_fonts, name)
        if os.path.exists(p):
            return ImageFont.truetype(p, size=size)
    except Exception:
        pass

    return ImageFont.load_default()


def _hex_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _render_aurora_bg(width: int, height: int, palette: dict[str, str]):
    from PIL import Image

    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    xn = xx / max(1, width - 1)
    yn = yy / max(1, height - 1)

    bg_a = np.array(_hex_rgb(palette["bg_a"]), dtype=np.float32)
    bg_b = np.array(_hex_rgb(palette["bg_b"]), dtype=np.float32)
    t = np.clip((xn * 0.55 + yn * 0.45), 0.0, 1.0)[..., None]
    canvas = bg_a * (1.0 - t) + bg_b * t

    orbs = [
        (0.14, 0.16, 0.42, palette["orb1"], 0.42),
        (0.86, 0.22, 0.40, palette["orb2"], 0.36),
        (0.55, 0.88, 0.48, palette["orb3"], 0.30),
    ]
    for cx, cy, radius, color_hex, strength in orbs:
        dist2 = ((xn - cx) ** 2 + ((yn - cy) * (height / width)) ** 2) / (radius ** 2)
        glow = np.exp(-dist2 * 2.2)[..., None] * strength
        col = np.array(_hex_rgb(color_hex), dtype=np.float32)
        canvas = canvas * (1.0 - glow) + col * glow

    # Subtle micro-grain to eliminate gradient banding
    rng = np.random.default_rng(42)
    noise = rng.normal(0.0, 1.4, size=(height, width, 1)).astype(np.float32)
    canvas = np.clip(canvas + noise, 0, 255).astype(np.uint8)
    alpha = np.full((height, width, 1), 255, dtype=np.uint8)
    return Image.fromarray(np.concatenate([canvas, alpha], axis=2), mode="RGBA")


def _make_bar_chart_rgba(
    labels: list[str],
    values: list[float],
    title: str,
    width: int,
    height: int,
    bar_colors: list[str],
    text_color: str,
    muted_color: str,
):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from PIL import Image

    dpi = 150
    fig, ax = plt.subplots(figsize=(width / dpi, height / dpi), dpi=dpi)
    fig.patch.set_alpha(0.0)
    ax.set_facecolor((0, 0, 0, 0))

    y_pos = np.arange(len(labels))
    colors = [bar_colors[i % len(bar_colors)] for i in range(len(labels))]
    bars = ax.barh(y_pos, values, height=0.58, color=colors, edgecolor="#ffffff", linewidth=0.35, alpha=0.92)
    ax.set_yticks(y_pos)
    ax.set_yticklabels([lbl[:18] + ("…" if len(lbl) > 18 else "") for lbl in labels], color=muted_color, fontsize=8.5, fontweight="medium")
    ax.invert_yaxis()
    ax.set_title(title, loc="left", color=text_color, fontsize=10.5, fontweight="bold", pad=12)

    vmax = max(values) if values else 1.0
    ax.set_xlim(0, vmax * 1.24)
    for bar, val in zip(bars, values):
        label_txt = f"{val:,.0f}" if abs(val - round(val)) < 0.05 else f"{val:,.1f}"
        ax.text(
            bar.get_width() + vmax * 0.025,
            bar.get_y() + bar.get_height() / 2,
            label_txt,
            va="center",
            ha="left",
            color=text_color,
            fontsize=8,
            fontweight="bold",
        )

    for spine in ("top", "right", "bottom"):
        ax.spines[spine].set_visible(False)
    ax.spines["left"].set_color((1, 1, 1, 0.22))
    ax.tick_params(axis="x", colors=(1, 1, 1, 0.0), length=0)
    ax.tick_params(axis="y", length=0, pad=6)
    ax.grid(axis="x", color=(1, 1, 1, 0.08), linestyle="--", linewidth=0.6)
    ax.set_axisbelow(True)

    plt.tight_layout(pad=1.0)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", transparent=True, dpi=dpi)
    plt.close(fig)
    buf.seek(0)
    return Image.open(buf).convert("RGBA")


def _make_donut_rgba(
    pos_pct: float,
    neu_pct: float,
    neg_pct: float,
    label_text: str,
    compound: float,
    width: int,
    height: int,
    text_color: str,
    muted_color: str,
):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from PIL import Image

    sizes = [max(0.1, pos_pct), max(0.1, neu_pct), max(0.1, neg_pct)]
    colors = ["#34D399", "#818CF8", "#FB7185"]

    dpi = 150
    fig, ax = plt.subplots(figsize=(width / dpi, height / dpi), dpi=dpi)
    fig.patch.set_alpha(0.0)
    ax.set_facecolor((0, 0, 0, 0))

    wedges, _ = ax.pie(
        sizes,
        colors=colors,
        startangle=90,
        radius=0.86,
        center=(0, 0.14),
        wedgeprops={"width": 0.30, "edgecolor": (1, 1, 1, 0.18), "linewidth": 1.2},
    )
    ax.text(0, 0.20, label_text, ha="center", va="center", color=text_color, fontsize=10, fontweight="bold")
    ax.text(0, -0.02, f"{compound:+.2f}", ha="center", va="center", color=muted_color, fontsize=8.5)
    ax.legend(
        wedges,
        [f"Positive {pos_pct:.0f}%", f"Neutral {neu_pct:.0f}%", f"Negative {neg_pct:.0f}%"],
        loc="lower center",
        bbox_to_anchor=(0.5, -0.24),
        ncol=1,
        frameon=False,
        labelcolor=muted_color,
        fontsize=7.8,
        handlelength=1.4,
        labelspacing=0.45,
    )
    ax.set_ylim(-1.18, 1.08)
    plt.subplots_adjust(left=0.06, right=0.94, top=0.98, bottom=0.22)
    buf = io.BytesIO()
    fig.savefig(buf, format="png", transparent=True, dpi=dpi)
    plt.close(fig)
    buf.seek(0)
    return Image.open(buf).convert("RGBA")


def _truncate(s: str, n: int) -> str:
    clean = re.sub(r"\s+", " ", str(s or "")).strip()
    return clean if len(clean) <= n else clean[: max(1, n - 1)] + "…"


def generate_image(dataset: dict[str, Any], theme: str = "midnight") -> dict[str, Any]:
    from PIL import Image, ImageDraw

    started = time.perf_counter()
    nlp = run_nlp(dataset)

    palettes = {
        "midnight": {
            "bg_a": "#06091A", "bg_b": "#12183B",
            "orb1": "#4F46E5", "orb2": "#22D3EE", "orb3": "#D946EF",
            "accent": "#67E8F9", "accent2": "#A78BFA",
            "card": (255, 255, 255, 24), "stroke": (255, 255, 255, 58),
            "text": "#F8FAFC", "muted": "#CBD5E1",
            "bars": ["#818CF8", "#22D3EE", "#A78BFA", "#34D399", "#F472B6", "#FBBF24"],
        },
        "cobalt": {
            "bg_a": "#071024", "bg_b": "#102247",
            "orb1": "#2563EB", "orb2": "#38BDF8", "orb3": "#818CF8",
            "accent": "#7DD3FC", "accent2": "#93C5FD",
            "card": (255, 255, 255, 25), "stroke": (186, 230, 253, 62),
            "text": "#F0F9FF", "muted": "#BAE6FD",
            "bars": ["#38BDF8", "#60A5FA", "#818CF8", "#2DD4BF", "#A5B4FC", "#34D399"],
        },
        "emerald": {
            "bg_a": "#041C16", "bg_b": "#0A3327",
            "orb1": "#059669", "orb2": "#14B8A6", "orb3": "#84CC16",
            "accent": "#6EE7B7", "accent2": "#5EEAD4",
            "card": (236, 253, 245, 24), "stroke": (167, 243, 208, 62),
            "text": "#ECFDF5", "muted": "#A7F3D0",
            "bars": ["#34D399", "#2DD4BF", "#A3E635", "#38BDF8", "#10B981", "#FBBF24"],
        },
        "sunset": {
            "bg_a": "#1C0F14", "bg_b": "#2F1921",
            "orb1": "#F97316", "orb2": "#EC4899", "orb3": "#A855F7",
            "accent": "#FDBA74", "accent2": "#F9A8D4",
            "card": (255, 247, 237, 24), "stroke": (254, 215, 170, 62),
            "text": "#FFFBEB", "muted": "#FED7AA",
            "bars": ["#FB923C", "#F472B6", "#C084FC", "#FBBF24", "#FB7185", "#34D399"],
        },
    }
    p = palettes.get(theme, palettes["midnight"])

    W, H = 1600, 1000
    base = _render_aurora_bg(W, H, p)
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)

    f_eyebrow = _load_font(14, bold=True)
    f_title = _load_font(44, bold=True)
    f_sub = _load_font(18, bold=False)
    f_kpi_lbl = _load_font(13, bold=True)
    f_kpi_val = _load_font(34, bold=True)
    f_card_h = _load_font(18, bold=True)
    f_body = _load_font(15, bold=False)
    f_chip = _load_font(13, bold=True)
    f_footer = _load_font(13, bold=False)

    pad = 64
    content_w = W - pad * 2

    # --- Header Prism Emblem (procedural Pillow vector mark) ---
    logo_x, logo_y = pad, 46
    draw.rounded_rectangle([logo_x, logo_y, logo_x + 58, logo_y + 58], radius=16, fill=(255, 255, 255, 28), outline=p["stroke"], width=1)
    # 3 stacked diamonds
    draw.polygon([(logo_x + 29, logo_y + 28), (logo_x + 45, logo_y + 36), (logo_x + 29, logo_y + 44), (logo_x + 13, logo_y + 36)], fill=(79, 70, 229, 235))
    draw.polygon([(logo_x + 29, logo_y + 22), (logo_x + 45, logo_y + 30), (logo_x + 29, logo_y + 38), (logo_x + 13, logo_y + 30)], fill=(139, 92, 246, 230))
    draw.polygon([(logo_x + 29, logo_y + 16), (logo_x + 45, logo_y + 24), (logo_x + 29, logo_y + 32), (logo_x + 13, logo_y + 24)], fill=(34, 211, 238, 225))
    # Tiny top spark
    sx, sy = logo_x + 29, logo_y + 12
    draw.polygon([(sx, sy - 6), (sx + 2, sy - 2), (sx + 6, sy), (sx + 2, sy + 2), (sx, sy + 6), (sx - 2, sy + 2), (sx - 6, sy), (sx - 2, sy - 2)], fill=(255, 255, 255, 255))

    # Category pill
    cat_label = _truncate(str(dataset.get("domainCategory") or "AI DATASET").upper(), 26)
    pill_w = max(170, int(draw.textlength(cat_label, font=f_eyebrow)) + 42)
    draw.rounded_rectangle([logo_x + 76, logo_y + 14, logo_x + 76 + pill_w, logo_y + 44], radius=15, fill=(255, 255, 255, 24), outline=p["stroke"], width=1)
    draw.ellipse([logo_x + 92, logo_y + 25, logo_x + 100, logo_y + 33], fill=p["accent"])
    draw.text((logo_x + 109, logo_y + 20), cat_label, font=f_eyebrow, fill=p["text"])

    # Right stats pill
    rows = dataset.get("rows") or []
    cols = dataset.get("columns") or []
    right_txt = f"{len(rows)} ROWS  ·  {len(cols)} COLS  ·  {dataset.get('confidence', 92)}% CONF"
    rw = int(draw.textlength(right_txt, font=f_eyebrow)) + 36
    draw.rounded_rectangle([W - pad - rw, logo_y + 14, W - pad, logo_y + 44], radius=15, fill=(255, 255, 255, 22), outline=p["stroke"], width=1)
    draw.text((W - pad - rw + 18, logo_y + 20), right_txt, font=f_eyebrow, fill=p["accent"])

    # Title & Subtitle
    title_str = _truncate(str(dataset.get("title") or "Pixie AI Visual Report"), 46)
    sub_str = _truncate(str(dataset.get("subtitle") or dataset.get("summary") or ""), 98)
    draw.text((pad, 126), title_str, font=f_title, fill=p["text"])
    draw.text((pad, 184), sub_str, font=f_sub, fill=p["muted"])

    # --- KPI Bento Row (4 cards) ---
    bp = dataset.get("blueprint") or {}
    kpis = list(bp.get("kpis") or [])[:4]
    if len(kpis) < 4:
        fallback_kpis = [
            {"label": "Records", "value": str(len(rows))},
            {"label": "Analyzed Words", "value": str(nlp["stats"]["wordCount"])},
            {"label": "Sentiment", "value": nlp["sentiment"]["label"]},
            {"label": "Lexical Variety", "value": f"{nlp['stats']['lexicalRichnessPct']}%"},
        ]
        kpis = (kpis + fallback_kpis)[:4]

    kpi_y, kpi_h, kpi_gap = 236, 120, 22
    kpi_w = (content_w - kpi_gap * 3) // 4
    accent_cycle = p["bars"]
    for i, kpi in enumerate(kpis):
        x0 = pad + i * (kpi_w + kpi_gap)
        x1 = x0 + kpi_w
        draw.rounded_rectangle([x0, kpi_y, x1, kpi_y + kpi_h], radius=20, fill=p["card"], outline=p["stroke"], width=1)
        draw.rounded_rectangle([x0 + 24, kpi_y, x0 + 96, kpi_y + 4], radius=2, fill=accent_cycle[i % len(accent_cycle)])
        draw.text((x0 + 24, kpi_y + 24), _truncate(str(kpi.get("label", "")).upper(), 22), font=f_kpi_lbl, fill=p["muted"])
        draw.text((x0 + 24, kpi_y + 56), _truncate(str(kpi.get("value", "")), 14), font=f_kpi_val, fill=p["text"])

    # --- Middle Visualization Row (Matplotlib Bar Chart + VADER Donut Chart) ---
    mid_y, mid_h = 384, 344
    left_w = int(content_w * 0.62)
    right_x = pad + left_w + 22
    right_w = content_w - left_w - 22

    draw.rounded_rectangle([pad, mid_y, pad + left_w, mid_y + mid_h], radius=22, fill=p["card"], outline=p["stroke"], width=1)
    draw.rounded_rectangle([right_x, mid_y, right_x + right_w, mid_y + mid_h], radius=22, fill=p["card"], outline=p["stroke"], width=1)

    # Bar chart data: prefer breakdown groups, fallback to TF-IDF keywords
    breakdown = (bp.get("breakdown") or {})
    groups = list(breakdown.get("groups") or [])[:7]
    if groups:
        b_labels = [str(g.get("name") or "Group") for g in groups]
        b_vals = [float(g.get("avg") if g.get("avg") is not None else (g.get("sum") if g.get("sum") is not None else g.get("count", 0))) for g in groups]
        b_title = _truncate(str(bp.get("chartTitle") or f"Breakdown by {breakdown.get('groupColumnLabel') or 'Category'}"), 44)
    else:
        kws = nlp["keywords"][:7]
        b_labels = [k["term"].title() for k in kws] or ["Data"]
        b_vals = [round(k["score"] * 100, 1) for k in kws] or [100.0]
        b_title = "Top TF-IDF NLP Keyphrases (Python scikit-learn)"

    bar_img = _make_bar_chart_rgba(b_labels, b_vals, b_title, left_w - 28, mid_h - 24, p["bars"], p["text"], p["muted"])
    overlay.alpha_composite(bar_img, dest=(pad + 14, mid_y + 12))

    # Donut chart: VADER Sentiment Breakdown
    draw.text((right_x + 26, mid_y + 20), "NLP Sentiment (VADER)", font=f_card_h, fill=p["text"])
    donut_img = _make_donut_rgba(
        nlp["sentiment"]["positivePct"],
        nlp["sentiment"]["neutralPct"],
        nlp["sentiment"]["negativePct"],
        nlp["sentiment"]["label"],
        nlp["sentiment"]["compound"],
        right_w - 40,
        mid_h - 68,
        p["text"],
        p["muted"],
    )
    overlay.alpha_composite(donut_img, dest=(right_x + 20, mid_y + 52))

    # --- Bottom Row: NLP Keywords + Executive Bullets ---
    bot_y, bot_h = 754, 168
    draw.rounded_rectangle([pad, bot_y, pad + content_w, bot_y + bot_h], radius=22, fill=p["card"], outline=p["stroke"], width=1)
    draw.text((pad + 26, bot_y + 20), "Python NLP Synthesis & Top Keyphrases", font=f_card_h, fill=p["text"])

    # Keyword chips across top-right of bottom card
    cx = pad + 26
    cy = bot_y + 56
    for kw in nlp["keywords"][:8]:
        label_kw = kw["term"].upper()
        cw = int(draw.textlength(label_kw, font=f_chip)) + 26
        if cx + cw > W - pad - 24:
            break
        draw.rounded_rectangle([cx, cy, cx + cw, cy + 28], radius=14, fill=(255, 255, 255, 26), outline=p["stroke"], width=1)
        draw.text((cx + 13, cy + 6), label_kw, font=f_chip, fill=p["accent"])
        cx += cw + 10

    # 2 concise summary bullets
    by = bot_y + 98
    for bullet in nlp["summaryBullets"][:2]:
        draw.ellipse([pad + 28, by + 6, pad + 35, by + 13], fill=p["accent2"])
        draw.text((pad + 46, by), _truncate(bullet, 128), font=f_body, fill=p["muted"])
        by += 28

    # Footer
    draw.text(
        (pad, 944),
        "Generated by Pixie AI Python Studio  •  Pillow + Matplotlib + NumPy + scikit-learn + VADER Sentiment  •  Team Pixel Forge",
        font=f_footer,
        fill=p["muted"],
    )

    final = Image.alpha_composite(base, overlay).convert("RGB")
    buf = io.BytesIO()
    final.save(buf, format="PNG", optimize=True)
    raw = buf.getvalue()

    slug = re.sub(r"[^a-zA-Z0-9_-]+", "_", str(dataset.get("title") or "pixie_report")).strip("_")[:48] or "pixie_report"
    ms = int((time.perf_counter() - started) * 1000)
    return {
        "ok": True,
        "filename": f"{slug}_python_poster.png",
        "mimeType": "image/png",
        "width": W,
        "height": H,
        "byteSize": len(raw),
        "dataBase64": base64.b64encode(raw).decode("ascii"),
        "engine": "Python (Pillow + Matplotlib + NumPy + scikit-learn + VADER)",
        "processingMs": ms,
        "nlp": nlp,
    }


def main() -> int:
    action = sys.argv[1] if len(sys.argv) > 1 else "status"
    if action == "status":
        print(json.dumps(get_status()))
        return 0

    raw_in = sys.stdin.read()
    payload = json.loads(raw_in) if raw_in.strip() else {}
    dataset = payload.get("dataset") or payload
    theme = str(payload.get("theme") or "midnight")

    if action == "nlp":
        print(json.dumps(run_nlp(dataset)))
        return 0
    if action == "generate-image":
        print(json.dumps(generate_image(dataset, theme=theme)))
        return 0

    print(json.dumps({"ok": False, "error": f"Unknown action: {action}"}))
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
