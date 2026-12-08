"""Fix collapsed Japanese yoon small-kana timings (YOON_COLLAPSE), stray '^pause^' ruby parts,
and leftover ASCII alphanumeric temporary rubies in a karaoke-studio *_timed.sug project.

Why YOON_COLLAPSE happens:
    StrangeUtaGame's romanize_ruby_parts(..., for_alignment=True) folds digraph morae such as
    ['じ', 'ゃ', 'な'] -> ['ja', '', 'na']. Because the small kana receives an empty token '',
    the aligner assigns it the next character's start_ms (0ms duration), making both characters
    start sweeping simultaneously. Splitting the combined mora [t_prev, t_next] at 55% / 45%
    restores smooth constant-speed wipe across both characters.

Usage:
    & "<STUDIO_ROOT>\\repo\\.venv\\Scripts\\python.exe" fix_yoon_collapse.py "<STUDIO_ROOT>\\songs\\<slug>"
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

YOON_KANA = set("ゃゅょぁぃぅぇぉャュョァィゥェォ")


def find_timed_sug(pdir: Path) -> Path | None:
    for pat in ("*_timed.sug", "*.sug"):
        matches = sorted(pdir.glob(pat))
        if matches:
            return matches[0]
    return None


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: fix_yoon_collapse.py <song_project_dir>")
        return 2

    pdir = Path(sys.argv[1])
    sug_path = find_timed_sug(pdir) if pdir.is_dir() else pdir
    if not sug_path or not sug_path.is_file():
        print(f"Error: .sug file not found for {pdir}")
        return 1

    bak_path = sug_path.with_suffix(sug_path.suffix + ".before_yoon.bak")
    if not bak_path.exists():
        bak_path.write_bytes(sug_path.read_bytes())

    sug = json.loads(sug_path.read_text(encoding="utf-8"))
    yoon_fixed = 0
    pause_cleaned = 0
    ascii_cleaned = 0

    for li, sent in enumerate(sug.get("sentences") or [], 1):
        chars = sent.get("characters") or []
        for ch in chars:
            c_txt = ch.get("char") or ""
            if c_txt and c_txt.isascii() and c_txt.isalnum() and ch.get("ruby") is not None:
                ch["ruby"] = None
                ascii_cleaned += 1
            rb = ch.get("ruby")
            if rb and rb.get("parts"):
                clean_parts = [
                    p for p in rb["parts"]
                    if "^" not in str(p.get("text", "")) and "pause" not in str(p.get("text", ""))
                ]
                if len(clean_parts) != len(rb["parts"]):
                    rb["parts"] = clean_parts
                    if ch.get("timestamps"):
                        ch["timestamps"] = ch["timestamps"][: len(clean_parts)]
                    if rb.get("timestamps"):
                        rb["timestamps"] = rb["timestamps"][: len(clean_parts)]
                    pause_cleaned += 1

        for ci, ch in enumerate(chars):
            if ci == 0 or ch.get("char") not in YOON_KANA:
                continue
            p_ts = [t for t in (chars[ci - 1].get("timestamps") or []) if t is not None]
            c_ts = [t for t in (ch.get("timestamps") or []) if t is not None]
            if not p_ts or not c_ts:
                continue
            next_t = None
            for cj in range(ci + 1, len(chars)):
                nts = [t for t in (chars[cj].get("timestamps") or []) if t is not None]
                if nts:
                    next_t = nts[0]
                    break
            if next_t is None:
                se_vals = [x["sentence_end_ts"] for x in chars[ci:] if x.get("sentence_end_ts") is not None]
                next_t = max(se_vals) if se_vals else None
            if next_t is None:
                continue

            t_p, t_c = p_ts[-1], c_ts[0]
            total_dur = next_t - t_p
            if (next_t - t_c) <= 30 and total_dur >= 40:
                new_tc = max(t_p + 1, min(next_t - 1, t_p + int(round(total_dur * 0.55))))
                ch["timestamps"] = [new_tc]
                if ch.get("ruby") and ch["ruby"].get("timestamps"):
                    ch["ruby"]["timestamps"] = [new_tc]
                yoon_fixed += 1
                print(
                    f"  L{li:03d}[{ci:2d}] {chars[ci-1]['char']}{ch['char']} "
                    f"{t_p}->{t_c}..{next_t}  ==>  {t_p}->{new_tc}->{next_t}"
                )

    sug_path.write_text(json.dumps(sug, ensure_ascii=False, indent=2), encoding="utf-8")
    print(
        f"Done ({sug_path.name}): yoon_fixed={yoon_fixed}, "
        f"pause_ruby_cleaned={pause_cleaned}, ascii_ruby_cleaned={ascii_cleaned}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
