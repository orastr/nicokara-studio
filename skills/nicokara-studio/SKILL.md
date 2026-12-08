---
name: nicokara-studio
description: >-
  End-to-end NicoKara (ニコカラ / 卡拉OK字幕视频) production workflow using a locally
  deployed karaoke-studio (Lin-K Lyrics + StrangeUtaGame), CUDA 12.8 AI vocal
  separation & forced alignment, Skia Vulkan / Python Qt + NVENC 1080p60 rendering,
  and the local shadcn/ui NicoKara Web Studio (http://127.0.0.1:8765). Use this skill
  whenever the user asks to make a NicoKara video, separate on/off vocal & harmony
  stems, auto-align Japanese/CJK karaoke lyrics (.sug/.yurika/LRC/ASS), create
  multi-singer color-coded karaoke (多人轴/分唱), audit or fix karaoke timing, or
  open/operate NicoKara Web Studio.
---

# NicoKara Studio Production Workflow

End-to-end production runbook for creating broadcast-grade 1080p60 Hi-Res FLAC **NicoKara** videos (both solo and multi-singer) on Windows using `<STUDIO_ROOT>` (resolved from the `$env:KARAOKE_STUDIO_ROOT` environment variable set by `install.ps1`).

> For exact directory layout, cached models, GPU sidecar env vars, and Web Studio API routes, read [environment-and-paths.md](./references/environment-and-paths.md).
> For known pitfalls (low-VRAM model choice, Latin/digit alignment, `YOON_COLLAPSE`, mid-line `sentence_end_ts` cleanup, stretched sokuon tails), read [troubleshooting-and-qc.md](./references/troubleshooting-and-qc.md).

---

## Quick Decision Tree

1. **User asks to open/use the Web UI** ("打开 web / 打开 nicokara studio"):
   - Start `<STUDIO_ROOT>\web_studio\server.py` as a daemon (`IsDaemon: true`) using `<STUDIO_ROOT>\repo\.venv\Scripts\python.exe`, then open `http://127.0.0.1:8765/` in the browser.
2. **User asks to make a solo NicoKara** (e.g. "做一下《XXX》的ニコカラ"):
   - Execute Stages **1 → 2 → 3 → 4 → 6 → 7** directly (skip Stage 5 multi-singer tagging).
3. **User asks to make a multi-singer NicoKara** (e.g. "做成多人轴 / 区分每个人演唱部分"):
   - Execute Stages **1 → 2 → 3 → 4** (full preprocessing + waveform timing QC first), pre-configure member colors in `studio_config.json`, then **open NicoKara Web Studio (`分唱标注` tab)** so the user can tag lines while watching the synced MV + isolated vocals stem (Stage **5**), and finally execute Stages **6 → 7** after the user finishes tagging.
   - **Never guess multi-singer voice assignments from video camera cuts alone** — camera shots frequently don't match who is actually singing. Always provide the interactive `分唱标注` Web UI when official per-singer lyric sheets/stems/colored subtitles aren't available.

---

## Visual & Layout Defaults

- **Lead-in countdown dots (`导唱圆点`)**: Place to the **LEFT** of the lyric line (`lit_position: "left"`) so they never cover furigana, clear size (`lit_size: 34`, `lit_stroke_width: 4`, `lit_tracking: 3`, `lit_offset_x: -216`, `lit_offset_y: 60`), and count down **from left to right** (leftmost dot disappears first, rightmost dot closest to the first character disappears last).
- **Font & two-row lyric layout**: Rounded Japanese gothic font **`Zen Maru Gothic`** (`font_weight: 700`, or `BIZ UDPGothic` / `M PLUS Rounded 1c`); generous vertical row spacing (`line_gap_px: 64`, or `line_gap_px: 86` & `line_y_margin_px: 102` when circular singer avatars are enabled), upper and lower rows separated toward the left and right edges (`line_horizontal_layout: "per_row"`, `row1_offset_x: 235`, `row2_offset_x: -96`).
- **Circular chibi singer avatar badges (`角色小圆圈`, optional for multi-singer songs)**: Enabled via `studio_config.json` `singer_avatars` (`enabled: true`, `size: 68`, `offset_x: 2`, `offset_y: 24`, `gap: 8`) + `singers[*].avatar` (256×256 circular transparent PNG with white outer + theme-color inner double ring under `songs/<slug>/avatars/<id>.png`).
  - **One-click drag-and-drop cropping + global asset library**: In Web Studio **`分唱标注`** tab, drag any character portrait/screenshot directly onto a singer chip (or click the circular avatar slot) to call `POST /api/projects/{id}/avatar/{singer_id}`, which auto-crops a 4× supersampled circular double-ring PNG, enables `singer_avatars`, enforces safe bottom margin/row gap (`>= 102` / `>= 86`), and caches the singer in the reusable global library `<STUDIO_ROOT>\assets\singers\registry.json`. Future songs auto-match known singers & avatars by name or theme color.
  - Renders below each lyric line's first character (and per segment on intra-line splits; side-by-side for `全員` lines) in both Web Studio live Canvas and Python Qt export (`use_native_sidecar=False`, up to 8 multiprocess workers), automatically omitting redundant badges on consecutive lines sung by the same singer(s) (re-showing after instrumental gaps >= 4000ms).
- **Persistent song info (`标题叠层`)**: Persistent across the whole song (`show_mode: "whole"`) at **top-left** (`anchor: "top_left"`), compact font (`main_font_size: 32–34`, `credits_font_size: 20–22`), showing **Title + Artist + Credits (词曲编)** — **DO NOT show Album name**.
- **Color linkage**:
  - Solo / `全員` lines follow the active style preset (`config.subtitle`).
  - Individual singers in multi-singer songs use their dedicated member colors (and auto-generated multi-singer vertical gradients for duets/trios via `Shift+数字`).
- **Audio deliverables**: Always mux lossless **48kHz FLAC** into `.mkv` containers for `[on vocal].mkv`, `[off vocal].mkv`, and `[off vocal 含和声].mkv` (never downgrade final MKV audio to lossy AAC/MP3).

---

## 8-Stage Production SOP

### Stage 1: Project Initialization & Media Acquisition
1. Create project directory under `<STUDIO_ROOT>\songs\<slug>\`.
2. Acquire best video/audio + PNG thumbnail + official Japanese `srv3` subtitles via `yt-dlp` (supports YouTube, Bilibili, or search `ytsearch1:<title> <artist>`):
   - Always pass `--http-chunk-size 2M`, `--js-runtimes node` (if Node.js is installed), `-f "137+251/248+251/bestvideo[height<=1080]+bestaudio/best"`, and `--write-sub --sub-lang ja --sub-format srv3` (built into `/api/import` in `server.py`) to avoid YouTube DASH throttling.
   - Save source video as `<slug>_source.mkv` (or `.mp4`) and extract lossless 48kHz stereo FLAC `<slug>_on_vocal.flac` via `ffmpeg`.
   - If the source video is VP9/AV1 `.mkv` and will be played in Web Studio, transcode a cached browser-friendly 720p H.264 `+faststart` copy to `preview_mv.mp4` via `h264_nvenc` (or `libx264`).
3. Fetch timed line-level LRC lyrics:
   - **YouTube official `srv3` auto-parse (`web_studio/srv3_parser.py`)**: If `<slug>_source*.srv3` was downloaded, `/api/import` automatically extracts 0ms-offset official LRC lines (when user didn't supply lyrics), overwrites WinRT furigana misreadings with official ruby (`apply_official_rubies_to_sug`), clusters official member subtitle colors (`primary_colors`) to pre-tag multi-singer parts, and auto-binds matching singers/avatars from `assets\singers\registry.json`.
   - Otherwise query `krok_helper.lyrics` 5-provider search (NetEase / QQ Music / Kugou / LRCLIB / Utaten) or direct NetEase song ID; clean credit header lines into `meta.credits`, save clean LRC as `<slug>_line.lrc`.
   - **If no timed LRC exists**: query `UtatenLyricsProvider` with the clean song title, save plain lyrics, and set `align_scope="full"` in Stage 3.

### Stage 2: Furigana & Pre-AI `.sug` Generation
1. Generate `<slug>_pre_ai.sug` using `engine_bridge.build_pre_ai_sug_from_lrc()` (uses Windows WinRT Japanese furigana, strips redundant katakana ruby).
2. **CRITICAL — Check `pending_units` before AI alignment**:
   - Inspect any ASCII/Latin words (`OK`, `Good`, English phrases) and **ASCII numbers** that `PronunciationResolver` cannot convert automatically.
   - Assign temporary kana readings before forced alignment so `pending_units == 0`, then strip those temporary ASCII-alpha **and numeric** rubies immediately after alignment (`ch.char.isascii() and ch.char.isalnum()`, auto-handled in `task_runner.py`) while preserving all character timestamps.
   - Ensure untimed characters store `timestamps: []` (NEVER `[None]`, which `sug_io.py` rejects).

### Stage 3: 3-Stem Lossless Vocal Separation + AI Forced Alignment
Run via `<STUDIO_ROOT>\web_studio\task_runner.py ai --project-id <slug>`:
1. **Separation**:
   - Default to **`fast_mdx`** (`UVR-MDX-NET-Voc_FT.onnx` + `UVR_MDXNET_KARA_2.onnx`, ~3–4 min total, friendly to 4GB VRAM GPUs) to produce lossless FLAC stems under `stems/`:
     - `<slug>_vocals.flac` (full vocals — best for AI alignment and human singer identification)
     - `<slug>_instrumental.flac` (pure off-vocal)
     - `<slug>_lead_vocal.flac` (lead vocal only)
     - `<slug>_harmony_inst.flac` (off-vocal with backing harmonies)
   - Use `hq_roformer` (BS-RoFormer + Mel-Band RoFormer) on ≥8GB VRAM GPUs or when maximum offline separation quality is explicitly requested.
2. **AI Forced Alignment**:
   - Align `<slug>_pre_ai.sug` against `stems/<slug>_vocals.flac` using local cached `NextFire__mms-300m-ForcedAligner-karaoke-ja-Latn` in `ai_venv` (CUDA 12.8 / CPU fallback) with `align_scope="lrc_window"` (preferred when LRC has line timestamps).
   - Output: `<slug>_timed.sug`.

### Stage 4: Mandatory Waveform Timing QC (Before Preview / Export!)
**Never trust raw AI alignment blindly.** Always run the bundled audit script on `<slug>_timed.sug`:

```powershell
& "$env:KARAOKE_STUDIO_ROOT\ai_venv\Scripts\python.exe" "<SKILL_DIR>\scripts\audit_sug_timing.py" "$env:KARAOKE_STUDIO_ROOT\songs\<slug>"
```

Check and fix every flagged issue (backing up `<slug>_timed.sug` to `.bak` first and preserving all `singer_id` fields):
1. **Invalid mid-line `sentence_end_ts`**: Clear any non-final character's `sentence_end_ts` where `sentence_end_ts > next_timed_char_start_ms` (preserves genuine mid-line breath pauses where `sentence_end_ts <= next_start`).
2. **Stretched final sokuon / small kana (`っ` / `ゃ` / `ゅ` / `ょ`)**: Pull back into actual vocal drop-off before silence, and keep `じ+ゃ` / `し+ょ` together so sustained syllables wipe smoothly.
3. **Collapsed yoon small-kana (`YOON_COLLAPSE`) & `^pause^` ruby cleanup**: Because `StrangeUtaGame`'s `romanize_ruby_parts(..., for_alignment=True)` collapses digraphs (`['じ','ゃ','な'] -> ['ja','','na']`), the small kana receives an empty token and inherits the next character's `start_ms` (`0ms` duration). `task_runner.py` auto-splits these at 55%/45% (and strips `^pause^` ruby parts & ASCII alnum temporary rubies) right after alignment; for existing `.sug` files, run `scripts/fix_yoon_collapse.py`.
4. **Chorus / interlude drift**: Compare repeated chorus blocks side-by-side and trim any `sentence_end_ts` bleeding into instrumental breaks (`LATE_E` / `SILENT_TAIL`).
5. Re-run `audit_sug_timing.py` until all genuine anomalies are resolved, and verify `load_sug_timing_track()` parses cleanly with matching line counts and `end_ms`.

### Stage 5: Interactive Multi-Singer Tagging (Multi-Singer Songs Only)
1. Populate `studio_config.json` `singers` list with official member names, short labels, keyboard numbers (`1..N`), and hex colors (keep `id: "all"`, `name: "全員"` as the final slot).
2. Pre-tag lines from official `srv3` colors or verified lyrics when available; default uncertain lines to `"all"`.
3. Start NicoKara Web Studio (`server.py` on `http://127.0.0.1:8765`), open it in the browser, and invite the user to tag parts in the **`分唱标注`** tab:
   - Left 16:9 stage plays `MV 视频` synced to the `纯人声 (Vocals)` stem with real-time 60fps NicoKara Canvas subtitles.
   - Right panel supports `1~9` single-assign, `Shift+1~9` multi-singer gradient combos, `Space` play/pause/replay, `↑/↓` line step, `✂ 拆句` Dialog for intra-line splits, and drag-and-drop circular avatar upload directly on singer chips.
4. Wait for the user to click **`保存分唱并刷新预览`** (writes per-character `singer_id` into `.sug` and rebuilds `combo_singers` + `.yurika`) before final rendering.

### Stage 6: Visual Style Review & Batch Rendering
1. Compose background (`centered_card` / `full_blur` / `video` MV background) and generate `<slug>.yurika` via `engine_bridge.save_yurika_for_project()`.
2. Render deliverables via `task_runner.py export --project-id <slug> --targets ...` (or Web Studio `导出材料` tab):
   - Standard deliverables in `songs/<slug>/output/`:
     - `<title> - <artist> [on vocal].mkv` (1080p60 NVENC HQ 8M VBR + 48kHz FLAC)
     - `<title> - <artist> [off vocal].mkv` (1080p60 NVENC HQ 8M VBR + 48kHz pure instrumental FLAC)
     - `<title> - <artist> [off vocal 含和声].mkv` (1080p60 NVENC HQ 8M VBR + 48kHz harmony instrumental FLAC)
     - Optional: ProRes 4444 transparent `.mov`, transparent PNG sequence, `.sug`, `.yurika`, Nicokara `.lrc`, `.ass`, `.srt`, lossless FLAC stems pack.

### Stage 7: Final Visual & Stream Verification
Before delivering files to the user, **always verify**:
1. Run `ffprobe` on each final `.mkv` to confirm `1920x1080`, `60 fps`, `h264`/`hevc`, lossless `flac` 48kHz stereo audio, and expected duration.
2. Extract 3–5 verification keyframes (two timestamps ~400–900ms apart for lead-in dots, solo singer line, multi-singer/chorus line, dense furigana / late climax) via `ffmpeg` and inspect them visually to verify:
   - No furigana overlap with lead-in dots, and lead-in dots disappear **from left to right**
   - No horizontal clipping at left/right frame edges on long lines
   - Crisp double outlines, readable font, no fallback font glitches on Latin text
   - Persistent top-left Title + Artist + Credits (no album name)
   - Accurate singer colors, gradients, and circular avatar badges (when enabled)

### Stage 8: Bilibili Publishing (`biliup-rs`, Mandatory Confirmation Gate!)
After the user approves the rendered video, offer to publish directly to Bilibili via **NicoKara Web Studio (`B站投稿` tab)** or CLI (`bilibili_publisher.py` + `bin/biliup.exe`):
1. **Clean NicoKara Defaults**:
   - **Title**: `【ニコカラ】<SongTitle> - <Artist>/<Composer>` (optional `【ニコカラ/自用】` prefix toggle; `<= 80` chars).
   - **Parts**: Single-P by default (`[off vocal].mkv`); supports multi-P by ticking multiple MKVs and editing clean part titles (`off vocal` / `off vocal 含和声` / `on vocal`).
   - **Partition (`tid`)**: `193` (`音乐 · MV`) for MV background, or `130` (`音乐 · 音乐综合`) for static cover art.
   - **Copyright & Audio**: `copyright=1` (`自制`), `no_reprint=1` (`未经作者授权，禁止转载`), `hires=1` (`Hi-Res 无损音质`).
   - **Tags (`<= 10`)**: `ニコカラ`, `日语`, `卡拉OK`, song title, artist, composer/arranger, and individual singers (auto-deduplicated).
   - **Description**: Clean official staff/credits ONLY (`<title>\n歌：<artist>\n<credits>`).
   - **Cover**: Clean 16:9 MV thumbnail (`<slug>_source.png`) or blurred-side-fill jacket (`<slug>_bg.png`).
2. **Authentication**:
   - Credentials live strictly locally at `<STUDIO_ROOT>\bilibili_cookies.json` (NEVER commit or share).
   - If not logged in (`GET /api/bilibili/status`), prompt the user to scan the official Bilibili TV QR code inside Web Studio (`B站投稿` → `扫码登录 B站`).
3. **MANDATORY CONFIRMATION BEFORE UPLOAD**:
   - **NEVER execute `biliup upload` without explicit user confirmation of the final draft** (title, selected video file(s), partition, tags, description, cover).
   - Present the complete draft summary (or let the user confirm in Web Studio), then execute upload via `task_runner.py bilibili --project-id <slug>` and report the resulting `BV` link.
