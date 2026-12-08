# Troubleshooting & Quality Control Playbook

Verified pitfalls and fixes for Windows NVIDIA CUDA / CPU NicoKara Studio deployments.

## 1. Python / CUDA Environment Pitfalls

- **NEVER run `pip install` without `--no-deps` inside `ai_venv` after installing CUDA PyTorch**:
  - Installing `audio-separator` with dependencies overwrites CUDA 12.8 `torch`/`torchaudio`/`torchvision` with CPU wheels.
  - Always reinstall CUDA PyTorch last via:
    `pip install --no-deps --force-reinstall torch torchaudio torchvision --index-url https://download.pytorch.org/whl/cu128`
- **`onnxruntime-gpu` CUDA version warning**:
  - Harmless on CUDA 12.8 — ONNX separation models (`UVR-MDX-NET-Voc_FT.onnx`, `UVR_MDXNET_KARA_2.onnx`) cleanly fall back to multi-core CPU (~3–4 min total), while PyTorch forced alignment (`NextFire__mms-300m-ForcedAligner-karaoke-ja-Latn`) runs on CUDA in seconds.
- **4GB VRAM Model Selection**:
  - Avoid `BS-RoFormer` / `Mel-Band RoFormer` for interactive jobs on 4GB VRAM GPUs — heavy VRAM-to-RAM swapping stretches separation to ~18 minutes. Use `fast_mdx` by default unless ≥8GB VRAM is available or overnight max-quality is explicitly requested.

## 2. SUG Alignment & Timing Pitfalls

- **`sug_io.py` rejects `None` inside `Character.timestamps`**:
  - Always store `[]` for untimed characters/punctuation, never `[None]`.
- **Latin / English words & ASCII numbers cause `pending_units > 0` in Japanese forced alignment**:
  - Before running `NextFire__mms-300m-ForcedAligner-karaoke-ja-Latn`, attach temporary kana readings to Latin words (`OK` → おーけー, `Good` → ぐっど, etc.) and ASCII digits so `pending_units == 0`.
  - Immediately after alignment finishes, strip rubies on ASCII alphanumeric characters (`ch.char.isascii() and ch.char.isalnum()`, automated in `task_runner.py` and `fix_yoon_collapse.py`) while preserving their aligned `timestamps`.
- **Mid-line `sentence_end_ts` pollution**:
  - Punctuation (`？`, `！`) and word-final Latin letters sometimes receive the line's final `sentence_end_ts` in the middle of the sentence.
  - Rule: Clear `sentence_end_ts = None` and `is_sentence_end = False` on any non-final character whose `sentence_end_ts > min(subsequent_char_timestamps)`. Keep genuine mid-line breath pauses where `sentence_end_ts <= next_start`.
- **Stretched final sokuon / small kana (`っ`, `ゃ`, `ゅ`, `ょ`)**:
  - Wav2Vec2 CTC frequently pushes a trailing `っ` or `ゃ` right up against the start of the next line across a 0.5–1.0s pause.
  - Always check `audit_sug_timing.py` output: pull trailing `っ` back to vocal drop-off before silence, and place `ゃ`/`ょ` ~160ms after its consonant onset while keeping `sentence_end_ts` at the sustained note's end.
- **Collapsed yoon small-kana (`YOON_COLLAPSE`, e.g., `じゃな` / `しょう` / `チョッ` simultaneous start)**:
  - Root cause: `StrangeUtaGame`'s `romanize_ruby_parts(..., for_alignment=True)` merges Japanese yoon digraphs onto the base kana and outputs `""` for the trailing small kana (`['じ','ゃ','な'] -> ['ja','','na']`, `['し','ょ','う'] -> ['sho','','u']`, `['チ','ョ','ッ'] -> ['cho','','h']`). Because the small kana has no model token, the aligner assigns it the next character's `start_ms` (`duration = 0ms`), making the small kana and the following character start wiping at the exact same millisecond.
  - Fix: Auto-patched in `web_studio/task_runner.py` (post-alignment) and standalone `scripts/fix_yoon_collapse.py` — whenever a yoon small kana (`ゃゅょぁぃぅぇぉャュョァィゥェォ`) has `next_start - small_start <= 30ms` and `next_start - prev_start >= 40ms`, split the mora `[prev_start, next_start]` at **55% / 45%** (`new_small_ts = prev_start + round(dur * 0.55)`). Also audited automatically by `audit_sug_timing.py` (`YOON_COLLAPSE`).
- **Stray `^pause^` ruby parts**:
  - Long holds on kanji sometimes insert a `{'text': '^pause^'}` ruby part into `Character.ruby.parts`. Auto-stripped in `task_runner.py` and `scripts/fix_yoon_collapse.py`.
- **YouTube official `srv3` colored subtitles & chunked download**:
  - Official Japanese YouTube MVs often include `ja` `srv3` subtitles containing authoritative kanji furigana (catches WinRT misreadings) AND exact per-character official member color assignments (`--write-sub --sub-lang ja --sub-format srv3`).
  - If YouTube throttles 1080p DASH downloads (`137+251`) to ~50 KiB/s, pass `--http-chunk-size 2M` to `yt-dlp` to restore full speed (>1 MiB/s).
- **Late-disappearing sentences**:
  - Never add artificial `+600ms` padding on top of `sentence_end_ts` in `engine_bridge.py`; use exact `sentence_end_ts` directly, with a crisp `160–180ms` fade-out in the live Canvas.
- **NetEase LRC vs YouTube MV global offset**:
  - Streaming audio frequently differs from the official YouTube MV by 1–3 seconds (intro silence/logos). `lrc_window` usually auto-compensates, but always verify lines adjacent to long instrumental breaks against `vocals.flac` via `audit_sug_timing.py`.

## 3. Multi-Singer Rendering Mechanics

- In `krok_helper/subtitle_render/sources/sug.py`, `Character.singer_id` maps through `Singer.name` to `TimingChar.role_label`, which `style_semantics.py` looks up in `Style.custom_style_schemes[role_label]`.
- `engine_bridge.py`'s `build_singer_schemes(cfg)` generates:
  - `全員` (`id == "all"`): dynamically follows `cfg["subtitle"]` (so Web Studio style presets and custom presets affect `全員` immediately in both live Canvas and final export).
  - Solo singers: darkened member-color un-sung outline + lightened-to-primary vertical gradient sung fill + member-color glow.
  - Multi-singer combos (`combo_a+b`): multi-stop vertical gradient across member colors.

## 4. Rendering & Browser Playback Pitfalls

- **`TitleOverlay` overlap & fallback font**:
  - Always set `layout_index=None` and explicit `font_family_latin` on `TitleOverlay`, and never leave default `TITLE_SCHEME_NAME` polluting `custom_style_schemes`.
- **MKV playback in Chromium / WebView**:
  - Downloaded YouTube/Bilibili `.mkv` (VP9/AV1) does not reliably seek in HTML5 `<video>`. Always serve `preview_mv.mp4` (720p H.264 `yuv420p` + AAC + `-movflags +faststart`), auto-transcoded once by `/api/projects/{id}/video`.
- **Preventing double audio during synced MV + Vocals playback**:
  - When `stem === "on_vocal"` in `mv` mode: play `<video>` unmuted and keep `<audio>` paused.
  - When `stem !== "on_vocal"` (e.g. `vocals` / `lead_vocal`) OR in `rendered` mode: mute `<video>` and lockstep-sync `<video>.currentTime` to `<audio>.currentTime` (nudging video if drift > `0.22s`).
- **Lead-in countdown dots direction & circular avatars**:
  - `frontend/src/lib/karaokeCanvas.ts` and patched `krok_helper` (`signal.py`, `painter.py`, `renderer.py`) render left-to-right countdown dots and circular singer avatars.
  - Because the prebuilt `krok_skia_subtitle_renderer.exe` binary does not include those patches unless rebuilt from C++, `task_runner.py` explicitly sets `use_skia_backend=False` whenever `lit_position == "left"` or `singer_avatars` are active, using the 8-worker Python Qt multiprocess renderer instead.
- **`video` background mode + `audio_path` conflict**:
  - `RenderJob` policy (`render_job_policy.py`) rejects `audio_path` when `BackgroundSource(kind="video")`. `task_runner.py` passes `audio_path=None, include_audio=False` when `cover.mode == "video"`, then muxes the FLAC stems afterward.
