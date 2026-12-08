"""Audit any karaoke-studio song project's *_timed.sug against stems/*_vocals.flac and *_line.lrc.

Usage:
    & "<STUDIO_ROOT>\\ai_venv\\Scripts\\python.exe" audit_sug_timing.py "<STUDIO_ROOT>\\songs\\<slug>"
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SMALL_KANA = set("ゃゅょぁぃぅぇぉャュョァィゥェォっッー〜～")
YOON_KANA = set("ゃゅょぁぃぅぇぉャュョァィゥェォ")


def find_file(pdir: Path, patterns: list[str]) -> Path | None:
    for pat in patterns:
        matches = sorted(pdir.glob(pat))
        if matches:
            return matches[0]
    return None


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: audit_sug_timing.py <song_project_dir>")
        return 2

    pdir = Path(sys.argv[1])
    if not pdir.is_dir():
        print(f"Error: directory not found: {pdir}")
        return 1

    sug_path = find_file(pdir, ["*_timed.sug", "*.sug"])
    voc_path = find_file(pdir, ["stems/*_vocals.flac", "stems/*vocals*.flac", "*_on_vocal.flac"])
    lrc_path = find_file(pdir, ["*_line.lrc", "*.lrc"])

    if not sug_path:
        print(f"Error: no .sug file found in {pdir}")
        return 1
    if not voc_path:
        print(f"Error: no vocals/audio FLAC found in {pdir}")
        return 1

    sug = json.loads(sug_path.read_text(encoding="utf-8"))
    wav, sr = sf.read(str(voc_path), dtype="float32")
    if wav.ndim > 1:
        wav = wav.mean(axis=1)

    hop = int(sr * 0.02)  # 20ms frames
    n_frames = len(wav) // hop
    rms = np.sqrt(np.mean(wav[: n_frames * hop].reshape(n_frames, hop) ** 2, axis=1) + 1e-12)
    db = 20.0 * np.log10(rms + 1e-12)
    p80 = float(np.percentile(db, 80))
    voice_thresh = p80 - 8.5  # real singing voice (ignores room reverb tail)

    lrc: list[tuple[int, str]] = []
    if lrc_path:
        for raw in lrc_path.read_text(encoding="utf-8", errors="replace").splitlines():
            m = re.match(r"^\[(\d+):(\d+(?:\.\d+)?)\](.*)$", raw.strip())
            if m:
                ms = int(int(m.group(1)) * 60000 + float(m.group(2)) * 1000)
                lrc.append((ms, m.group(3).strip()))

    sents = sug.get("sentences") or []
    shifts: list[int] = []
    for i, s in enumerate(sents):
        ts = [t for c in s["characters"] for t in (c.get("timestamps") or []) if t is not None]
        if ts and i < len(lrc):
            shifts.append(ts[0] - lrc[i][0])
    med_shift = int(np.median(shifts)) if shifts else 0

    print(f"Project : {pdir.name}")
    print(f"SUG     : {sug_path.name} ({len(sents)} lines)")
    print(f"Audio   : {voc_path.name} ({len(wav) / sr:.2f}s, p80={p80:.1f}dB, voice_thresh={voice_thresh:.1f}dB)")
    if lrc:
        print(f"LRC     : {lrc_path.name} ({len(lrc)} lines, median LRC->Audio shift={med_shift:+d}ms)")

    strict_issues = 0
    structural_issues = 0

    print("\n=== Strict Timing & Tail Silence Audit ===")
    for i, s in enumerate(sents):
        chars = s["characters"]
        text = "".join(c["char"] for c in chars)
        timed = []
        for ci, c in enumerate(chars):
            ts = [t for t in (c.get("timestamps") or []) if t is not None]
            if ts:
                timed.append((ci, c["char"], ts[0], ts[-1]))
        if not timed:
            print(f"  L{i+1:02d} UNTIMED | {text}")
            strict_issues += 1
            continue

        t0 = timed[0][2]
        t_last = timed[-1][3]
        se_vals = [c["sentence_end_ts"] for c in chars if c.get("sentence_end_ts") is not None]
        t_end = max(se_vals) if se_vals else t_last + 200
        exp_t0 = (lrc[i][0] + med_shift) if i < len(lrc) else t0

        f0 = max(0, int(t0 / 20))
        f1 = min(len(db) - 1, int((t_end - 80) / 20))
        last_voice = t0
        for f in range(f1, f0 - 1, -1):
            if db[f] > voice_thresh:
                last_voice = f * 20
                break
        tail_sil = t_end - last_voice
        shift_err = t0 - exp_t0

        row_flags: list[str] = []
        if lrc and len(lrc) == len(sents) and abs(shift_err) > 260:
            row_flags.append(f"SHIFT_ERR({shift_err:+d}ms)")
        if tail_sil > 260:
            row_flags.append(f"TAIL_SILENCE({tail_sil}ms, lastVoice={last_voice})")

        # Invalid mid-line sentence_end_ts (> subsequent char timestamp)
        for ci, c in enumerate(chars):
            se = c.get("sentence_end_ts")
            if se is None or ci == len(chars) - 1:
                continue
            later_ts = [
                t
                for cj in range(ci + 1, len(chars))
                for t in (chars[cj].get("timestamps") or [])
                if t is not None
            ]
            if later_ts and se > min(later_ts):
                row_flags.append(f"BAD_MID_END([{ci}]{c['char']}={se}>{min(later_ts)})")
                structural_issues += 1

        # Stretched small kana / sokuon (> 450ms jump), collapsed yoon (<= 30ms), or backward ts
        for k in range(1, len(timed)):
            ci, ch, ts_s, ts_e = timed[k]
            _, pch, _, pt_e = timed[k - 1]
            if ch in SMALL_KANA and (ts_s - pt_e) > 450:
                row_flags.append(f"SMALL_KANA_STRETCH({pch}@{pt_e}->{ch}@{ts_s}, +{ts_s - pt_e}ms)")
                structural_issues += 1
            elif ts_s < pt_e:
                row_flags.append(f"BACKWARD_TS({pch}@{pt_e}->{ch}@{ts_s})")
                structural_issues += 1
            if ch in YOON_KANA and k + 1 < len(timed):
                _, nch, nts_s, _ = timed[k + 1]
                if (nts_s - ts_s) <= 30 and (nts_s - pt_e) >= 40:
                    row_flags.append(f"YOON_COLLAPSE({pch}@{pt_e}->{ch}@{ts_s}=={nch}@{nts_s})")
                    structural_issues += 1

        for ci, c in enumerate(chars):
            ts = [t for t in (c.get("timestamps") or []) if t is not None]
            if len(ts) >= 2 and (ts[-1] - ts[0]) > 700:
                row_flags.append(f"MORA_JUMP([{ci}]{c['char']}={ts})")
                structural_issues += 1

        if row_flags:
            strict_issues += 1
            print(f"  L{i+1:02d} [{t0:6d}..{t_end:6d}] {', '.join(row_flags)} | {text}")

    if strict_issues == 0 and structural_issues == 0:
        print("  OK: 0 timing / tail / mid-end anomalies detected across all lines!")
    else:
        print(f"\nSummary: {strict_issues} flagged line(s), {structural_issues} structural anomaly(ies).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
