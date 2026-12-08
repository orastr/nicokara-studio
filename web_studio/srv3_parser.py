"""Parse official YouTube `ja` srv3 colored/ruby karaoke subtitles for NicoKara Studio.

Extracts:
- Clean 0ms-offset line LRC matching the official MV video timeline
- Authoritative official kanji furigana rubies (to override WinRT misreadings)
- Automatic per-character singer color clustering (solo colors + gradient 'all' duet + intra-line splits)

Can be used both as a library from `server.py` / `engine_bridge.py` and standalone CLI:
    python srv3_parser.py <srv3_path> [--out-dir <song_dir>]
"""

from __future__ import annotations

import json
import re
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path
from typing import Any

_NEUTRAL_COLORS = {"", "#FEFEFE", "#FFFFFF", "#A0AAB4", "#000000", "#080808"}
_CREDIT_PREFIXES = ("作詞", "作曲", "編曲", "作編曲", "歌唱", "Vocal", "Music", "Lyric", "Illust", "Movie")


def _hex_to_rgb(h: str) -> tuple[int, int, int]:
    h = h.lstrip("#")
    if len(h) != 6:
        return (255, 255, 255)
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _color_dist(a: str, b: str) -> float:
    r1, g1, b1 = _hex_to_rgb(a)
    r2, g2, b2 = _hex_to_rgb(b)
    return ((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2) ** 0.5


def _fmt_lrc_ts(ms: int) -> str:
    ms = max(0, int(ms))
    return f"[{ms // 60000:02d}:{(ms % 60000) / 1000.0:05.2f}]"


def parse_youtube_srv3(srv3_path: Path) -> dict[str, Any]:
    """Parse a YouTube `srv3` XML subtitle into LRC text, official rubies, and color-based singer roles."""
    root = ET.fromstring(srv3_path.read_text(encoding="utf-8", errors="replace"))
    pens = {pen.attrib.get("id", ""): pen.attrib for pen in root.iter("pen")}

    events: list[tuple[int, int, str, str, list[tuple[str, str]], int, list[tuple[str, str]]]] = []
    for elem in root.iter("p"):
        t = int(elem.attrib.get("t", 0))
        d = int(elem.attrib.get("d", 0))
        pid = elem.attrib.get("p", "")
        segs = [(s.attrib.get("p", pid), "".join(s.itertext())) for s in elem.findall("s")]
        if not segs:
            txt = "".join(elem.itertext())
            if txt.strip():
                segs = [(pid, txt)]

        base_chars: list[tuple[str, str]] = []
        ruby_map: list[tuple[str, str]] = []
        cur_base: list[str] = []
        cur_ruby: list[str] = []
        for sp, stxt in segs:
            pen = pens.get(sp, {})
            rb = pen.get("rb", "")
            fc = (pen.get("fc", "") or "").upper()
            fo = pen.get("fo", "254")
            clean = stxt.replace("\u200b", "").replace("\n", " ")
            c = fc if (fo != "0" and fc not in _NEUTRAL_COLORS) else ""
            if rb in ("2", "3"):
                continue
            elif rb == "4":
                cur_ruby.append(clean.strip())
            else:
                if cur_ruby and cur_base:
                    ruby_map.append(("".join(cur_base), "".join(cur_ruby)))
                    cur_base, cur_ruby = [], []
                if rb == "1":
                    cur_base.append(clean.strip())
                for ch in clean:
                    base_chars.append((ch, c))
        if cur_ruby and cur_base:
            ruby_map.append(("".join(cur_base), "".join(cur_ruby)))

        norm_chars: list[tuple[str, str]] = []
        for ch, c in base_chars:
            if ch.isspace():
                if norm_chars and norm_chars[-1][0] != " ":
                    norm_chars.append((" ", ""))
            else:
                norm_chars.append((ch, c))
        while norm_chars and norm_chars[0][0] == " ":
            norm_chars.pop(0)
        while norm_chars and norm_chars[-1][0] == " ":
            norm_chars.pop()
        if not norm_chars:
            continue

        text = "".join(ch for ch, _ in norm_chars)
        key = text.replace(" ", "")
        colored_cnt = sum(1 for ch, c in norm_chars if ch != " " and c)
        events.append((t, t + d, text, key, norm_chars, colored_cnt, ruby_map))

    # Merge sweep animation frames of the same line, while preserving repeated short phrases
    lines: list[dict[str, Any]] = []
    for t0, t1, text, key, nchars, ccnt, rmap in events:
        # Filter out intro credit cards (e.g. 作詞：..., 作曲：..., 編曲：..., 歌唱：...)
        if any(text.startswith(pfx) for pfx in _CREDIT_PREFIXES):
            continue
        if lines and lines[-1]["key"] == key and (t0 - lines[-1]["t1"]) < 3500:
            # Restart of an identical short repeated chant (e.g. スキデカ x5)
            if len(key) <= 6 and ccnt <= 2 and lines[-1]["max_colored"] >= len(key) and (t0 - lines[-1]["t0"]) >= 450:
                lines.append({
                    "t0": t0, "t1": t1, "text": text, "key": key,
                    "char_colors": [set() for _ in text],
                    "max_colored": ccnt, "rubies": rmap,
                })
            else:
                lines[-1]["t0"] = min(lines[-1]["t0"], t0)
                lines[-1]["t1"] = max(lines[-1]["t1"], t1)
                lines[-1]["max_colored"] = max(lines[-1]["max_colored"], ccnt)
                if len(rmap) > len(lines[-1]["rubies"]):
                    lines[-1]["rubies"] = rmap
        else:
            # Skip duplicate overlap frames that re-display the same text within 1.2s of an earlier line
            if any(ln["key"] == key and abs(t0 - ln["t0"]) < 1200 for ln in lines[-4:]):
                continue
            lines.append({
                "t0": t0, "t1": t1, "text": text, "key": key,
                "char_colors": [set() for _ in text],
                "max_colored": ccnt, "rubies": rmap,
            })

        cur = lines[-1]
        non_sp_src = [(ch, c) for ch, c in nchars if ch != " "]
        non_sp_dst = [i for i, ch in enumerate(cur["text"]) if ch != " "]
        if len(non_sp_src) == len(non_sp_dst):
            for dst_i, (_, c) in zip(non_sp_dst, non_sp_src):
                if c:
                    cur["char_colors"][dst_i].add(c)

    # Identify dominant solo member colors (colors that appear as the SOLE color of whole lines)
    solo_color_counts: Counter[str] = Counter()
    for ln in lines:
        uniq = set().union(*ln["char_colors"]) if ln["char_colors"] else set()
        if len(uniq) == 1:
            solo_color_counts[next(iter(uniq))] += 1

    # Keep colors that own >= 2 solo lines and are perceptually distinct (distance >= 35)
    primary_colors: list[str] = []
    for col, cnt in solo_color_counts.most_common():
        if cnt < 2:
            continue
        if all(_color_dist(col, pc) >= 35.0 for pc in primary_colors):
            primary_colors.append(col)
    primary_set = set(primary_colors)

    def match_primary(c: str) -> str | None:
        if c in primary_set:
            return c
        for pc in primary_colors:
            if _color_dist(c, pc) < 20.0:
                return pc
        return None

    color_to_id = {col: f"singer_{idx + 1}" for idx, col in enumerate(primary_colors)}

    parsed_lines: list[dict[str, Any]] = []
    lrc_rows: list[str] = []
    for ln in lines:
        all_cols = set().union(*ln["char_colors"]) if ln["char_colors"] else set()
        # Any intermediate gradient color (not close to a primary solo color) means chorus/duet ('all')
        has_grad = any(match_primary(c) is None for c in all_cols)
        if not primary_colors or has_grad or (len(ln["key"]) <= 2 and len(all_cols) >= 2):
            roles = ["all"] * len(ln["text"])
        else:
            roles_opt: list[str | None] = []
            for cs in ln["char_colors"]:
                matched = {match_primary(c) for c in cs if match_primary(c) is not None}
                if len(matched) == 1:
                    roles_opt.append(color_to_id[next(iter(matched))])
                elif len(matched) > 1:
                    roles_opt.append("all")
                else:
                    roles_opt.append(None)
            roles = []
            for i, r in enumerate(roles_opt):
                if r is not None:
                    roles.append(r)
                else:
                    left = next((roles_opt[j] for j in range(i - 1, -1, -1) if roles_opt[j] is not None), None)
                    right = next((roles_opt[j] for j in range(i + 1, len(roles_opt)) if roles_opt[j] is not None), None)
                    roles.append(left or right or "all")

        lrc_rows.append(f"{_fmt_lrc_ts(ln['t0'])}{ln['text']}")
        parsed_lines.append({
            "t0": ln["t0"],
            "t1": ln["t1"],
            "text": ln["text"],
            "rubies": ln["rubies"],
            "roles": roles,
        })

    return {
        "line_count": len(parsed_lines),
        "primary_colors": primary_colors,
        "color_to_id": color_to_id,
        "lrc_text": "\n".join(lrc_rows) + ("\n" if lrc_rows else ""),
        "lines": parsed_lines,
    }


def apply_official_rubies_to_sug(sug_path: Path, parsed_lines: list[dict[str, Any]]) -> int:
    """Override WinRT kanji furigana in a .sug file whenever official srv3 rubies differ."""
    from strange_uta_game.backend.domain.models import Ruby, RubyPart
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    proj = SugProjectParser.load(str(sug_path))
    fixed = 0
    for sent, pl in zip(proj.sentences, parsed_lines):
        off_rubies: list[tuple[str, str]] = [tuple(x) for x in (pl.get("rubies") or [])]
        if not off_rubies:
            continue
        cursor = 0
        for base, reading in off_rubies:
            if not base or not reading or len(base) != 1:
                continue
            for ci in range(cursor, len(sent.characters)):
                ch = sent.characters[ci]
                if ch.char == base:
                    cursor = ci + 1
                    cur_r = "".join(p.text for p in ch.ruby.parts) if ch.ruby else ""
                    if cur_r != reading:
                        sid = ch.ruby.singer_id if ch.ruby else ch.singer_id
                        ts = list(ch.ruby.timestamps) if (ch.ruby and ch.ruby.timestamps) else []
                        # Split reading into individual kana morae (keeping small kana attached)
                        parts: list[str] = []
                        for kc in reading:
                            if parts and kc in "ゃゅょぁぃぅぇぉャュョァィゥェォっッ":
                                parts[-1] += kc
                            else:
                                parts.append(kc)
                        ch.ruby = Ruby(
                            parts=[RubyPart(text=t, offset_ms=0) for t in parts],
                            timestamps=ts[: len(parts)],
                            singer_id=sid,
                        )
                        fixed += 1
                    break
    if fixed:
        SugProjectParser.save(proj, str(sug_path))
    return fixed


if __name__ == "__main__":
    import sys

    if len(sys.argv) < 2:
        print("Usage: python srv3_parser.py <file.ja.srv3>")
        raise SystemExit(2)
    res = parse_youtube_srv3(Path(sys.argv[1]))
    print(f"Parsed {res['line_count']} lines, primary colors: {res['primary_colors']}")
    print(res["lrc_text"][:1000])
