"""Standalone CLI worker for long-running Web Studio jobs (AI separation/timing & multi-format export)."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

WEB_DIR = Path(__file__).resolve().parent
if str(WEB_DIR) not in sys.path:
    sys.path.insert(0, str(WEB_DIR))

from engine_bridge import (
    AI_CACHE_DIR,
    AI_PYTHON,
    ALIGN_MODELS_DIR,
    APP_DIR,
    SEP_MODELS_DIR,
    SONGS_ROOT,
    build_singer_avatar_spec,
    build_style_from_config,
    find_project_files,
    load_studio_config,
    probe_media_duration_ms,
    render_background_image,
    save_yurika_for_project,
)


def log_progress(pct: int, msg: str) -> None:
    print(f"@@PROGRESS@@{pct}@@{msg}", flush=True)


def run_ai_job(project_dir: Path, sep_quality: str = "fast_mdx", align_scope: str = "lrc_window") -> None:
    files = find_project_files(project_dir)
    audio_src = files["audio"]
    if not audio_src or not audio_src.is_file():
        raise RuntimeError("未找到歌曲音频文件，请先导入歌曲音源。")

    stems_dir = project_dir / "stems"
    stems_dir.mkdir(parents=True, exist_ok=True)
    vocals_out = stems_dir / f"{project_dir.name}_vocals.flac"
    inst_out = stems_dir / f"{project_dir.name}_instrumental.flac"
    harmony_out = stems_dir / f"{project_dir.name}_harmony_inst.flac"
    lead_out = stems_dir / f"{project_dir.name}_lead_vocal.flac"

    if not (vocals_out.is_file() and inst_out.is_file() and harmony_out.is_file()):
        log_progress(5, f"开始三轨音轨分离（模式: {'MDX-Net 快速高质' if sep_quality == 'fast_mdx' else 'RoFormer 极限音质'}）...")
        model1 = "UVR-MDX-NET-Voc_FT.onnx" if sep_quality == "fast_mdx" else "model_bs_roformer_ep_317_sdr_12.9755.ckpt"
        model2 = "UVR_MDXNET_KARA_2.onnx" if sep_quality == "fast_mdx" else "mel_band_roformer_karaoke_aufr33_viperx_sdr_10.1956.ckpt"
        extra_kwargs = "" if sep_quality == "fast_mdx" else ", use_native_fp16=True, mdxc_params={'segment_size':256,'override_model_segment_size':False,'batch_size':1,'overlap':2,'pitch_shift':0}"
        sep_code = f"""
import gc, sys
from pathlib import Path
from audio_separator.separator import Separator

audio_src = Path(sys.argv[1])
stems_dir = Path(sys.argv[2])
model_dir = Path(sys.argv[3])
vocals_out = Path(sys.argv[4])
inst_out = Path(sys.argv[5])
harmony_out = Path(sys.argv[6])
lead_out = Path(sys.argv[7])

if not (vocals_out.is_file() and inst_out.is_file()):
    print("@@PROGRESS@@12@@阶段 1/2：分离纯人声与纯伴奏...", flush=True)
    s1 = Separator(model_file_dir=str(model_dir), output_dir=str(stems_dir), output_format="FLAC"{extra_kwargs})
    s1.load_model("{model1}")
    for f in s1.separate(str(audio_src)):
        p = Path(f) if Path(f).is_absolute() else stems_dir / f
        low = p.name.lower()
        if "vocals" in low:
            p.replace(vocals_out)
        elif "instrumental" in low or "other" in low:
            p.replace(inst_out)
    del s1; gc.collect()

if not harmony_out.is_file():
    print("@@PROGRESS@@35@@阶段 2/2：分离纯主唱与和声伴奏...", flush=True)
    s2 = Separator(model_file_dir=str(model_dir), output_dir=str(stems_dir), output_format="FLAC"{extra_kwargs})
    s2.load_model("{model2}")
    for f in s2.separate(str(audio_src)):
        p = Path(f) if Path(f).is_absolute() else stems_dir / f
        low = p.name.lower()
        if "instrumental" in low or "other" in low:
            p.replace(harmony_out)
        else:
            p.replace(lead_out)
    del s2; gc.collect()
print("@@PROGRESS@@55@@三轨无损音频分离完成！", flush=True)
"""
        subprocess.run(
            [
                str(AI_PYTHON), "-c", sep_code,
                str(audio_src), str(stems_dir), str(SEP_MODELS_DIR),
                str(vocals_out), str(inst_out), str(harmony_out), str(lead_out),
            ],
            check=True,
        )
    else:
        log_progress(55, "已检测到三轨分离音轨，直接复用进入 AI 打轴...")

    # Run SUG AI forced alignment if pre_ai_sug exists
    files = find_project_files(project_dir)
    pre_sug = files["pre_ai_sug"] or files["timed_sug"]
    if not pre_sug or not pre_sug.is_file():
        log_progress(100, "音轨分离已完成（尚无歌词 .sug 工程，跳过 AI 打轴）。")
        return

    from strange_uta_game.backend.application.ai_timing.models import ModelRegistry
    from strange_uta_game.backend.application.ai_timing.service import AiTimingService
    from strange_uta_game.backend.application.ai_timing.settings import AiTimingSettings
    from strange_uta_game.backend.application.ai_timing.vocals import AiCache
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    log_progress(60, "启动 SUG AI 日语逐字强制对齐...")
    registry = ModelRegistry(ALIGN_MODELS_DIR)
    AI_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    settings = AiTimingSettings(
        model_root=str(ALIGN_MODELS_DIR),
        provider="wav2vec2",
        wav2vec2_model_id="",
        device="auto",
        runtime_python=str(AI_PYTHON),
        ai_cache_root=str(AI_CACHE_DIR),
        tail_snap=True,
        align_scope=align_scope,
    )
    vocal_for_align = lead_out if lead_out.is_file() else vocals_out
    proj = SugProjectParser.load(str(pre_sug))
    service = AiTimingService(settings=settings, cache=AiCache(AI_CACHE_DIR), registry=registry)
    cmd = service.execute(
        proj,
        str(audio_src),
        on_progress=lambda stage, pct, msg: log_progress(60 + int(pct * 0.38), f"[{stage}] {msg}"),
        vocal_choice=vocal_for_align,
    )
    cmd.execute()
    # Post-alignment cleanup:
    # 1) Strip temporary kana furigana on pure ASCII Latin letters & digits (keep all timestamps!)
    # 2) Strip stray '^pause^' ruby parts inserted on long holds
    # 3) Split collapsed yoon small-kana digraphs (ゃ/ゅ/ょ/ぁ/ぃ/ぅ/ぇ/ぉ/ャ/ュ/ョ/ァ/ィ/ゥ/ェ/ォ)
    #    whose romanized token was '' and thus inherited the next char's start_ms (0ms duration)
    yoon_kana = set("ゃゅょぁぃぅぇぉャュョァィゥェォ")
    for sent in proj.sentences:
        chars = sent.characters
        for ch in chars:
            if ch.char and ch.char.isascii() and ch.char.isalnum() and ch.ruby is not None:
                ch.ruby = None
            elif ch.ruby is not None and ch.ruby.parts:
                clean_parts = [
                    p for p in ch.ruby.parts
                    if "^" not in str(p.text) and "pause" not in str(p.text)
                ]
                if len(clean_parts) != len(ch.ruby.parts):
                    ch.ruby.parts = clean_parts
                    if ch.timestamps:
                        ch.timestamps = ch.timestamps[: len(clean_parts)]
                    if ch.ruby.timestamps:
                        ch.ruby.timestamps = ch.ruby.timestamps[: len(clean_parts)]
        for ci, ch in enumerate(chars):
            if ci == 0 or ch.char not in yoon_kana:
                continue
            prev_ts = [t for t in (chars[ci - 1].timestamps or []) if t is not None]
            cur_ts = [t for t in (ch.timestamps or []) if t is not None]
            if not prev_ts or not cur_ts:
                continue
            next_t = None
            for cj in range(ci + 1, len(chars)):
                nts = [t for t in (chars[cj].timestamps or []) if t is not None]
                if nts:
                    next_t = nts[0]
                    break
            if next_t is None:
                se_vals = [x.sentence_end_ts for x in chars[ci:] if x.sentence_end_ts is not None]
                next_t = max(se_vals) if se_vals else None
            if next_t is None:
                continue
            t_p, t_c = prev_ts[-1], cur_ts[0]
            total_dur = next_t - t_p
            if (next_t - t_c) <= 30 and total_dur >= 40:
                new_tc = max(t_p + 1, min(next_t - 1, t_p + int(round(total_dur * 0.55))))
                ch.timestamps = [new_tc]
                if ch.ruby is not None and ch.ruby.timestamps:
                    ch.ruby.timestamps = [new_tc]
    out_timed = project_dir / f"{project_dir.name}_timed.sug"
    SugProjectParser.save(proj, str(out_timed))
    log_progress(100, f"AI 逐字打轴完成！已保存 {out_timed.name}")


def run_export_job(project_dir: Path, targets: list[str]) -> None:
    from PyQt6.QtGui import QGuiApplication
    from krok_helper.pipeline import run_pipeline
    from krok_helper.subtitle_render.domain.background import BackgroundSource
    from krok_helper.subtitle_render.engine.export.render_job import (
        OUTPUT_FORMAT_MOV_TRANSPARENT,
        OUTPUT_FORMAT_MP4,
        OUTPUT_FORMAT_PNG_TRANSPARENT,
        RenderJob,
    )
    from krok_helper.subtitle_render.engine.renderer import render_subtitle_video
    from krok_helper.subtitle_render.sources.sug import load_sug_timing_track
    from strange_uta_game.backend.application.export_service import ExportService
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    app = QGuiApplication(["nicokara-export-worker"])
    cfg = load_studio_config(project_dir)
    files = find_project_files(project_dir)
    sug_path = files["timed_sug"] or files["pre_ai_sug"]
    if not sug_path or not sug_path.is_file():
        raise RuntimeError("请先准备歌词与时间轴（.sug）再导出。")

    out_dir = project_dir / "output"
    out_dir.mkdir(parents=True, exist_ok=True)
    meta = cfg["meta"]
    exp = cfg["export"]
    safe_base = f"{meta.get('title') or project_dir.name}"
    if meta.get("artist"):
        safe_base += f" - {meta['artist']}"
    safe_base = "".join(c for c in safe_base if c not in r'\/:*?"<>|').strip() or project_dir.name

    log_progress(5, "保存 .yurika 字幕渲染工程与背景图...")
    bg_path = render_background_image(project_dir, cfg)
    yurika_path = save_yurika_for_project(project_dir, cfg)
    if "yurika_project" in targets:
        shutil.copy2(yurika_path, out_dir / f"{safe_base}.yurika")
    if "sug_project" in targets:
        shutil.copy2(sug_path, out_dir / f"{safe_base}.sug")

    # Export text subtitle formats
    sub_map = {
        "nicokara_lrc": ("Nicokara (带注音)", f"{safe_base}_nicokara_ruby.lrc"),
        "ass_sub": ("ASS", f"{safe_base}.ass"),
        "srt_sub": ("SRT", f"{safe_base}.srt"),
        "lrc_verbatim": ("LRC (逐字)", f"{safe_base}_verbatim.lrc"),
        "ttml_sub": ("TTML", f"{safe_base}.ttml"),
    }
    wanted_subs = [k for k in sub_map if k in targets]
    if wanted_subs:
        log_progress(10, "导出文本字幕格式（Nicokara LRC / ASS / SRT 等）...")
        sug_proj = SugProjectParser.load(str(sug_path))
        exporter = ExportService()
        avail = {f["name"] for f in exporter.get_available_formats()}
        for key in wanted_subs:
            fmt_name, fname = sub_map[key]
            if fmt_name in avail:
                exporter.export(sug_proj, fmt_name, str(out_dir / fname))
                print(f"[Export] Subtitle -> {out_dir / fname}", flush=True)

    # Copy stems if requested
    if "stems_flac" in targets:
        stems_out = out_dir / "stems"
        stems_out.mkdir(exist_ok=True)
        for label, fkey in [("on_vocal", "audio"), ("vocals", "vocals"), ("lead_vocal", "lead_vocal"), ("instrumental", "instrumental"), ("harmony_inst", "harmony_inst")]:
            p = files.get(fkey)
            if p and p.is_file():
                shutil.copy2(p, stems_out / f"{safe_base} [{label}]{p.suffix}")

    from krok_helper.subtitle_render.engine.painter import set_singer_avatar_spec
    track = load_sug_timing_track(sug_path)
    style = build_style_from_config(cfg)
    av_spec = build_singer_avatar_spec(project_dir, cfg)
    set_singer_avatar_spec(av_spec)
    use_native_sidecar = not (bool(av_spec) or cfg.get("signal", {}).get("lit_position") == "left")
    dur_ms = int(meta.get("duration_ms") or (probe_media_duration_ms(files["audio"]) if files["audio"] else 240000))
    fps = int(exp.get("fps", 60))
    enc = exp.get("encoder_mode", "nvenc")
    codec = exp.get("codec", "h264")
    crf = int(exp.get("crf", 18))
    preset = exp.get("preset", "medium")

    use_video_bg = cfg["cover"].get("mode") == "video" and files["video"] and files["video"].is_file()
    bg_source = BackgroundSource(
        kind="video" if use_video_bg else "image",
        path=str(files["video"] if use_video_bg else bg_path),
        image_fit="cover",
    )

    need_mkv = any(k in targets for k in ("on_vocal_mkv", "off_vocal_mkv", "harmony_mkv"))
    if need_mkv:
        sub_mp4 = project_dir / f"{project_dir.name}_subtitled.mp4"
        log_progress(15, f"启动 Skia Vulkan GPU + {enc.upper()} 渲染 1080p{fps} 字幕视频...")
        job = RenderJob(
            track=track,
            style=style,
            background_video_path=files["video"] if use_video_bg else bg_path,
            background_source=bg_source,
            audio_path=None if use_video_bg else files["audio"],
            output_path=sub_mp4,
            width=1920,
            height=1080,
            fps=fps,
            duration_ms=dur_ms,
            include_audio=False if use_video_bg else bool(files["audio"]),
            encoder_mode=enc,
            crf=crf,
            preset=preset,
            codec=codec,
            output_format=OUTPUT_FORMAT_MP4,
            native_export_enabled=use_native_sidecar,
            gpu_export_enabled=use_native_sidecar,
            use_skia_backend=use_native_sidecar,
            main_audio_end_ms=dur_ms,
        )
        last = [-1]

        def _prog(done: int, total: int) -> None:
            if total > 0:
                pct = 15 + int(done * 55 / total)
                if pct >= last[0] + 2 or done == total:
                    last[0] = pct
                    log_progress(pct, f"GPU 渲染字幕帧 {done}/{total}...")

        out_video = render_subtitle_video(
            job,
            logger=lambda m: print(f"  [Renderer] {m}", flush=True),
            on_progress=_prog,
        )

        log_progress(72, "正在进行 Hi-Res FLAC 混流封装...")
        on_arg = files["audio"] if ("on_vocal_mkv" in targets and files["audio"]) else None
        off_arg = files["instrumental"] if ("off_vocal_mkv" in targets and files["instrumental"]) else None
        if on_arg or off_arg:
            run_pipeline(
                video_path=out_video,
                on_vocal_path=on_arg,
                off_vocal_path=off_arg,
                output_dir=out_dir,
                output_name_mode="template",
                on_name_template=f"{safe_base} [on vocal]",
                off_name_template=f"{safe_base} [off vocal]",
                logger=lambda m: print(f"  [Mux] {m}", flush=True),
            )
        if "harmony_mkv" in targets and files["harmony_inst"] and files["harmony_inst"].is_file():
            log_progress(82, "封装和声伴奏 Hi-Res MKV...")
            run_pipeline(
                video_path=out_video,
                on_vocal_path=None,
                off_vocal_path=files["harmony_inst"],
                output_dir=out_dir,
                output_name_mode="template",
                off_name_template=f"{safe_base} [off vocal 含和声]",
                logger=lambda m: print(f"  [Mux] {m}", flush=True),
            )

    if "transparent_mov" in targets:
        mov_path = out_dir / f"{safe_base} [透明字幕 ProRes4444].mov"
        log_progress(86, "导出透明通道 ProRes 4444 字幕视频（供 PR/AE 剪辑）...")
        tjob = RenderJob(
            track=track,
            style=style,
            background_video_path=bg_path,
            background_source=bg_source,
            audio_path=files["audio"],
            output_path=mov_path,
            width=1920,
            height=1080,
            fps=fps,
            duration_ms=dur_ms,
            include_audio=bool(files["audio"]),
            encoder_mode="cpu",
            output_format=OUTPUT_FORMAT_MOV_TRANSPARENT,
            native_export_enabled=use_native_sidecar,
            gpu_export_enabled=use_native_sidecar,
            use_skia_backend=use_native_sidecar,
            main_audio_end_ms=dur_ms,
        )
        render_subtitle_video(
            tjob,
            logger=lambda m: print(f"  [AlphaMOV] {m}", flush=True),
            on_progress=lambda d, t: log_progress(86 + int(d * 10 / max(t, 1)), f"透明 MOV 帧 {d}/{t}") if d % 300 == 0 or d == t else None,
        )

    if "transparent_png_seq" in targets:
        png_dir = out_dir / f"{safe_base}_transparent_png"
        png_dir.mkdir(parents=True, exist_ok=True)
        log_progress(92, "导出透明通道 PNG 帧序列...")
        pjob = RenderJob(
            track=track,
            style=style,
            background_video_path=bg_path,
            background_source=bg_source,
            audio_path=None,
            output_path=png_dir,
            width=1920,
            height=1080,
            fps=fps,
            duration_ms=dur_ms,
            include_audio=False,
            encoder_mode="cpu",
            output_format=OUTPUT_FORMAT_PNG_TRANSPARENT,
            native_export_enabled=use_native_sidecar,
            gpu_export_enabled=use_native_sidecar,
            use_skia_backend=use_native_sidecar,
            main_audio_end_ms=dur_ms,
        )
        render_subtitle_video(pjob, logger=lambda m: print(f"  [AlphaPNG] {m}", flush=True))

    log_progress(100, f"全部选定 NicoKara 材料已导出至 {out_dir}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["ai", "export", "bilibili"])
    parser.add_argument("--project-id", required=True)
    parser.add_argument("--sep-quality", default="fast_mdx")
    parser.add_argument("--align-scope", default="lrc_window")
    parser.add_argument("--targets", default="")
    args = parser.parse_args()

    project_dir = SONGS_ROOT / args.project_id
    if not project_dir.is_dir():
        raise SystemExit(f"Project not found: {project_dir}")
    if args.mode == "ai":
        run_ai_job(project_dir, sep_quality=args.sep_quality, align_scope=args.align_scope)
    elif args.mode == "bilibili":
        from bilibili_publisher import build_bilibili_draft, run_bilibili_publish

        draft = build_bilibili_draft(project_dir)["draft"]
        run_bilibili_publish(project_dir, draft, on_progress=log_progress)
    else:
        targets = [t.strip() for t in args.targets.split(",") if t.strip()]
        run_export_job(project_dir, targets=targets)


if __name__ == "__main__":
    main()
