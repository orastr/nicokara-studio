# Local Environment, Paths & Architecture Reference

`<STUDIO_ROOT>` resolves from `$env:KARAOKE_STUDIO_ROOT` (set automatically by `install.ps1` to the repository root).

## 1. Directory Layout

```text
<STUDIO_ROOT>\
├── app\Lin-K Lyrics\                  # Official Windows Lin-K Lyrics binary release (optional, downloaded by install.ps1)
│   ├── Lin-K Lyrics.exe               # Desktop GUI (SUG timing + Yurika subtitle editor)
│   ├── krok_skia_subtitle_renderer.exe# Prebuilt Skia Vulkan GPU subtitle renderer
│   └── krok_subtitle_renderer.exe     # Prebuilt native subtitle renderer
├── bin\biliup.exe                     # Optional biliup-rs binary for Bilibili uploading
├── repo\                              # Cloned karaoke-studio + StrangeUtaGame submodule (patched via patches/karaoke-studio.patch)
│   ├── .venv\Scripts\python.exe       # Main Python 3.11~3.13 env (PyQt6, WinRT, Pillow, yt-dlp, FastAPI, Uvicorn, psutil)
│   ├── krok_helper\                   # Core subtitle renderer & 5-provider lyrics search
│   └── StrangeUtaGame\                # SUG project parser, pronunciation resolver, AI aligner
├── ai_venv\Scripts\python.exe         # Isolated CUDA 12.8 / CPU PyTorch env (transformers, audio-separator, librosa, soundfile)
├── ai_models\                         # Cached offline AI models
│   ├── ai_timing\
│   │   └── NextFire__mms-300m-ForcedAligner-karaoke-ja-Latn\
│   └── audio_separator\
│       ├── UVR-MDX-NET-Voc_FT.onnx
│       └── UVR_MDXNET_KARA_2.onnx
├── patches\
│   ├── karaoke-studio.patch           # 5-file patch against upstream karaoke-studio
│   └── UPSTREAM_COMMIT.txt            # Upstream repo URL & pinned commit hash
├── web_studio\                        # Local NicoKara Web Studio (http://127.0.0.1:8765)
│   ├── server.py                      # FastAPI backend (serves static_dist/ + all /api/* routes)
│   ├── engine_bridge.py               # Thread-safe QtPreviewWorker, multi-singer scheme builder, cover composer, circular avatar cropper & global singer library, SUG/Yurika bridge
│   ├── srv3_parser.py                 # Official YouTube ja srv3 colored/ruby subtitle parser -> LRC + furigana override + color-based singer pre-tagging
│   ├── bilibili_publisher.py          # Bilibili TV QR login, draft builder, and biliup-rs uploader
│   ├── task_runner.py                 # Standalone CLI subprocess worker for AI separation/alignment, multi-format export, and Bilibili publish
│   ├── frontend\                      # React 19 + Vite + TypeScript + Tailwind v4 + shadcn/ui (radix-nova)
│   └── static_dist\                   # Production Vite build served by server.py (built via npm run build)
├── assets\singers\                    # Reusable global singer asset library (registry.json + 256x256 circular PNG avatars)
├── songs\                             # Per-song workspaces
├── bilibili_cookies.json              # Local-only Bilibili login session (gitignored)
├── install.ps1                        # One-click Windows PowerShell setup script
└── start-studio.bat                   # Windows launcher for http://127.0.0.1:8765
```

## 2. GPU Sidecar Environment Variables

To enable **Skia Vulkan GPU rendering** when `app\Lin-K Lyrics\` is present:
```powershell
$env:KROK_SUBTITLE_SKIA_RENDERER = "$env:KARAOKE_STUDIO_ROOT\app\Lin-K Lyrics\krok_skia_subtitle_renderer.exe"
$env:KROK_SUBTITLE_NATIVE_RENDERER = "$env:KARAOKE_STUDIO_ROOT\app\Lin-K Lyrics\krok_subtitle_renderer.exe"
```
(Already injected automatically by `web_studio\engine_bridge.py` and `web_studio\task_runner.py`.)

## 3. Starting / Rebuilding NicoKara Web Studio

- **Start FastAPI server daemon**:
  ```powershell
  & "$env:KARAOKE_STUDIO_ROOT\repo\.venv\Scripts\python.exe" "$env:KARAOKE_STUDIO_ROOT\web_studio\server.py" 2>&1
  ```
  URL: `http://127.0.0.1:8765/`
- **Rebuild shadcn/ui frontend after editing `frontend\src\`**:
  ```powershell
  cd "$env:KARAOKE_STUDIO_ROOT\web_studio\frontend"; npm run build
  ```
  Outputs to `<STUDIO_ROOT>\web_studio\static_dist\` (no server restart needed for frontend-only changes).

## 4. Key Web Studio REST Endpoints (`server.py`)

| Method | Path | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/system` | GPU info, system fonts (`preferred` + `all`), built-in `STYLE_PRESETS` |
| `GET` | `/api/projects` | List all song projects under `<STUDIO_ROOT>\songs\` |
| `GET` | `/api/projects/{id}` | Project summary, `studio_config.json`, LRC text, ruby lines, outputs |
| `POST` | `/api/projects/{id}/config` | Save `studio_config.json` & regenerate `.yurika` |
| `POST` | `/api/projects/{id}/preview` | Render exact Qt/Skia static JPEG frame at `t_ms` |
| `GET` | `/api/projects/{id}/video?source=mv\|rendered` | Stream H.264 MP4 (`preview_mv.mp4` auto-transcoded once if source is MKV) with HTTP Range support |
| `GET` | `/api/projects/{id}/audio?stem=on_vocal\|vocals\|lead_vocal\|instrumental\|harmony_inst` | Stream FLAC stem with HTTP Range support |
| `GET` / `POST` | `/api/projects/{id}/parts` | Read/write per-line & per-segment singer assignments + per-char millisecond `chars` & ruby |
| `GET` / `POST` / `DELETE` | `/api/projects/{id}/avatar/{singer_id}` | Fetch, upload & auto-crop circular double-ring PNG avatar (also registers in `assets\singers\`), or remove avatar |
| `POST` | `/api/search` | Parallel YouTube `yt-dlp` + 5-provider lyrics search (auto-parses NetEase URLs) |
| `POST` | `/api/import` | Background song import task (fast `--http-chunk-size 2M` YouTube download + auto `srv3` ruby/color singer pre-tagging) |
| `POST` | `/api/projects/{id}/lyrics` | Save LRC + WinRT furigana + regenerate `_pre_ai.sug` |
| `POST` | `/api/projects/{id}/run-ai` | Launch `task_runner.py ai` (separation + forced alignment) |
| `POST` | `/api/projects/{id}/export` | Launch `task_runner.py export` (batch multi-format render/mux) |
| `GET` | `/api/tasks/{task_id}` | Poll background task progress & logs |
| `POST` | `/api/projects/{id}/open-gui?kind=sug\|yurika` | Launch `Lin-K Lyrics.exe` directly on `.sug` or `.yurika` |
| `GET` / `POST` | `/api/bilibili/*` & `/api/projects/{id}/bilibili-*` | Bilibili TV QR login, draft build/save, cover upload, and `biliup-rs` publish |

## 5. Song Folder File Conventions

Inside `<STUDIO_ROOT>\songs\<slug>\`:
- `<slug>_source.mkv` — original downloaded MV/video
- `preview_mv.mp4` — cached 720p H.264 `+faststart` browser preview copy
- `<slug>_on_vocal.flac` — 48kHz lossless master audio
- `<slug>_source.png` / `<slug>_bg.png` — raw cover & composed 1920x1080 background
- `<slug>_line.lrc` — clean line-timed LRC
- `<slug>_pre_ai.sug` / `<slug>_timed.sug` — pre-alignment & AI-aligned SUG projects
- `<slug>.yurika` — Lin-K Lyrics render project
- `studio_config.json` — Web Studio full configuration (meta, cover, subtitle, signal, title_overlay, singers, singer_avatars, combo_singers, export)
- `avatars/<singer_id>.png` — 256×256 circular double-ring singer avatar PNGs
- `stems/<slug>_{vocals,lead_vocal,instrumental,harmony_inst}.flac` — lossless separated stems
- `output/` — final rendered `.mkv`, `.mov`, `.lrc`, `.ass`, `.srt`, `.sug`, `.yurika`, stems
