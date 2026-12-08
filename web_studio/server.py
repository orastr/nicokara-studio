"""FastAPI server for NicoKara Web Studio."""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

WEB_DIR = Path(__file__).resolve().parent
if str(WEB_DIR) not in sys.path:
    sys.path.insert(0, str(WEB_DIR))

from engine_bridge import (
    APP_DIR,
    SINGERS_ASSET_ROOT,
    SONGS_ROOT,
    STYLE_PRESETS,
    VENV_PYTHON,
    apply_project_parts,
    build_pre_ai_sug_from_lrc,
    create_circular_avatar_png,
    default_studio_config,
    fetch_lyrics_by_provider,
    fetch_netease_song_info,
    find_project_files,
    find_registered_singer,
    load_studio_config,
    parse_netease_id,
    probe_media_duration_ms,
    QtPreviewWorker,
    read_project_parts,
    read_project_ruby_preview,
    register_singer_asset,
    render_background_image,
    save_studio_config,
    save_yurika_for_project,
    search_sources_and_lyrics,
    slugify_project_id,
    strip_credit_lines_from_lrc,
)
from srv3_parser import apply_official_rubies_to_sug, parse_youtube_srv3

app = FastAPI(title="NicoKara Web Studio")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

STATIC_DIR = WEB_DIR / "static"
STATIC_DIR.mkdir(parents=True, exist_ok=True)
STATIC_DIST_DIR = WEB_DIR / "static_dist"
app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
app.mount(
    "/assets",
    StaticFiles(directory=str(STATIC_DIST_DIR / "assets"), check_dir=False),
    name="assets",
)

qt_worker = QtPreviewWorker()

# In-memory background job registry
TASKS: dict[str, dict[str, Any]] = {}
TASKS_LOCK = threading.Lock()


def create_task(kind: str, project_id: str, label: str) -> str:
    tid = uuid.uuid4().hex[:10]
    with TASKS_LOCK:
        TASKS[tid] = {
            "id": tid,
            "kind": kind,
            "project_id": project_id,
            "label": label,
            "status": "running",
            "percent": 0,
            "message": "准备中...",
            "logs": [],
            "started_at": time.time(),
            "finished_at": None,
        }
    return tid


def update_task(tid: str, *, status: str | None = None, percent: int | None = None, message: str | None = None, log: str | None = None) -> None:
    with TASKS_LOCK:
        t = TASKS.get(tid)
        if not t:
            return
        if status is not None:
            t["status"] = status
            if status in ("done", "error"):
                t["finished_at"] = time.time()
        if percent is not None:
            t["percent"] = max(0, min(100, int(percent)))
        if message is not None:
            t["message"] = message
        if log is not None:
            t["logs"].append(log)
            if len(t["logs"]) > 200:
                t["logs"] = t["logs"][-200:]


def run_subprocess_task(tid: str, cmd: list[str]) -> None:
    def _worker() -> None:
        try:
            proc = subprocess.Popen(
                cmd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
            )
            assert proc.stdout is not None
            for raw in proc.stdout:
                line = raw.rstrip("\r\n")
                if not line:
                    continue
                if line.startswith("@@PROGRESS@@"):
                    parts = line.split("@@", 3)
                    if len(parts) >= 4:
                        try:
                            pct = int(parts[2])
                        except ValueError:
                            pct = 0
                        update_task(tid, percent=pct, message=parts[3], log=parts[3])
                        continue
                update_task(tid, log=line)
            rc = proc.wait()
            if rc == 0:
                update_task(tid, status="done", percent=100, message="任务已完成！")
            else:
                update_task(tid, status="error", message=f"任务失败（退出码 {rc}），请查看下方日志。")
        except Exception as exc:
            update_task(tid, status="error", message=f"执行异常: {exc}", log=str(exc))

    threading.Thread(target=_worker, daemon=True).start()


def summarize_project(project_dir: Path) -> dict[str, Any]:
    cfg = load_studio_config(project_dir)
    files = find_project_files(project_dir)
    out_dir = project_dir / "output"
    outputs = []
    if out_dir.is_dir():
        for p in sorted(out_dir.rglob("*")):
            if p.is_file():
                rel = p.relative_to(project_dir).as_posix()
                outputs.append(
                    {
                        "name": p.name,
                        "rel_path": rel,
                        "size_mb": round(p.stat().st_size / (1024 * 1024), 2),
                    }
                )
    return {
        "id": project_dir.name,
        "title": cfg["meta"].get("title") or project_dir.name,
        "artist": cfg["meta"].get("artist") or "",
        "duration_ms": cfg["meta"].get("duration_ms") or 240000,
        "has_audio": bool(files["audio"]),
        "has_video": bool(files["video"] or (project_dir / "preview_mv.mp4").is_file()),
        "has_rendered_video": (project_dir / f"{project_dir.name}_subtitled.mp4").is_file(),
        "has_cover": bool(files["cover_raw"]),
        "has_lyrics": bool(files["line_lrc"] or files["pre_ai_sug"] or files["timed_sug"]),
        "has_stems": bool(files["instrumental"] and files["vocals"]),
        "has_harmony": bool(files["harmony_inst"]),
        "has_timed_sug": bool(files["timed_sug"]),
        "outputs": outputs,
        "config": cfg,
    }


@app.get("/", response_class=HTMLResponse)
def index() -> HTMLResponse:
    dist_index = STATIC_DIST_DIR / "index.html"
    if dist_index.is_file():
        return HTMLResponse(dist_index.read_text(encoding="utf-8"))
    return HTMLResponse((STATIC_DIR / "index.html").read_text(encoding="utf-8"))


@app.get("/api/system")
def api_system() -> dict[str, Any]:
    fonts = qt_worker.list_fonts()
    gpu_name = ""
    try:
        r = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader"],
            capture_output=True, text=True, timeout=5,
        )
        if r.returncode == 0:
            gpu_name = (r.stdout or "").strip()
    except Exception:
        pass
    return {
        "gpu": gpu_name or "CPU",
        "fonts": fonts,
        "presets": STYLE_PRESETS,
        "songs_root": str(SONGS_ROOT),
        "gui_exe": str(APP_DIR / "Lin-K Lyrics.exe"),
    }


@app.get("/api/projects")
def api_list_projects() -> list[dict[str, Any]]:
    SONGS_ROOT.mkdir(parents=True, exist_ok=True)
    items = []
    for d in sorted(SONGS_ROOT.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True):
        if d.is_dir() and not d.name.startswith("."):
            items.append(summarize_project(d))
    return items


@app.get("/api/projects/{project_id}")
def api_get_project(project_id: str) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    info = summarize_project(pdir)
    files = find_project_files(pdir)
    lrc_text = ""
    if files["line_lrc"] and files["line_lrc"].is_file():
        lrc_text = files["line_lrc"].read_text(encoding="utf-8", errors="replace")
    info["lrc_text"] = lrc_text
    info["ruby_lines"] = read_project_ruby_preview(pdir)
    return info


class SearchRequest(BaseModel):
    query: str


@app.post("/api/search")
def api_search(req: SearchRequest) -> dict[str, Any]:
    q = req.query.strip()
    if not q:
        raise HTTPException(400, "请输入歌名、关键词或链接")
    ne_id = parse_netease_id(q)
    if ne_id:
        ne = fetch_netease_song_info(ne_id)
        kw = f"{ne['title']} {ne['artist']}".strip() or q
        res = search_sources_and_lyrics(kw)
        res["netease_direct"] = ne
        return res
    return search_sources_and_lyrics(q)


class ImportRequest(BaseModel):
    source_input: str = ""  # YouTube / Bilibili / NetEase URL or keyword
    title: str = ""
    artist: str = ""
    credits: str = ""
    lyrics_provider: str = ""
    lyrics_track_id: str = ""
    lyrics_text: str = ""
    cover_url: str = ""


@app.post("/api/import")
def api_import(req: ImportRequest) -> dict[str, Any]:
    src = req.source_input.strip()
    if not src and not req.title.strip():
        raise HTTPException(400, "请提供 B站 / YouTube / 网易云链接或歌名")

    ne_id = parse_netease_id(src)
    ne_info = fetch_netease_song_info(ne_id) if ne_id else None
    title = req.title.strip() or (ne_info["title"] if ne_info else "")
    artist = req.artist.strip() or (ne_info["artist"] if ne_info else "")
    credits = req.credits.strip() or (ne_info["credits"] if ne_info else "")
    cover_url = req.cover_url.strip() or (ne_info["cover_url"] if ne_info else "")
    proj_id = slugify_project_id(title or f"song_{int(time.time())}")
    pdir = SONGS_ROOT / proj_id
    if pdir.exists():
        proj_id = f"{proj_id}_{int(time.time()) % 10000}"
        pdir = SONGS_ROOT / proj_id
    pdir.mkdir(parents=True, exist_ok=True)

    tid = create_task("import", proj_id, f"导入歌曲：{title or src}")

    def _do_import() -> None:
        nonlocal title, artist, credits, cover_url
        try:
            dl_target = src
            if ne_info:
                # NetEase URL doesn't provide lossless direct audio via yt-dlp -> search YouTube automatically
                search_kw = f"{title} {artist}".strip()
                update_task(tid, percent=12, message=f"已解析网易云信息《{title}》，正在自动匹配高清音源...", log=f"NetEase ID={ne_id} -> ytsearch1:{search_kw}")
                dl_target = f"ytsearch1:{search_kw}"
            elif src and not re.match(r"^https?://", src, re.IGNORECASE):
                dl_target = f"ytsearch1:{src}"

            if dl_target:
                update_task(tid, percent=20, message="正在用 yt-dlp 拉取音视频与封面...", log=f"yt-dlp target: {dl_target}")
                # Probe metadata first if title empty
                if not title:
                    pr = subprocess.run(
                        ["yt-dlp", "--no-playlist", "--print", "%(title)s\t%(uploader)s", dl_target],
                        capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=30,
                    )
                    first = (pr.stdout or "").splitlines()
                    if first and "\t" in first[0]:
                        t0, a0 = first[0].split("\t", 1)
                        title = title or t0.strip()
                        artist = artist or a0.replace(" - Topic", "").strip()

                # Download best 1080p DASH video+audio mkv + png thumbnail + optional official ja srv3 subs
                yt_cmd = [
                    "yt-dlp", "--no-playlist",
                    "--http-chunk-size", "2M",
                    "-f", "137+251/248+251/bestvideo[height<=1080]+bestaudio/best",
                    "--merge-output-format", "mkv",
                    "--write-thumbnail", "--convert-thumbnails", "png",
                    "--write-sub", "--sub-lang", "ja", "--sub-format", "srv3",
                    "-o", str(pdir / f"{proj_id}_source.%(ext)s"),
                ]
                node_bin = shutil.which("node")
                if node_bin:
                    yt_cmd.extend(["--js-runtimes", f"node:{node_bin}"])
                yt_cmd.append(dl_target)
                subprocess.run(yt_cmd, check=True)
                update_task(tid, percent=55, message="正在提取无损 FLAC 音源...")
                # Pick video/audio file (exclude png/webp/jpg/srv3/vtt/srt)
                media_candidates = [
                    p for p in pdir.glob(f"{proj_id}_source.*")
                    if p.suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp", ".srv3", ".vtt", ".srt", ".json")
                ]
                audio_out = pdir / f"{proj_id}_on_vocal.flac"
                if media_candidates:
                    subprocess.run(
                        [
                            "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                            "-i", str(media_candidates[0]), "-vn", "-ar", "48000", "-ac", "2", "-c:a", "flac", str(audio_out),
                        ],
                        check=True,
                    )

            # Download cover from cover_url if provided (e.g., high-res NetEase album art)
            if cover_url:
                try:
                    update_task(tid, percent=68, message="下载高分辨率专辑封面...")
                    req_img = urllib.request.Request(cover_url, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req_img, timeout=15) as r:
                        raw_bytes = r.read()
                    (pdir / "cover_custom.jpg").write_bytes(raw_bytes)
                except Exception as exc:
                    update_task(tid, log=f"封面下载跳过: {exc}")

            # Check if YouTube official `ja` srv3 colored subtitle was downloaded (authoritative rubies + singer splits)
            srv3_parsed: dict[str, Any] | None = None
            srv3_candidates = sorted(pdir.glob(f"{proj_id}_source*.srv3"))
            if srv3_candidates:
                try:
                    parsed_tmp = parse_youtube_srv3(srv3_candidates[0])
                    if parsed_tmp.get("line_count", 0) >= 5:
                        srv3_parsed = parsed_tmp
                        update_task(
                            tid,
                            log=f"检测到官方 YouTube srv3 字幕：{parsed_tmp['line_count']} 句，主色 {parsed_tmp['primary_colors']}",
                        )
                except Exception as exc:
                    update_task(tid, log=f"srv3 字幕解析跳过: {exc}")

            # Fetch lyrics (prefer official 0ms-offset srv3 when user didn't paste/select specific lyrics)
            lrc_text = req.lyrics_text.strip()
            if not lrc_text and srv3_parsed and not (req.lyrics_provider and req.lyrics_track_id):
                lrc_text = srv3_parsed["lrc_text"]
                update_task(tid, percent=76, message="已自动采用官方 MV srv3 字幕与精确时间戳...")
            elif not lrc_text and ne_info and ne_info.get("lrc"):
                lrc_text = ne_info["lrc"]
            elif not lrc_text and req.lyrics_provider and req.lyrics_track_id:
                update_task(tid, percent=76, message="正在获取选定来源歌词...")
                lrc_text = fetch_lyrics_by_provider(req.lyrics_provider, req.lyrics_track_id, title, artist)
            elif not lrc_text and title:
                update_task(tid, percent=76, message="正在自动聚合检索歌词...")
                sres = search_sources_and_lyrics(f"{title} {artist}".strip())
                for cand in sres.get("lyrics", []):
                    if cand["provider_id"] == "ne":
                        got = fetch_netease_song_info(cand["track_id"]).get("lrc", "")
                        if got:
                            lrc_text = got
                            break

            files = find_project_files(pdir)
            dur_ms = probe_media_duration_ms(files["audio"]) if files["audio"] else 240000
            clean_lrc, extracted_credits = strip_credit_lines_from_lrc(lrc_text) if lrc_text else ("", "")
            if not credits and extracted_credits:
                credits = extracted_credits

            cfg = default_studio_config(title=title or proj_id, artist=artist, credits=credits, duration_ms=dur_ms)
            cfg["meta"]["source_url"] = src

            # Auto-populate singers + reusable global avatars when official srv3 has >= 2 member colors
            srv3_singer_map: dict[str, str] = {}
            if srv3_parsed and len(srv3_parsed.get("primary_colors") or []) >= 2:
                auto_singers: list[dict[str, Any]] = []
                any_avatar = False
                for idx_c, col_hex in enumerate(srv3_parsed["primary_colors"], 1):
                    raw_sid = f"singer_{idx_c}"
                    reg_hit = find_registered_singer(color=col_hex)
                    sid = reg_hit["id"] if reg_hit else raw_sid
                    sname = reg_hit["name"] if reg_hit else f"角色{idx_c}"
                    sshort = reg_hit.get("short") or sname[:4] if reg_hit else f"角色{idx_c}"
                    scol = reg_hit.get("color") or col_hex if reg_hit else col_hex
                    s_entry: dict[str, Any] = {
                        "id": sid,
                        "name": sname,
                        "short": sshort,
                        "color": scol,
                        "key": str(idx_c),
                    }
                    if reg_hit and reg_hit.get("avatar_file"):
                        src_av = SINGERS_ASSET_ROOT / reg_hit["avatar_file"]
                        if src_av.is_file():
                            dst_av = pdir / "avatars" / f"{sid}.png"
                            dst_av.parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(src_av, dst_av)
                            s_entry["avatar"] = f"avatars/{sid}.png"
                            any_avatar = True
                    auto_singers.append(s_entry)
                    srv3_singer_map[raw_sid] = sid
                auto_singers.append({
                    "id": "all",
                    "name": "全員",
                    "short": "全員",
                    "color": "#FFFFFF",
                    "stroke": "#2D1836",
                    "key": str(len(auto_singers) + 1),
                })
                cfg["singers"] = auto_singers
                if any_avatar:
                    cfg.setdefault("singer_avatars", {})["enabled"] = True
                    cfg["subtitle"]["line_y_margin_px"] = max(102, int(cfg["subtitle"].get("line_y_margin_px", 54)))
                    cfg["subtitle"]["line_gap_px"] = max(86, int(cfg["subtitle"].get("line_gap_px", 64)))

            save_studio_config(pdir, cfg)
            render_background_image(pdir, cfg)

            if clean_lrc:
                update_task(tid, percent=88, message="正在执行 WinRT 日语自动注音与生成 .sug 工程...")
                build_pre_ai_sug_from_lrc(pdir, clean_lrc, title or proj_id, artist, files["audio"])
                pre_sug = pdir / f"{proj_id}_pre_ai.sug"
                if srv3_parsed and pre_sug.is_file():
                    try:
                        fixed_rb = apply_official_rubies_to_sug(pre_sug, srv3_parsed["lines"])
                        if fixed_rb:
                            update_task(tid, log=f"已用官方 srv3 字幕自动纠偏 {fixed_rb} 处汉字注音")
                        if srv3_singer_map and cfg.get("singers"):
                            lines_data = []
                            for l_idx, pl in enumerate(srv3_parsed["lines"]):
                                segs: list[dict[str, Any]] = []
                                for ch_txt, raw_r in zip(pl["text"], pl["roles"]):
                                    mapped_r = srv3_singer_map.get(raw_r, raw_r)
                                    if segs and segs[-1]["singer_ids"] == [mapped_r]:
                                        segs[-1]["text"] += ch_txt
                                    else:
                                        segs.append({"text": ch_txt, "singer_ids": [mapped_r]})
                                lines_data.append({"index": l_idx, "segments": segs})
                            apply_project_parts(pdir, cfg["singers"], lines_data)
                            update_task(tid, log=f"已按官方 srv3 颜色自动预填 {len(lines_data)} 句双人/多人分唱")
                    except Exception as exc:
                        update_task(tid, log=f"srv3 注音/分唱预填跳过: {exc}")

            save_yurika_for_project(pdir, cfg)
            update_task(tid, status="done", percent=100, message=f"歌曲《{title or proj_id}》导入完成！")
        except Exception as exc:
            import traceback
            update_task(tid, status="error", message=f"导入失败: {exc}", log=traceback.format_exc())

    threading.Thread(target=_do_import, daemon=True).start()
    return {"task_id": tid, "project_id": proj_id}


@app.post("/api/projects/{project_id}/config")
def api_save_config(project_id: str, cfg: dict[str, Any]) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    save_studio_config(pdir, cfg)
    render_background_image(pdir, cfg)
    save_yurika_for_project(pdir, cfg)
    return {"ok": True}


class PreviewRequest(BaseModel):
    t_ms: int = 24200
    config: dict[str, Any] | None = None
    preview_width: int = 1280


@app.post("/api/projects/{project_id}/preview")
def api_preview(project_id: str, req: PreviewRequest) -> Response:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    cfg = req.config if req.config is not None else load_studio_config(pdir)
    if req.config is not None:
        save_studio_config(pdir, cfg)
    jpg_bytes = qt_worker.render_preview(pdir, cfg, req.t_ms, req.preview_width)
    return Response(content=jpg_bytes, media_type="image/jpeg")


@app.post("/api/projects/{project_id}/cover")
async def api_upload_cover(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    ext = Path(file.filename or "cover.png").suffix.lower() or ".png"
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        ext = ".png"
    # Remove old custom covers
    for old in pdir.glob("cover_custom.*"):
        old.unlink(missing_ok=True)
    dest = pdir / f"cover_custom{ext}"
    dest.write_bytes(await file.read())
    cfg = load_studio_config(pdir)
    render_background_image(pdir, cfg)
    return {"ok": True, "cover": dest.name}


@app.post("/api/projects/{project_id}/upload-audio")
async def api_upload_audio(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    raw_dest = pdir / f"_uploaded_{Path(file.filename or 'audio.flac').name}"
    raw_dest.write_bytes(await file.read())
    flac_dest = pdir / f"{project_id}_on_vocal.flac"
    subprocess.run(
        ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(raw_dest), "-vn", "-c:a", "flac", str(flac_dest)],
        check=True,
    )
    raw_dest.unlink(missing_ok=True)
    cfg = load_studio_config(pdir)
    cfg["meta"]["duration_ms"] = probe_media_duration_ms(flac_dest)
    save_studio_config(pdir, cfg)
    return {"ok": True, "duration_ms": cfg["meta"]["duration_ms"]}


class LyricsSaveRequest(BaseModel):
    lrc_text: str
    auto_furigana: bool = True
    strip_katakana_ruby: bool = True


@app.post("/api/projects/{project_id}/lyrics")
def api_save_lyrics(project_id: str, req: LyricsSaveRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    cfg = load_studio_config(pdir)
    files = find_project_files(pdir)
    info = build_pre_ai_sug_from_lrc(
        pdir,
        req.lrc_text,
        cfg["meta"].get("title") or project_id,
        cfg["meta"].get("artist") or "",
        files["audio"],
        auto_furigana=req.auto_furigana,
        strip_katakana_ruby=req.strip_katakana_ruby,
    )
    return info


class RunAiRequest(BaseModel):
    sep_quality: str = "fast_mdx"
    align_scope: str = "lrc_window"


@app.post("/api/projects/{project_id}/run-ai")
def api_run_ai(project_id: str, req: RunAiRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    tid = create_task("ai", project_id, "音轨分离 + AI 逐字打轴")
    cmd = [
        str(VENV_PYTHON),
        str(WEB_DIR / "task_runner.py"),
        "ai",
        "--project-id", project_id,
        "--sep-quality", req.sep_quality,
        "--align-scope", req.align_scope,
    ]
    run_subprocess_task(tid, cmd)
    return {"task_id": tid}


class ExportRequest(BaseModel):
    targets: list[str]
    config: dict[str, Any] | None = None


@app.post("/api/projects/{project_id}/export")
def api_export(project_id: str, req: ExportRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    if req.config is not None:
        save_studio_config(pdir, req.config)
    if not req.targets:
        raise HTTPException(400, "请至少选择一项要导出的材料")
    tid = create_task("export", project_id, f"导出 NicoKara 材料（{len(req.targets)} 项）")
    cmd = [
        str(VENV_PYTHON),
        str(WEB_DIR / "task_runner.py"),
        "export",
        "--project-id", project_id,
        "--targets", ",".join(req.targets),
    ]
    run_subprocess_task(tid, cmd)
    return {"task_id": tid}


@app.get("/api/tasks/{task_id}")
def api_get_task(task_id: str) -> dict[str, Any]:
    with TASKS_LOCK:
        t = TASKS.get(task_id)
        if not t:
            raise HTTPException(404, "任务不存在")
        return dict(t)


@app.post("/api/projects/{project_id}/open-gui")
def api_open_gui(project_id: str, kind: str = "yurika") -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    files = find_project_files(pdir)
    target = files["timed_sug"] or files["pre_ai_sug"] if kind == "sug" else files["yurika"]
    exe = APP_DIR / "Lin-K Lyrics.exe"
    if not exe.is_file():
        raise HTTPException(404, "未找到 Lin-K Lyrics.exe")
    args = [str(exe)]
    if target and target.is_file():
        args.append(str(target))
    subprocess.Popen(args, cwd=str(APP_DIR))
    return {"ok": True, "opened": str(target or exe)}


@app.post("/api/projects/{project_id}/open-folder")
def api_open_folder(project_id: str) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    target = pdir / "output" if (pdir / "output").is_dir() else pdir
    subprocess.Popen(["explorer", str(target)])
    return {"ok": True}


@app.get("/api/projects/{project_id}/video")
def api_stream_video(project_id: str, source: str = "mv") -> FileResponse:
    """Serve browser-playable H.264 MP4 video (official MV or rendered subtitled video) with Range support."""
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    files = find_project_files(pdir)

    if source == "rendered":
        sub_mp4 = pdir / f"{project_id}_subtitled.mp4"
        if sub_mp4.is_file():
            return FileResponse(str(sub_mp4), media_type="video/mp4")
        raise HTTPException(404, "尚未渲染字幕成品视频")

    # Official MV: use cached browser-friendly H.264 preview_mv.mp4 (auto-transcode once if needed)
    preview_mp4 = pdir / "preview_mv.mp4"
    if not preview_mp4.is_file():
        src_vid = files.get("video")
        if not src_vid or not src_vid.is_file():
            raise HTTPException(404, "当前工程没有视频素材")
        if src_vid.suffix.lower() == ".mp4":
            preview_mp4 = src_vid
        else:
            # Fast NVENC transcode to 720p H.264 MP4 with +faststart (fallback to libx264)
            cmd_nv = [
                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                "-i", str(src_vid), "-vf", "scale=-2:720",
                "-c:v", "h264_nvenc", "-preset", "p4", "-cq", "23", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(preview_mp4),
            ]
            res = subprocess.run(cmd_nv, capture_output=True)
            if res.returncode != 0 or not preview_mp4.is_file():
                cmd_cpu = [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", str(src_vid), "-vf", "scale=-2:720",
                    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(preview_mp4),
                ]
                subprocess.run(cmd_cpu, check=True)
    return FileResponse(str(preview_mp4), media_type="video/mp4")


@app.get("/api/projects/{project_id}/avatar/{singer_id}")
def api_get_singer_avatar(project_id: str, singer_id: str) -> FileResponse:
    """Serve circular chibi singer avatar PNG for live Web Studio Canvas preview."""
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    safe_sid = re.sub(r"[^a-zA-Z0-9_\-]", "", singer_id)
    if not safe_sid:
        raise HTTPException(404, "无效角色 ID")
    cfg = load_studio_config(pdir)
    cand = pdir / "avatars" / f"{safe_sid}.png"
    for s in cfg.get("singers") or []:
        if str(s.get("id") or "") == safe_sid and s.get("avatar"):
            raw = str(s["avatar"])
            cand = Path(raw) if Path(raw).is_absolute() else (pdir / raw)
            break
    if not cand.is_file():
        raise HTTPException(404, "未找到角色头像")
    return FileResponse(str(cand), media_type="image/png", headers={"Cache-Control": "no-cache"})


@app.post("/api/projects/{project_id}/avatar/{singer_id}")
async def api_upload_singer_avatar(
    project_id: str,
    singer_id: str,
    file: UploadFile = File(...),
    zoom: float = Form(1.0),
    offset_x: float = Form(0.0),
    offset_y: float = Form(0.0),
    singer_name: str = Form(""),
    singer_short: str = Form(""),
    singer_color: str = Form(""),
) -> dict[str, Any]:
    """Upload any singer portrait image and auto-crop into a circular double-ringed 256x256 PNG avatar."""
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    safe_sid = re.sub(r"[^a-zA-Z0-9_\-]", "", singer_id)
    if not safe_sid or safe_sid == "all":
        raise HTTPException(400, "无法为全員设置单人头像")
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(400, "上传图片为空")

    cfg = load_studio_config(pdir)
    singers = list(cfg.get("singers") or [])
    target_singer = next((s for s in singers if str(s.get("id") or "") == safe_sid), None)
    clean_col = singer_color.strip().upper() if re.fullmatch(r"#[0-9a-fA-F]{6}", singer_color.strip()) else ""
    if target_singer is None and singer_name.strip():
        target_singer = {
            "id": safe_sid,
            "name": singer_name.strip(),
            "short": singer_short.strip() or singer_name.strip()[:4],
            "color": clean_col or "#FF8CC8",
            "stroke": "#222233",
            "key": str(len(singers) + 1),
        }
        singers.append(target_singer)
    if target_singer is not None and clean_col:
        target_singer["color"] = clean_col
    ring_hex = clean_col or str(target_singer.get("color") if target_singer else "#FFFFFF")
    out_rel = f"avatars/{safe_sid}.png"
    out_path = pdir / out_rel

    try:
        create_circular_avatar_png(
            raw_bytes,
            out_path,
            ring_hex=ring_hex,
            size=256,
            zoom=zoom,
            offset_x=offset_x,
            offset_y=offset_y,
        )
    except Exception as exc:
        raise HTTPException(400, f"图片裁剪失败: {exc}")

    if target_singer is not None:
        target_singer["avatar"] = out_rel
        # Also save into reusable global singer asset library
        register_singer_asset(
            singer_id=safe_sid,
            name=str(target_singer.get("name") or safe_sid),
            color=ring_hex,
            avatar_src_path=out_path,
            short=str(target_singer.get("short") or ""),
        )
    cfg["singers"] = singers
    av_cfg = dict(cfg.get("singer_avatars") or {})
    av_cfg.setdefault("size", 68)
    av_cfg.setdefault("offset_x", 2)
    av_cfg.setdefault("offset_y", 24)
    av_cfg.setdefault("gap", 8)
    av_cfg["enabled"] = True
    cfg["singer_avatars"] = av_cfg
    # Auto-ensure generous bottom margin & row gap so 68px avatars never clip or collide with ruby
    sub = cfg.setdefault("subtitle", {})
    if int(sub.get("line_y_margin_px", 54)) < 100:
        sub["line_y_margin_px"] = 102
    if int(sub.get("line_gap_px", 64)) < 84:
        sub["line_gap_px"] = 86

    save_studio_config(pdir, cfg)
    save_yurika_for_project(pdir, cfg)
    return {
        "ok": True,
        "singer_id": safe_sid,
        "avatar": out_rel,
        "config": cfg,
        "version": int(time.time() * 1000),
    }


@app.delete("/api/projects/{project_id}/avatar/{singer_id}")
def api_delete_singer_avatar(project_id: str, singer_id: str) -> dict[str, Any]:
    """Remove a singer's circular avatar from this project."""
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    safe_sid = re.sub(r"[^a-zA-Z0-9_\-]", "", singer_id)
    cfg = load_studio_config(pdir)
    singers = list(cfg.get("singers") or [])
    for s in singers:
        if str(s.get("id") or "") == safe_sid:
            s.pop("avatar", None)
    av_file = pdir / "avatars" / f"{safe_sid}.png"
    if av_file.is_file():
        av_file.unlink()
    cfg["singers"] = singers
    if not any(s.get("avatar") for s in singers):
        cfg.setdefault("singer_avatars", {})["enabled"] = False
    save_studio_config(pdir, cfg)
    save_yurika_for_project(pdir, cfg)
    return {"ok": True, "config": cfg}


@app.get("/api/projects/{project_id}/audio")
def api_stream_audio(project_id: str, stem: str = "on_vocal") -> FileResponse:
    """Serve project audio (on_vocal / vocals / lead_vocal / instrumental / harmony_inst) with Range support."""
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    files = find_project_files(pdir)
    key_map = {
        "on_vocal": "audio",
        "vocals": "vocals",
        "lead_vocal": "lead_vocal",
        "instrumental": "instrumental",
        "harmony_inst": "harmony_inst",
    }
    target = files.get(key_map.get(stem, "audio")) or files.get("audio")
    if not target or not target.is_file():
        raise HTTPException(404, f"音轨 {stem} 尚未生成")
    media_type = "audio/flac" if target.suffix.lower() == ".flac" else "audio/mpeg"
    return FileResponse(str(target), media_type=media_type)


@app.get("/api/projects/{project_id}/parts")
def api_get_parts(project_id: str) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    return read_project_parts(pdir)


class PartsSaveRequest(BaseModel):
    singers: list[dict[str, Any]]
    lines: list[dict[str, Any]]


@app.post("/api/projects/{project_id}/parts")
def api_save_parts(project_id: str, req: PartsSaveRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    return apply_project_parts(pdir, req.singers, req.lines)


@app.get("/api/projects/{project_id}/files/{rel_path:path}")
def api_download_file(project_id: str, rel_path: str) -> FileResponse:
    pdir = (SONGS_ROOT / project_id).resolve()
    target = (pdir / rel_path).resolve()
    if not str(target).startswith(str(pdir)) or not target.is_file():
        raise HTTPException(404, "文件不存在")
    return FileResponse(str(target), filename=target.name)


# ── Bilibili QR Login & Direct Publish (biliup-rs) ──
from bilibili_publisher import (
    build_bilibili_draft,
    generate_qr_login,
    get_login_status,
    logout_bilibili,
    poll_qr_login,
    save_bilibili_draft,
)


@app.get("/api/bilibili/status")
def api_bilibili_status() -> dict[str, Any]:
    return get_login_status()


@app.post("/api/bilibili/qr/generate")
def api_bilibili_qr_generate() -> dict[str, Any]:
    try:
        return generate_qr_login()
    except Exception as exc:
        raise HTTPException(500, str(exc))


@app.get("/api/bilibili/qr/poll")
def api_bilibili_qr_poll(auth_code: str) -> dict[str, Any]:
    try:
        return poll_qr_login(auth_code)
    except Exception as exc:
        raise HTTPException(500, str(exc))


@app.post("/api/bilibili/logout")
def api_bilibili_logout() -> dict[str, Any]:
    return logout_bilibili()


@app.get("/api/projects/{project_id}/bilibili-draft")
def api_get_bilibili_draft(project_id: str, reset: bool = False) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    return build_bilibili_draft(pdir, reset=reset)


class BilibiliDraftRequest(BaseModel):
    draft: dict[str, Any]


@app.post("/api/projects/{project_id}/bilibili-draft")
def api_save_bilibili_draft(project_id: str, req: BilibiliDraftRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    return save_bilibili_draft(pdir, req.draft)


@app.post("/api/projects/{project_id}/bilibili-cover")
async def api_upload_bilibili_cover(project_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    ext = Path(file.filename or "cover.png").suffix.lower()
    if ext not in (".png", ".jpg", ".jpeg", ".webp"):
        ext = ".png"
    dst = pdir / f"{project_id}_bili_cover{ext}"
    dst.write_bytes(await file.read())
    rel = dst.relative_to(pdir).as_posix()
    info = build_bilibili_draft(pdir)
    draft = info["draft"]
    draft["cover_rel_path"] = rel
    save_bilibili_draft(pdir, draft)
    return {"ok": True, "cover_rel_path": rel}


@app.post("/api/projects/{project_id}/bilibili-publish")
def api_bilibili_publish(project_id: str, req: BilibiliDraftRequest) -> dict[str, Any]:
    pdir = SONGS_ROOT / project_id
    if not pdir.is_dir():
        raise HTTPException(404, "项目不存在")
    save_bilibili_draft(pdir, req.draft)
    status = get_login_status()
    if not status.get("biliup_ready"):
        raise HTTPException(400, "未找到 biliup.exe，请先检查 bin/biliup.exe")
    if not status.get("logged_in"):
        raise HTTPException(401, "尚未登录 B站，请先扫码登录")
    selected = req.draft.get("selected_videos") or []
    if not selected:
        raise HTTPException(400, "请先在「导出材料」中渲染视频并至少勾选一个成品视频")
    tid = create_task("bilibili", project_id, f"投稿到 B站：{req.draft.get('title') or project_id}")
    cmd = [
        str(VENV_PYTHON),
        str(WEB_DIR / "task_runner.py"),
        "bilibili",
        "--project-id", project_id,
    ]
    run_subprocess_task(tid, cmd)
    return {"task_id": tid}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8765, log_level="info")
