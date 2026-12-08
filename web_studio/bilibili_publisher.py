"""Bilibili TV QR login, clean NicoKara draft auto-generation, and biliup-rs upload runner."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from engine_bridge import STUDIO_ROOT, find_project_files, load_studio_config, save_studio_config

COOKIES_PATH = STUDIO_ROOT / "bilibili_cookies.json"

# Official Bilibili TV login appkey/appsec (same endpoint & cookie schema used by biliup-rs)
_TV_APPKEY = "4409e2ce8ffd12b8"
_TV_APPSEC = "59b43e04ad6965f34319062b478f83dd"
_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

BILIBILI_MUSIC_PARTITIONS: list[dict[str, Any]] = [
    {"tid": 193, "name": "音乐 · MV"},
    {"tid": 130, "name": "音乐 · 音乐综合"},
    {"tid": 30, "name": "音乐 · VOCALOID·UTAU"},
    {"tid": 28, "name": "音乐 · 原创音乐"},
    {"tid": 31, "name": "音乐 · 翻唱"},
    {"tid": 59, "name": "音乐 · 演奏"},
    {"tid": 29, "name": "音乐 · 音乐现场"},
    {"tid": 194, "name": "音乐 · 电音"},
]


def find_biliup_exe() -> Path | None:
    """Locate local biliup.exe (biliup-rs) under <STUDIO_ROOT>/bin or system PATH."""
    candidates = [
        STUDIO_ROOT / "bin" / "biliup.exe",
        *sorted((STUDIO_ROOT / "bin").glob("biliup*/biliup.exe"), reverse=True),
    ]
    for p in candidates:
        if p.is_file():
            return p
    found = shutil.which("biliup")
    return Path(found) if found else None


def _tv_sign(params: dict[str, str]) -> bytes:
    items = sorted(params.items())
    query = urllib.parse.urlencode(items)
    sign = hashlib.md5((query + _TV_APPSEC).encode("utf-8")).hexdigest()
    return f"{query}&sign={sign}".encode("utf-8")


def _http_post_form(url: str, body: bytes, timeout: int = 15) -> dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=body,
        headers={"User-Agent": _UA, "Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def _read_cookie_header() -> str:
    if not COOKIES_PATH.is_file():
        return ""
    try:
        data = json.loads(COOKIES_PATH.read_text(encoding="utf-8"))
        cookies = (data.get("cookie_info") or {}).get("cookies") or []
        pairs = [f"{c['name']}={c['value']}" for c in cookies if c.get("name") and c.get("value")]
        return "; ".join(pairs)
    except Exception:
        return ""


def get_login_status() -> dict[str, Any]:
    """Check biliup.exe availability and verify current Bilibili cookie session."""
    exe = find_biliup_exe()
    base: dict[str, Any] = {
        "biliup_ready": bool(exe),
        "biliup_path": str(exe) if exe else "",
        "logged_in": False,
        "uname": "",
        "mid": 0,
        "face": "",
        "level": 0,
        "cookies_path": str(COOKIES_PATH),
    }
    cookie_hdr = _read_cookie_header()
    if not cookie_hdr:
        return base

    try:
        req = urllib.request.Request(
            "https://api.bilibili.com/x/web-interface/nav",
            headers={"User-Agent": _UA, "Cookie": cookie_hdr, "Referer": "https://www.bilibili.com/"},
        )
        with urllib.request.urlopen(req, timeout=10) as resp:
            res = json.loads(resp.read().decode("utf-8", errors="replace"))
        data = res.get("data") or {}
        if res.get("code") == 0 and data.get("isLogin"):
            base.update(
                {
                    "logged_in": True,
                    "uname": str(data.get("uname") or ""),
                    "mid": int(data.get("mid") or 0),
                    "face": str(data.get("face") or ""),
                    "level": int((data.get("level_info") or {}).get("current_level") or 0),
                }
            )
    except Exception:
        pass
    return base


def generate_qr_login() -> dict[str, Any]:
    """Generate Bilibili TV QR login auth_code + crisp base64 PNG data URL."""
    body = _tv_sign({"appkey": _TV_APPKEY, "local_id": "0", "ts": str(int(time.time()))})
    res = _http_post_form("https://passport.bilibili.com/x/passport-tv-login/qrcode/auth_code", body)
    if res.get("code") != 0:
        raise RuntimeError(f"获取 B站登录二维码失败: {res.get('message') or res}")
    data = res.get("data") or {}
    url = str(data.get("url") or "")
    auth_code = str(data.get("auth_code") or "")
    if not url or not auth_code:
        raise RuntimeError("B站二维码返回数据不完整")

    import qrcode

    qr = qrcode.QRCode(version=1, box_size=8, border=2)
    qr.add_data(url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "auth_code": auth_code,
        "url": url,
        "qr_data_url": f"data:image/png;base64,{b64}",
    }


def poll_qr_login(auth_code: str) -> dict[str, Any]:
    """Poll Bilibili TV QR login status; save biliup-rs compatible cookies.json upon confirmation."""
    body = _tv_sign(
        {
            "appkey": _TV_APPKEY,
            "auth_code": auth_code.strip(),
            "local_id": "0",
            "ts": str(int(time.time())),
        }
    )
    res = _http_post_form("https://passport.bilibili.com/x/passport-tv-login/qrcode/poll", body)
    code = int(res.get("code", -1))
    if code == 86039:
        return {"status": "waiting", "message": "请使用手机 B站 App 扫描二维码"}
    if code == 86090:
        return {"status": "scanned", "message": "已扫码，请在手机上点击「确认登录」"}
    if code == 86038:
        return {"status": "expired", "message": "二维码已过期，请重新生成"}
    if code != 0:
        return {"status": "error", "message": f"登录返回错误 ({code}): {res.get('message', '')}"}

    data = res.get("data") or {}
    # Save exact biliup-rs cookies.json schema
    cookie_payload = {
        "cookie_info": data.get("cookie_info") or {},
        "sso": data.get("sso") or [],
        "token_info": data.get("token_info") or {},
        "platform": "BiliTV",
    }
    COOKIES_PATH.parent.mkdir(parents=True, exist_ok=True)
    COOKIES_PATH.write_text(json.dumps(cookie_payload, ensure_ascii=False, indent=2), encoding="utf-8")
    status_info = get_login_status()
    return {
        "status": "confirmed",
        "message": f"登录成功！欢迎 {status_info.get('uname') or 'B站用户'}",
        "account": status_info,
    }


def logout_bilibili() -> dict[str, Any]:
    if COOKIES_PATH.is_file():
        COOKIES_PATH.unlink()
    return {"ok": True}


def _extract_creators(credits_text: str) -> list[str]:
    """Extract composer/arranger names from Japanese/Chinese credit strings."""
    if not credits_text:
        return []
    names: list[str] = []
    # Prefer 作曲/編曲/作詞・作曲・編曲 fields
    for seg in re.split(r"[\n/｜|]+", credits_text):
        seg = seg.strip()
        if not seg:
            continue
        m = re.search(r"(?:作曲|編曲|编曲|Music|Composer|Arranger)[^:：]*[:：]\s*(.+)$", seg, re.IGNORECASE)
        if m:
            raw_val = re.sub(r"[（(][^）)]*[）)]", "", m.group(1)).strip()
            for item in re.split(r"[,、，&＆]+", raw_val):
                item = item.strip()
                if item and item not in names:
                    names.append(item)
    return names


def _list_output_videos(project_dir: Path) -> list[dict[str, Any]]:
    out_dir = project_dir / "output"
    vids: list[dict[str, Any]] = []
    if out_dir.is_dir():
        for p in sorted(out_dir.iterdir()):
            if p.is_file() and p.suffix.lower() in (".mkv", ".mp4", ".mov"):
                # Skip transparent ProRes MOV by default from Bilibili upload candidates
                if "透明" in p.name or p.suffix.lower() == ".mov":
                    continue
                rel = p.relative_to(project_dir).as_posix()
                # Infer clean part title from bracket tag e.g. [off vocal]
                m = re.search(r"\[([^\]]+)\]", p.stem)
                part_title = m.group(1).strip() if m else p.stem
                vids.append(
                    {
                        "rel_path": rel,
                        "name": p.name,
                        "part_title": part_title,
                        "size_mb": round(p.stat().st_size / (1024 * 1024), 2),
                    }
                )
    # Sort preferred order: off vocal -> off vocal 含和声 -> on vocal
    def _rank(v: dict[str, Any]) -> int:
        pt = v["part_title"].lower()
        if pt == "off vocal":
            return 0
        if "和声" in pt or "harmony" in pt:
            return 1
        if pt == "on vocal":
            return 2
        return 3

    vids.sort(key=_rank)
    return vids


def _pick_default_cover(project_dir: Path, cfg: dict[str, Any]) -> str:
    """Choose clean 16:9 cover with NO custom 'ニコカラ' text overlay."""
    files = find_project_files(project_dir)
    use_video = cfg.get("cover", {}).get("mode") == "video"
    # For MV songs, raw 16:9 YouTube thumbnail is cleanest; for jacket songs, composed 16:9 blurred-side bg is cleanest
    order = (
        [files.get("cover_raw"), files.get("bg")]
        if use_video
        else [files.get("bg"), files.get("cover_raw")]
    )
    for p in order:
        if p and p.is_file():
            return p.relative_to(project_dir).as_posix()
    return ""


def build_bilibili_draft(project_dir: Path, reset: bool = False) -> dict[str, Any]:
    """Build or load a clean NicoKara Bilibili upload draft."""
    cfg = load_studio_config(project_dir)
    meta = cfg.get("meta") or {}
    title_song = (meta.get("title") or project_dir.name).strip()
    artist = (meta.get("artist") or "").strip()
    credits = (meta.get("credits") or "").strip()
    creators = _extract_creators(credits)
    singers = [s for s in (cfg.get("singers") or []) if s.get("id") != "all" and s.get("name")]

    # 1. Title: 【ニコカラ】<Song> - <Artist>/<Composer>
    credit_part = artist
    if creators:
        primary_creator = creators[0]
        if primary_creator and primary_creator not in credit_part:
            credit_part = f"{credit_part}/{primary_creator}" if credit_part else primary_creator
    default_title = f"【ニコカラ】{title_song} - {credit_part}" if credit_part else f"【ニコカラ】{title_song}"
    default_title = default_title[:80]

    # 2. Partition: 音乐 -> MV (193) for MV backgrounds, 音乐 -> 音乐综合 (130) for static covers
    default_tid = 193 if (cfg.get("cover") or {}).get("mode") == "video" else 130

    # 3. Tags (clean, <= 10 tags, <= 20 chars each; avoid redundant combined 'A×B' when A and B are already tags)
    singer_names = [str(s["name"]).strip() for s in singers if str(s.get("name") or "").strip()]
    raw_tags: list[str] = ["ニコカラ", "日语", "卡拉OK"]
    artist_already_covered = bool(singer_names) and all(sn in artist for sn in singer_names) and len(singer_names) >= 2
    tag_candidates: list[str] = [title_song]
    if not artist_already_covered:
        tag_candidates.append(artist)
    tag_candidates.extend(creators)
    tag_candidates.extend(singer_names)
    for t in tag_candidates:
        t = (t or "").strip()
        if t and len(t) <= 20 and t not in raw_tags:
            raw_tags.append(t)
    default_tags = raw_tags[:10]

    # 4. Description: clean official staff/credits only (zero clickbait / 求三连 boilerplate)
    desc_lines: list[str] = [title_song]
    if artist:
        if singer_names and not all(sn in artist for sn in singer_names):
            member_str = "、".join(singer_names)
            desc_lines.append(f"歌：{artist}（{member_str}）")
        else:
            desc_lines.append(f"歌：{artist}")
    if credits:
        desc_lines.append(credits)
    default_desc = "\n".join(desc_lines)

    # 5. Videos (default single-P off-vocal, user can tick multiple for multi-P)
    available_videos = _list_output_videos(project_dir)
    default_selected = [available_videos[0]["rel_path"]] if available_videos else []

    default_cover = _pick_default_cover(project_dir, cfg)

    defaults: dict[str, Any] = {
        "title": default_title,
        "title_prefix_self_use": False,
        "tid": default_tid,
        "copyright": 1,  # 1=自制, 2=转载
        "source": "",
        "no_reprint": 1,  # 1=未经作者授权禁止转载
        "hires": 1,  # 1=开启 Hi-Res 无损音质
        "tags": default_tags,
        "desc": default_desc,
        "dynamic": "",
        "cover_rel_path": default_cover,
        "selected_videos": default_selected,
        "part_titles": {v["rel_path"]: v["part_title"] for v in available_videos},
        "dtime": 0,
        "last_published": None,
    }

    saved = cfg.get("bilibili") if (not reset and isinstance(cfg.get("bilibili"), dict)) else {}
    merged = dict(defaults)
    for k, v in saved.items():
        if v is not None:
            merged[k] = v

    # Ensure selected_videos only references files that actually exist now
    avail_set = {v["rel_path"] for v in available_videos}
    valid_sel = [p for p in (merged.get("selected_videos") or []) if p in avail_set]
    if not valid_sel and available_videos:
        valid_sel = [available_videos[0]["rel_path"]]
    merged["selected_videos"] = valid_sel

    # Merge any new output videos into part_titles map
    pt_map = dict(defaults["part_titles"])
    if isinstance(merged.get("part_titles"), dict):
        pt_map.update(merged["part_titles"])
    merged["part_titles"] = pt_map

    # Ensure cover still exists
    cov = merged.get("cover_rel_path") or ""
    if not cov or not (project_dir / cov).is_file():
        merged["cover_rel_path"] = default_cover

    return {
        "draft": merged,
        "available_videos": available_videos,
        "partitions": BILIBILI_MUSIC_PARTITIONS,
    }


def save_bilibili_draft(project_dir: Path, draft: dict[str, Any]) -> dict[str, Any]:
    cfg = load_studio_config(project_dir)
    cfg["bilibili"] = draft
    save_studio_config(project_dir, cfg)
    return {"ok": True, "draft": draft}


def run_bilibili_publish(
    project_dir: Path,
    draft: dict[str, Any],
    on_progress: Any = None,
) -> dict[str, Any]:
    """Execute real Bilibili upload via biliup.exe with live log streaming."""
    def _emit(pct: int, msg: str) -> None:
        if on_progress:
            on_progress(pct, msg)

    exe = find_biliup_exe()
    if not exe:
        raise RuntimeError("未找到 biliup.exe（请检查 <STUDIO_ROOT>/bin/biliup.exe）")
    if not COOKIES_PATH.is_file():
        raise RuntimeError("尚未登录 B站，请先在「B站投稿」页扫码登录")

    selected = [str(p) for p in (draft.get("selected_videos") or []) if p]
    if not selected:
        raise RuntimeError("请至少勾选一个已导出的成品视频（如 [off vocal].mkv）")

    title = str(draft.get("title") or "").strip()
    if not title:
        raise RuntimeError("投稿标题不能为空")

    part_titles = draft.get("part_titles") or {}
    stage_dir = project_dir / ".bili_stage"
    if stage_dir.exists():
        shutil.rmtree(stage_dir, ignore_errors=True)
    stage_dir.mkdir(parents=True, exist_ok=True)

    staged_files: list[Path] = []
    try:
        _emit(8, f"准备上传 {len(selected)} 个视频分P...")
        for idx, rel in enumerate(selected):
            src = (project_dir / rel).resolve()
            if not src.is_file():
                raise RuntimeError(f"视频文件不存在: {rel}")
            raw_pt = str(part_titles.get(rel) or src.stem).strip()
            safe_pt = re.sub(r'[<>:"/\\|?*]+', "_", raw_pt) or f"P{idx + 1}"
            dst = stage_dir / f"{safe_pt}{src.suffix}"
            if dst.exists():
                dst = stage_dir / f"{idx + 1}_{safe_pt}{src.suffix}"
            try:
                os.link(src, dst)
            except OSError:
                shutil.copy2(src, dst)
            staged_files.append(dst)

        tags = [str(t).strip() for t in (draft.get("tags") or []) if str(t).strip()][:10]
        if not tags:
            tags = ["ニコカラ", "日语"]

        cmd: list[str] = [
            str(exe),
            "-u", str(COOKIES_PATH),
            "upload",
            "--copyright", str(int(draft.get("copyright", 1))),
            "--tid", str(int(draft.get("tid", 193))),
            "--title", title[:80],
            "--desc", str(draft.get("desc") or "")[:2000],
            "--tag", ",".join(tags),
            "--hires", "1" if draft.get("hires", 1) else "0",
            "--no-reprint", "1" if draft.get("no_reprint", 1) else "0",
        ]

        source = str(draft.get("source") or "").strip()
        if int(draft.get("copyright", 1)) == 2 and source:
            cmd.extend(["--source", source])

        dynamic = str(draft.get("dynamic") or "").strip()
        if dynamic:
            cmd.extend(["--dynamic", dynamic])

        cov_rel = str(draft.get("cover_rel_path") or "").strip()
        if cov_rel:
            cov_path = (project_dir / cov_rel).resolve()
            if cov_path.is_file():
                cmd.extend(["--cover", str(cov_path)])

        dtime = int(draft.get("dtime") or 0)
        if dtime > int(time.time()) + 14400:
            cmd.extend(["--dtime", str(dtime)])

        cmd.extend(str(p) for p in staged_files)

        _emit(18, "正在连接 B站并上传视频分片（支持断点与高并发直传）...")
        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            cwd=str(STUDIO_ROOT),
        )
        all_lines: list[str] = []
        bvid = ""
        aid = ""
        pct = 20
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            all_lines.append(line)
            m_bv = re.search(r"\b(BV[0-9A-Za-z]{10})\b", line)
            if m_bv:
                bvid = m_bv.group(1)
            m_aid = re.search(r"aid[\"']?\s*[:=]\s*(\d+)", line)
            if m_aid:
                aid = m_aid.group(1)
            if "%" in line:
                m_pct = re.search(r"(\d+(?:\.\d+)?)\s*%", line)
                if m_pct:
                    pct = min(92, max(20, int(20 + float(m_pct.group(1)) * 0.72)))
            _emit(pct, line)

        rc = proc.wait()
        if rc != 0:
            tail = "\n".join(all_lines[-8:])
            raise RuntimeError(f"biliup 投稿失败 (exit {rc}): {tail}")

        url = f"https://www.bilibili.com/video/{bvid}" if bvid else "https://member.bilibili.com/platform/upload-manager/article"
        pub_record = {
            "bvid": bvid,
            "aid": aid,
            "url": url,
            "title": title,
            "published_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        # Persist last_published into studio_config.json
        cfg = load_studio_config(project_dir)
        bili_cfg = dict(draft)
        bili_cfg["last_published"] = pub_record
        cfg["bilibili"] = bili_cfg
        save_studio_config(project_dir, cfg)

        _emit(100, f"投稿成功！{bvid or ''} {url}".strip())
        return pub_record
    finally:
        shutil.rmtree(stage_dir, ignore_errors=True)
