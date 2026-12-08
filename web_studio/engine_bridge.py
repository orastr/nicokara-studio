"""Core backend bridge connecting NicoKara Web Studio to karaoke-studio & StrangeUtaGame."""

from __future__ import annotations

import copy
import json
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

STUDIO_ROOT = Path(
    os.environ.get("KARAOKE_STUDIO_ROOT") or Path(__file__).resolve().parent.parent
).resolve()
REPO = STUDIO_ROOT / "repo"
APP_DIR = STUDIO_ROOT / "app" / "Lin-K Lyrics"
SONGS_ROOT = STUDIO_ROOT / "songs"
AI_PYTHON = STUDIO_ROOT / "ai_venv" / "Scripts" / "python.exe"
VENV_PYTHON = REPO / ".venv" / "Scripts" / "python.exe"
if not VENV_PYTHON.is_file():
    VENV_PYTHON = Path(sys.executable)
if not AI_PYTHON.is_file():
    AI_PYTHON = VENV_PYTHON
SEP_MODELS_DIR = STUDIO_ROOT / "ai_models" / "audio_separator"
ALIGN_MODELS_DIR = STUDIO_ROOT / "ai_models" / "ai_timing"
AI_CACHE_DIR = STUDIO_ROOT / "ai_models" / "cache"

for _p in (
    str(REPO),
    str(REPO / "krok_helper" / "lyrics_timing" / "src"),
    str(REPO / "StrangeUtaGame"),
):
    if Path(_p).is_dir() and _p not in sys.path:
        sys.path.insert(0, _p)

_native_exe = APP_DIR / "krok_subtitle_renderer.exe"
_skia_exe = APP_DIR / "krok_skia_subtitle_renderer.exe"
if _native_exe.is_file():
    os.environ.setdefault("KROK_SUBTITLE_NATIVE_RENDERER", str(_native_exe))
if _skia_exe.is_file():
    os.environ.setdefault("KROK_SUBTITLE_SKIA_RENDERER", str(_skia_exe))

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter

from krok_helper import lyrics as krok_lyrics
from krok_helper.subtitle_render.domain.background import BackgroundSource
from krok_helper.subtitle_render.domain.models import (
    KaraokeColors,
    Style,
    SubtitleStyleScheme,
    TitleOverlay,
    style_to_dict,
)
from krok_helper.subtitle_render.domain.paint import KaraokeColorState, PaintFill
from krok_helper.subtitle_render.project.store import project_payload, save_render_project

STYLE_PRESETS: dict[str, dict[str, Any]] = {
    "crimson_ep": {
        "name": "复古朱红（名取さな EP 风）",
        "before_text": "#FAF6EC",
        "before_stroke": "#4D1515",
        "before_stroke2": "#1A0A0A",
        "after_text": "#E62E2E",
        "after_grad_enabled": True,
        "after_grad_start": "#FF5252",
        "after_grad_end": "#C91818",
        "after_stroke": "#FFFFFF",
        "after_stroke2": "#4A0E0E",
        "after_glow": "#FF3B3B",
        "lit_fill": "#E62E2E",
        "lit_stroke": "#FAF6EC",
        "title_color": "#FAF6EC",
        "credits_color": "#F5D3D3",
        "bg_tint": "#16100F",
    },
    "nicokara_classic": {
        "name": "经典蓝白 NicoKara",
        "before_text": "#FFFFFF",
        "before_stroke": "#1C2E4A",
        "before_stroke2": "#0A111D",
        "after_text": "#2B8CFF",
        "after_grad_enabled": True,
        "after_grad_start": "#66C7FF",
        "after_grad_end": "#165DFF",
        "after_stroke": "#FFFFFF",
        "after_stroke2": "#0E2A5C",
        "after_glow": "#3BA6FF",
        "lit_fill": "#2B8CFF",
        "lit_stroke": "#FFFFFF",
        "title_color": "#FFFFFF",
        "credits_color": "#C7E0FF",
        "bg_tint": "#0D1524",
    },
    "vocaloid_neon": {
        "name": "霓虹紫粉（Vocaloid）",
        "before_text": "#F8F4FF",
        "before_stroke": "#3A185C",
        "before_stroke2": "#140824",
        "after_text": "#FF4FA3",
        "after_grad_enabled": True,
        "after_grad_start": "#FF80C8",
        "after_grad_end": "#A855F7",
        "after_stroke": "#FFFFFF",
        "after_stroke2": "#3B0764",
        "after_glow": "#EC4899",
        "lit_fill": "#FF4FA3",
        "lit_stroke": "#FFFFFF",
        "title_color": "#FDF4FF",
        "credits_color": "#F5D0FE",
        "bg_tint": "#140B21",
    },
    "mint_breeze": {
        "name": "清新薄荷绿",
        "before_text": "#F4FFF9",
        "before_stroke": "#114232",
        "before_stroke2": "#061F17",
        "after_text": "#10B981",
        "after_grad_enabled": True,
        "after_grad_start": "#5EEAD4",
        "after_grad_end": "#059669",
        "after_stroke": "#FFFFFF",
        "after_stroke2": "#064E3B",
        "after_glow": "#34D399",
        "lit_fill": "#10B981",
        "lit_stroke": "#FFFFFF",
        "title_color": "#ECFEFF",
        "credits_color": "#A7F3D0",
        "bg_tint": "#091A16",
    },
    "midnight_gold": {
        "name": "深海鎏金",
        "before_text": "#FFFBEB",
        "before_stroke": "#452C0A",
        "before_stroke2": "#1C1104",
        "after_text": "#F59E0B",
        "after_grad_enabled": True,
        "after_grad_start": "#FDE047",
        "after_grad_end": "#D97706",
        "after_stroke": "#FFFFFF",
        "after_stroke2": "#451A03",
        "after_glow": "#FBBF24",
        "lit_fill": "#F59E0B",
        "lit_stroke": "#FFFBEB",
        "title_color": "#FEF3C7",
        "credits_color": "#FDE68A",
        "bg_tint": "#120E08",
    },
}


def default_studio_config(
    title: str = "未命名歌曲",
    artist: str = "",
    credits: str = "",
    duration_ms: int = 240000,
) -> dict[str, Any]:
    p = STYLE_PRESETS["crimson_ep"]
    return {
        "meta": {
            "title": title,
            "artist": artist,
            "credits": credits,
            "source_url": "",
            "duration_ms": duration_ms,
        },
        "cover": {
            "mode": "centered_card",  # centered_card | left_card | full_blur | full_clean | solid | video
            "crop_square": True,
            "card_size": 600,
            "card_y": 54,
            "card_x": 110,
            "border_radius": 14,
            "border_enabled": True,
            "border_color": "#F6F3E4",
            "border_alpha": 120,
            "shadow_enabled": True,
            "bg_blur": 42,
            "bg_brightness": 0.28,
            "bg_saturation": 0.75,
            "vignette_strength": 1.0,
            "bg_tint": p["bg_tint"],
            "solid_color": "#181414",
        },
        "subtitle": {
            "font_family": "Zen Maru Gothic",
            "font_family_latin": "Zen Maru Gothic",
            "font_size_px": 74,
            "font_weight": 700,
            "italic": False,
            "letter_spacing_px": 2,
            "ruby_font_size_px": 32,
            "ruby_gap_px": 4,
            "before_text": p["before_text"],
            "before_stroke": p["before_stroke"],
            "before_stroke2": p["before_stroke2"],
            "after_text": p["after_text"],
            "after_grad_enabled": p["after_grad_enabled"],
            "after_grad_start": p["after_grad_start"],
            "after_grad_end": p["after_grad_end"],
            "after_stroke": p["after_stroke"],
            "after_stroke2": p["after_stroke2"],
            "after_glow": p["after_glow"],
            "stroke_width_px": 10,
            "stroke2_enabled": True,
            "stroke2_width_px": 4,
            "ruby_stroke_width_px": 6,
            "ruby_stroke2_width_px": 2,
            "decoration_after": "glow",  # glow | shadow | none
            "glow_radius_px": 8,
            "line_y_position": "bottom",  # bottom | center | top
            "line_y_margin_px": 54,
            "dual_line_layout": True,
            "line_horizontal_layout": "per_row",  # per_row | asymmetric | center
            "line_gap_px": 64,
            "row1_offset_x": 235,
            "row2_offset_x": -96,
            "karaoke_anim": "utopia",  # utopia | wipe | fade
            "entry_anim": "fade",
            "exit_anim": "fade",
        },
        "signal": {
            "lit_enabled": True,
            "lit_position": "left",  # left | top | custom
            "lit_number": 4,
            "lit_size": 34,
            "lit_tracking": 3,
            "lit_offset_x": -216,
            "lit_offset_y": 60,
            "lit_fill_color": p["lit_fill"],
            "lit_stroke_color": p["lit_stroke"],
            "lit_stroke_width": 4,
            "signals_duration_ms": 3600,
        },
        "singer_avatars": {
            "enabled": False,
            "size": 68,
            "offset_x": 2,
            "offset_y": 24,
            "gap": 8,
        },
        "title_overlay": {
            "enabled": True,
            "show_mode": "whole",  # whole | head | head_tail | none
            "anchor": "top_left",  # top_left | top_right | bottom_left | bottom_right
            "offset_x": 48,
            "offset_y": 44,
            "main_font_size": 34,
            "credits_font_size": 22,
            "title_color": p["title_color"],
            "credits_color": p["credits_color"],
            "show_credits": True,
        },
        "export": {
            "fps": 60,
            "encoder_mode": "nvenc",
            "codec": "h264",
            "crf": 18,
            "preset": "medium",
            "sep_quality": "fast_mdx",  # fast_mdx | hq_roformer
            "align_scope": "lrc_window",  # lrc_window | whole
        },
    }


def slugify_project_id(text: str) -> str:
    cleaned = re.sub(r"[^\w\-]+", "_", text.strip(), flags=re.UNICODE).strip("_")
    if not cleaned or len(cleaned) < 2:
        cleaned = f"song_{int(time.time())}"
    return cleaned[:48]


def probe_media_duration_ms(path: Path) -> int:
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        val = float((res.stdout or "").strip())
        if val > 0:
            return int(round(val * 1000))
    except Exception:
        pass
    return 240000


def find_project_files(project_dir: Path) -> dict[str, Path | None]:
    """Discover canonical files in a song workspace directory."""
    def pick(patterns: list[str], subdir: str = "") -> Path | None:
        base = project_dir / subdir if subdir else project_dir
        if not base.is_dir():
            return None
        for pat in patterns:
            matches = sorted(base.glob(pat))
            if matches:
                return matches[0]
        return None

    return {
        "audio": pick(["*_on_vocal.flac", "on_vocal.*", "*.flac", "*.wav", "*.mp3", "*.m4a"]),
        "video": pick(["*_source.mkv", "*_source.mp4", "source.mkv", "source.mp4"]),
        "cover_raw": pick(["cover_custom.png", "cover_custom.jpg", "*_source.png", "*_source.jpg", "cover.png", "cover.jpg"]),
        "bg": pick(["*_bg.png", "bg.png"]),
        "line_lrc": pick(["*_line.lrc", "lyrics.lrc"]),
        "pre_ai_sug": pick(["*_pre_ai.sug", "pre_ai.sug"]),
        "timed_sug": pick(["*_timed.sug", "timed.sug"]),
        "yurika": pick(["*.yurika"]),
        "vocals": pick(["*_vocals.flac", "vocals.flac"], "stems"),
        "lead_vocal": pick(["*_lead_vocal.flac", "lead_vocal.flac"], "stems"),
        "instrumental": pick(["*_instrumental.flac", "instrumental.flac"], "stems"),
        "harmony_inst": pick(["*_harmony_inst.flac", "harmony_inst.flac"], "stems"),
    }


def load_studio_config(project_dir: Path) -> dict[str, Any]:
    cfg_path = project_dir / "studio_config.json"
    if cfg_path.is_file():
        saved = json.loads(cfg_path.read_text(encoding="utf-8"))
        base = default_studio_config()
        # Deep merge to keep newly added default keys
        for section, vals in saved.items():
            if isinstance(vals, dict) and isinstance(base.get(section), dict):
                base[section].update(vals)
            else:
                base[section] = vals
        return base

    # Auto-bootstrap config for pre-existing song folders
    files = find_project_files(project_dir)
    title = project_dir.name
    artist = ""
    credits = ""
    dur = probe_media_duration_ms(files["audio"]) if files["audio"] else 240000
    cfg = default_studio_config(title=title, artist=artist, credits=credits, duration_ms=dur)
    save_studio_config(project_dir, cfg)
    return cfg


def save_studio_config(project_dir: Path, cfg: dict[str, Any]) -> Path:
    project_dir.mkdir(parents=True, exist_ok=True)
    cfg_path = project_dir / "studio_config.json"
    cfg_path.write_text(json.dumps(cfg, ensure_ascii=False, indent=2), encoding="utf-8")
    return cfg_path


def _hex_to_rgb(hex_color: str, fallback: tuple[int, int, int] = (22, 16, 15)) -> tuple[int, int, int]:
    h = (hex_color or "").strip().lstrip("#")
    if len(h) == 6:
        try:
            return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16))
        except ValueError:
            pass
    return fallback


def render_background_image(project_dir: Path, cfg: dict[str, Any]) -> Path:
    """Compose 1920x1080 background image according to cover editor settings."""
    files = find_project_files(project_dir)
    cover_cfg = cfg["cover"]
    mode = cover_cfg.get("mode", "centered_card")
    out_bg = files["bg"] or (project_dir / f"{project_dir.name}_bg.png")

    W, H = 1920, 1080
    solid_rgb = _hex_to_rgb(cover_cfg.get("solid_color", "#181414"), (24, 20, 20))
    tint_rgb = _hex_to_rgb(cover_cfg.get("bg_tint", "#16100F"), (22, 16, 15))

    cover_path = files["cover_raw"]
    if mode == "solid" or cover_path is None or not cover_path.is_file():
        img = Image.new("RGB", (W, H), solid_rgb)
        img.save(out_bg, quality=95)
        return out_bg

    src = Image.open(cover_path).convert("RGBA")
    w, h = src.size
    if cover_cfg.get("crop_square", True) and w != h:
        side = min(w, h)
        left = (w - side) // 2
        top = (h - side) // 2
        cover = src.crop((left, top, left + side, top + side))
    else:
        cover = src

    # Build base canvas
    if mode == "full_clean":
        scale = max(W / cover.width, H / cover.height)
        nw, nh = int(round(cover.width * scale)), int(round(cover.height * scale))
        bg = cover.resize((nw, nh), Image.Resampling.LANCZOS)
        bg = bg.crop(((nw - W) // 2, (nh - H) // 2, (nw - W) // 2 + W, (nh - H) // 2 + H))
        bg = ImageEnhance.Brightness(bg).enhance(float(cover_cfg.get("bg_brightness", 0.7)))
    else:
        scale = max(W / cover.width, H / cover.height)
        nw, nh = int(round(cover.width * scale)), int(round(cover.height * scale))
        bg = cover.resize((nw, nh), Image.Resampling.LANCZOS)
        bg = bg.crop(((nw - W) // 2, (nh - H) // 2, (nw - W) // 2 + W, (nh - H) // 2 + H))
        blur = max(0, int(cover_cfg.get("bg_blur", 42)))
        if blur > 0:
            bg = bg.filter(ImageFilter.GaussianBlur(radius=blur))
        bg = ImageEnhance.Brightness(bg).enhance(max(0.05, float(cover_cfg.get("bg_brightness", 0.28))))
        bg = ImageEnhance.Color(bg).enhance(max(0.0, float(cover_cfg.get("bg_saturation", 0.75))))

    # Bottom gradient vignette for subtitle contrast
    vig = max(0.0, min(2.0, float(cover_cfg.get("vignette_strength", 1.0))))
    if vig > 0:
        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        draw = ImageDraw.Draw(overlay)
        for y in range(H):
            t = max(0.0, (y - H * 0.45) / (H * 0.55))
            alpha = min(230, int((35 + 145 * (t ** 1.4)) * vig))
            draw.line([(0, y), (W, y)], fill=(tint_rgb[0], tint_rgb[1], tint_rgb[2], alpha))
        bg = Image.alpha_composite(bg, overlay)

    # Place crisp album art card for card modes
    if mode in ("centered_card", "left_card"):
        card_size = max(240, min(920, int(cover_cfg.get("card_size", 600))))
        if cover.width == cover.height:
            cw, ch = card_size, card_size
        else:
            ratio = cover.width / cover.height
            if ratio >= 1.0:
                cw = card_size
                ch = max(120, int(round(card_size / ratio)))
            else:
                ch = card_size
                cw = max(120, int(round(card_size * ratio)))
        card_img = cover.resize((cw, ch), Image.Resampling.LANCZOS)
        radius = max(0, min(120, int(cover_cfg.get("border_radius", 14))))
        cx = (W - cw) // 2 if mode == "centered_card" else int(cover_cfg.get("card_x", 110))
        cy = int(cover_cfg.get("card_y", 54))

        if cover_cfg.get("shadow_enabled", True):
            pad = 36
            shadow = Image.new("RGBA", (cw + pad * 2, ch + pad * 2), (0, 0, 0, 0))
            ImageDraw.Draw(shadow).rounded_rectangle(
                [pad, pad + 8, pad + cw, pad + ch + 8],
                radius=radius + 2,
                fill=(0, 0, 0, 160),
            )
            shadow = shadow.filter(ImageFilter.GaussianBlur(radius=22))
            bg.alpha_composite(shadow, (cx - pad, cy - pad))

        mask = Image.new("L", (cw, ch), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, cw - 1, ch - 1], radius=radius, fill=255)
        card_rounded = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
        card_rounded.paste(card_img, (0, 0), mask)
        bg.alpha_composite(card_rounded, (cx, cy))

        if cover_cfg.get("border_enabled", True):
            brgb = _hex_to_rgb(cover_cfg.get("border_color", "#F6F3E4"), (246, 243, 228))
            balpha = max(0, min(255, int(cover_cfg.get("border_alpha", 120))))
            ImageDraw.Draw(bg).rounded_rectangle(
                [cx, cy, cx + cw - 1, cy + ch - 1],
                radius=radius,
                outline=(brgb[0], brgb[1], brgb[2], balpha),
                width=2,
            )

    bg.convert("RGB").save(out_bg, quality=95)
    return out_bg


SINGERS_ASSET_ROOT = STUDIO_ROOT / "assets" / "singers"


def load_singer_registry() -> dict[str, Any]:
    reg_path = SINGERS_ASSET_ROOT / "registry.json"
    if reg_path.is_file():
        try:
            data = json.loads(reg_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {"singers": []}


def save_singer_registry(data: dict[str, Any]) -> None:
    SINGERS_ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    reg_path = SINGERS_ASSET_ROOT / "registry.json"
    reg_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def register_singer_asset(
    singer_id: str,
    name: str,
    color: str,
    avatar_src_path: Path | None = None,
    short: str = "",
) -> dict[str, Any]:
    """Save/update a singer entry + circular PNG avatar into the global reusable asset library."""
    SINGERS_ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    reg = load_singer_registry()
    entries: list[dict[str, Any]] = list(reg.get("singers") or [])
    safe_key = slugify_project_id(singer_id or name)
    avatar_name = f"{safe_key}.png"
    if avatar_src_path and avatar_src_path.is_file():
        dst = SINGERS_ASSET_ROOT / avatar_name
        if avatar_src_path.resolve() != dst.resolve():
            shutil.copy2(avatar_src_path, dst)
    entry = {
        "id": singer_id or safe_key,
        "name": name.strip(),
        "short": (short or name[:4]).strip(),
        "color": (color or "#FFFFFF").upper(),
        "avatar_file": avatar_name if (SINGERS_ASSET_ROOT / avatar_name).is_file() else "",
    }
    updated = False
    for i, item in enumerate(entries):
        if item.get("name") == entry["name"] or item.get("id") == entry["id"]:
            if not entry["avatar_file"] and item.get("avatar_file"):
                entry["avatar_file"] = item["avatar_file"]
            entries[i] = entry
            updated = True
            break
    if not updated:
        entries.append(entry)
    reg["singers"] = entries
    save_singer_registry(reg)
    return entry


def find_registered_singer(name: str = "", color: str = "") -> dict[str, Any] | None:
    """Match a singer from the global asset library by exact name or close color hex."""
    reg = load_singer_registry()
    entries: list[dict[str, Any]] = list(reg.get("singers") or [])
    nm = (name or "").strip()
    if nm:
        for item in entries:
            if item.get("name") == nm or item.get("id") == nm or item.get("short") == nm:
                return item
    col = (color or "").strip().upper().lstrip("#")
    if len(col) == 6:
        r1, g1, b1 = int(col[0:2], 16), int(col[2:4], 16), int(col[4:6], 16)
        best, best_d = None, 48.0
        for item in entries:
            c2 = str(item.get("color") or "").lstrip("#")
            if len(c2) == 6:
                r2, g2, b2 = int(c2[0:2], 16), int(c2[2:4], 16), int(c2[4:6], 16)
                d = ((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2) ** 0.5
                if d < best_d:
                    best, best_d = item, d
        return best
    return None


def create_circular_avatar_png(
    src_bytes: bytes,
    out_path: Path,
    ring_hex: str = "#FFFFFF",
    size: int = 256,
    zoom: float = 1.0,
    offset_x: float = 0.0,
    offset_y: float = 0.0,
) -> Path:
    """Crop any uploaded image into a crisp 4x-supersampled circular PNG with white outer + theme inner ring."""
    import io

    im = Image.open(io.BytesIO(src_bytes)).convert("RGBA")
    w, h = im.size
    zoom = max(1.0, min(3.0, float(zoom)))
    side = max(16, int(round(min(w, h) / zoom)))
    cx = int(round(w * (0.5 + max(-0.4, min(0.4, float(offset_x))))))
    cy = int(round(h * (0.5 + max(-0.4, min(0.4, float(offset_y))))))
    x0 = max(0, min(w - side, cx - side // 2))
    y0 = max(0, min(h - side, cy - side // 2))
    crop = im.crop((x0, y0, x0 + side, y0 + side)).resize((size, size), Image.Resampling.LANCZOS)

    ss = size * 4
    mask = Image.new("L", (ss, ss), 0)
    mdraw = ImageDraw.Draw(mask)
    pad = int(ss * 0.045)
    mdraw.ellipse((pad, pad, ss - pad, ss - pad), fill=255)
    mask = mask.resize((size, size), Image.Resampling.LANCZOS)

    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    canvas.paste(crop, (0, 0), mask)

    ring = Image.new("RGBA", (ss, ss), (0, 0, 0, 0))
    rdraw = ImageDraw.Draw(ring)
    hx = (ring_hex or "#FFFFFF").strip().lstrip("#")
    if len(hx) == 6:
        r_col = (int(hx[0:2], 16), int(hx[2:4], 16), int(hx[4:6], 16), 255)
    else:
        r_col = (255, 255, 255, 255)
    rdraw.ellipse(
        (int(ss * 0.012), int(ss * 0.012), int(ss * 0.988), int(ss * 0.988)),
        outline=(255, 255, 255, 255),
        width=int(ss * 0.052),
    )
    rdraw.ellipse(
        (int(ss * 0.056), int(ss * 0.056), int(ss * 0.944), int(ss * 0.944)),
        outline=r_col,
        width=int(ss * 0.032),
    )
    ring = ring.resize((size, size), Image.Resampling.LANCZOS)

    canvas = Image.alpha_composite(canvas, ring)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, "PNG")
    return out_path


def build_singer_avatar_spec(project_dir: Path, cfg: dict[str, Any]) -> dict[str, Any] | None:
    """Resolve optional per-singer circular chibi avatar PNGs for rendering below lyric lines."""
    av_cfg = cfg.get("singer_avatars") or {}
    if not av_cfg.get("enabled", False):
        return None
    avatars: dict[str, str] = {}
    all_roles: list[str] = []
    for s in cfg.get("singers") or []:
        sid = str(s.get("id") or "")
        name = str(s.get("name") or "").strip()
        if not name or sid == "all" or name == "全員":
            continue
        raw_av = str(s.get("avatar") or "").strip()
        cand = (project_dir / raw_av) if raw_av and not Path(raw_av).is_absolute() else (Path(raw_av) if raw_av else (project_dir / "avatars" / f"{sid}.png"))
        if cand.is_file():
            avatars[name] = str(cand)
            all_roles.append(name)
    if not avatars:
        return None
    return {
        "enabled": True,
        "size": int(av_cfg.get("size", 50)),
        "offset_x": int(av_cfg.get("offset_x", 2)),
        "offset_y": int(av_cfg.get("offset_y", 14)),
        "gap": int(av_cfg.get("gap", 6)),
        "avatars": avatars,
        "all_roles": all_roles,
    }


def build_style_from_config(cfg: dict[str, Any]) -> Style:
    """Convert studio_config.json dict into a karaoke-studio Style instance."""
    meta = cfg["meta"]
    sub = cfg["subtitle"]
    sig = cfg["signal"]
    tcfg = cfg["title_overlay"]

    before_state = KaraokeColorState(
        text=PaintFill(mode="solid", color=sub["before_text"]),
        stroke=PaintFill(mode="solid", color=sub["before_stroke"]),
        stroke2=PaintFill(mode="solid", color=sub["before_stroke2"]),
        shadow=PaintFill(mode="solid", color="#000000"),
        glow=PaintFill(mode="solid", color=sub["before_stroke"]),
    )
    if sub.get("after_grad_enabled", True):
        after_fill = PaintFill(
            mode="gradient_vertical",
            color=sub["after_text"],
            start_color=sub["after_grad_start"],
            end_color=sub["after_grad_end"],
        )
    else:
        after_fill = PaintFill(mode="solid", color=sub["after_text"])
    after_state = KaraokeColorState(
        text=after_fill,
        stroke=PaintFill(mode="solid", color=sub["after_stroke"]),
        stroke2=PaintFill(mode="solid", color=sub["after_stroke2"]),
        shadow=PaintFill(mode="solid", color="#000000"),
        glow=PaintFill(mode="solid", color=sub["after_glow"]),
    )
    karaoke_colors = KaraokeColors(before=before_state, after=after_state)

    # Compute lead-in dots offset cleanly from position preset or custom values
    lit_pos = sig.get("lit_position", "left")
    lit_num = max(1, min(8, int(sig.get("lit_number", 4))))
    lit_size = max(12, min(64, int(sig.get("lit_size", 26))))
    lit_tracking = max(0, min(32, int(sig.get("lit_tracking", 4))))
    font_size = max(32, min(140, int(sub.get("font_size_px", 74))))
    if lit_pos == "left":
        group_w = (lit_num - 1) * (lit_size * 1.5 + lit_tracking) + lit_size
        lit_ox = -int(round(group_w + 28))
        lit_oy = int(round(font_size * 0.76))
    elif lit_pos == "top":
        lit_ox = 0
        lit_oy = -int(round(int(sub.get("ruby_font_size_px", 32)) + 16))
    else:
        lit_ox = int(sig.get("lit_offset_x", -182))
        lit_oy = int(sig.get("lit_offset_y", 56))

    # Build title overlays
    title_overlays: list[TitleOverlay] = []
    show_mode = tcfg.get("show_mode", "whole")
    if tcfg.get("enabled", True) and show_mode != "none":
        dur_ms = int(meta.get("duration_ms") or 240000)
        head_dur = dur_ms if show_mode == "whole" else 20000
        anchor = tcfg.get("anchor", "top_left")
        align = "right" if "right" in anchor else "left"
        ox = int(tcfg.get("offset_x", 48))
        oy = int(tcfg.get("offset_y", 44))
        main_sz = max(18, min(72, int(tcfg.get("main_font_size", 34))))
        cred_sz = max(14, min(48, int(tcfg.get("credits_font_size", 22))))
        main_lines = [x for x in [meta.get("title", "").strip(), meta.get("artist", "").strip()] if x]
        if main_lines:
            title_overlays.append(
                TitleOverlay(
                    name="曲名与歌手",
                    enabled=True,
                    text_template="\n".join(main_lines),
                    font_family=sub["font_family"],
                    font_family_latin=sub.get("font_family_latin") or sub["font_family"],
                    font_size_px=main_sz,
                    font_weight=int(sub.get("font_weight", 700)),
                    line_gap_px=max(6, int(main_sz * 0.3)),
                    fill=PaintFill(mode="solid", color=tcfg.get("title_color", "#FAF6EC")),
                    stroke=PaintFill(mode="solid", color=sub["before_stroke"]),
                    stroke_width_px=max(3, int(main_sz * 0.14)),
                    stroke2=PaintFill(mode="solid", color=sub["before_stroke2"]),
                    stroke2_width_px=2,
                    decoration_kind="shadow",
                    shadow=PaintFill(mode="solid", color="#000000"),
                    shadow_offset_x=2,
                    shadow_offset_y=2,
                    anchor=anchor,
                    align=align,
                    offset_x=ox,
                    offset_y=oy,
                    layout_index=None,
                    show_mode=show_mode,
                    head_offset_ms=0 if show_mode == "whole" else 1000,
                    duration_ms=head_dur,
                    tail_duration_ms=8000,
                    fade_in_ms=600,
                    fade_out_ms=600,
                )
            )
        credits_txt = (meta.get("credits") or "").strip()
        if tcfg.get("show_credits", True) and credits_txt:
            cred_oy = oy + int(len(main_lines) * (main_sz * 1.38) + 8)
            title_overlays.append(
                TitleOverlay(
                    name="词曲编信息",
                    enabled=True,
                    text_template=credits_txt,
                    font_family=sub["font_family"],
                    font_family_latin=sub.get("font_family_latin") or sub["font_family"],
                    font_size_px=cred_sz,
                    font_weight=int(sub.get("font_weight", 700)),
                    line_gap_px=8,
                    fill=PaintFill(mode="solid", color=tcfg.get("credits_color", "#F5D3D3")),
                    stroke=PaintFill(mode="solid", color=sub["before_stroke"]),
                    stroke_width_px=max(2, int(cred_sz * 0.16)),
                    stroke2=PaintFill(mode="solid", color=sub["before_stroke2"]),
                    stroke2_width_px=1,
                    decoration_kind="shadow",
                    shadow=PaintFill(mode="solid", color="#000000"),
                    shadow_offset_x=2,
                    shadow_offset_y=2,
                    anchor=anchor,
                    align=align,
                    offset_x=ox,
                    offset_y=cred_oy,
                    layout_index=None,
                    show_mode=show_mode,
                    head_offset_ms=0 if show_mode == "whole" else 1500,
                    duration_ms=head_dur,
                    tail_duration_ms=8000,
                    fade_in_ms=600,
                    fade_out_ms=600,
                )
            )

    h_layout = sub.get("line_horizontal_layout", "per_row")
    row1_ox = int(sub.get("row1_offset_x", 235))
    row2_ox = int(sub.get("row2_offset_x", -96))
    if h_layout == "center":
        r1_align, r2_align = "center", "center"
        r1_x, r2_x = 0, 0
    else:
        r1_align, r2_align = "left", "right"
        r1_x, r2_x = row1_ox, row2_ox

    # Build multi-singer role schemes (including solo singers & multi-singer combos)
    custom_schemes = build_singer_schemes(cfg)

    return Style(
        custom_style_schemes=custom_schemes,
        font_family=sub["font_family"],
        font_family_latin=sub.get("font_family_latin") or sub["font_family"],
        font_size_px=font_size,
        font_weight=int(sub.get("font_weight", 700)),
        italic=bool(sub.get("italic", False)),
        letter_spacing_px=int(sub.get("letter_spacing_px", 2)),
        base_color=sub["before_text"],
        fill_color=sub["after_text"],
        stroke_color=sub["before_stroke"],
        stroke_width_px=int(sub.get("stroke_width_px", 10)),
        stroke2_enabled=bool(sub.get("stroke2_enabled", True)),
        stroke2_width_px=int(sub.get("stroke2_width_px", 4)),
        decoration_kind=sub.get("decoration_after", "glow"),
        decoration_kind_before="shadow",
        decoration_before_sync=False,
        glow_radius_px=int(sub.get("glow_radius_px", 8)),
        glow_after_radius_px=int(sub.get("glow_radius_px", 8)),
        glow_concentration_level=1,
        shadow_color="#000000",
        shadow_offset_x=4,
        shadow_offset_y=4,
        karaoke_colors=karaoke_colors,
        ruby_font_size_px=int(sub.get("ruby_font_size_px", 32)),
        ruby_font_follow_main=True,
        ruby_gap_px=int(sub.get("ruby_gap_px", 4)),
        ruby_stroke_width_px=int(sub.get("ruby_stroke_width_px", 6)),
        ruby_stroke2_enabled=bool(sub.get("stroke2_enabled", True)),
        ruby_stroke2_width_px=int(sub.get("ruby_stroke2_width_px", 2)),
        ruby_colors_follow_main=True,
        line_y_position=sub.get("line_y_position", "bottom"),
        line_y_margin_px=int(sub.get("line_y_margin_px", 54)),
        dual_line_layout=bool(sub.get("dual_line_layout", True)),
        line_horizontal_layout=h_layout,
        line_gap_px=int(sub.get("line_gap_px", 64)),
        horizontal_margin_px=abs(row2_ox) if row2_ox else 96,
        upper_line_left_margin_px=max(0, row1_ox),
        lower_line_right_margin_px=abs(row2_ox) if row2_ox else 96,
        smart_horizontal="none",
        row1_align=r1_align,
        row1_offset_x=r1_x,
        row2_align=r2_align,
        row2_offset_x=r2_x,
        line_lead_in_ms=1800,
        line_tail_ms=900,
        section_gap_ms=4000,
        entry_anim=sub.get("entry_anim", "fade"),
        entry_lead_ms=300,
        exit_anim=sub.get("exit_anim", "fade"),
        exit_fade_ms=300,
        karaoke_anim=sub.get("karaoke_anim", "utopia"),
        lit_enabled=bool(sig.get("lit_enabled", True)),
        lit_appearance_mode="custom",
        lit_style="circle",
        lit_number=lit_num,
        lit_size=lit_size,
        lit_tracking=lit_tracking,
        lit_offset_x=lit_ox,
        lit_offset_y=lit_oy,
        lit_fill_color=sig.get("lit_fill_color", "#E62E2E"),
        lit_stroke_color=sig.get("lit_stroke_color", "#FAF6EC"),
        lit_stroke_width=int(sig.get("lit_stroke_width", 3)),
        lit_shadow=True,
        signals_duration_ms=int(sig.get("signals_duration_ms", 3600)),
        title_overlays=title_overlays,
    )


class QtPreviewWorker:
    """Dedicated single-thread Qt worker for thread-safe real-time subtitle frame rendering & font enumeration."""

    def __init__(self) -> None:
        self._req_q: queue.Queue[tuple[str, dict[str, Any], queue.Queue[Any]]] = queue.Queue()
        self._thread = threading.Thread(target=self._run, daemon=True, name="QtPreviewWorker")
        self._thread.start()

    def _run(self) -> None:
        from PyQt6.QtCore import QBuffer, QIODevice, Qt
        from PyQt6.QtGui import QFontDatabase, QGuiApplication, QImage, QPainter
        from krok_helper.subtitle_render.engine.painter import paint_frame, set_singer_avatar_spec
        from krok_helper.subtitle_render.sources.sug import load_sug_timing_track

        app = QGuiApplication(["nicokara-web-studio"])
        track_cache: dict[tuple[str, int], Any] = {}

        while True:
            action, payload, resp_q = self._req_q.get()
            try:
                if action == "fonts":
                    fams = sorted(QFontDatabase.families())
                    # Prioritize common Japanese/CJK friendly fonts at the top
                    preferred_kw = [
                        "zen maru", "rounded mplus", "biz ud", "ud デジタル", "yu gothic", "yu mincho", "meiryo",
                        "noto sans", "noto serif", "source han", "kozuka", "hiragino",
                        "ms pgothic", "ms pmincho", "zen ", "m plus", "microsoft yahei",
                    ]
                    top = [f for f in fams if any(k in f.lower() for k in preferred_kw)]
                    rest = [f for f in fams if f not in set(top)]
                    resp_q.put(("ok", {"preferred": top, "all": top + rest}))
                elif action == "preview":
                    project_dir = Path(payload["project_dir"])
                    cfg = payload["config"]
                    t_ms = int(payload["t_ms"])
                    files = find_project_files(project_dir)

                    # Re-compose background if needed
                    bg_path = render_background_image(project_dir, cfg)
                    if cfg["cover"].get("mode") == "video" and files["video"] and files["video"].is_file():
                        # Extract frame at t_ms via ffmpeg into temp preview image
                        tmp_frame = project_dir / "_preview_video_frame.png"
                        subprocess.run(
                            [
                                "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                                "-ss", f"{max(0, t_ms) / 1000.0:.3f}",
                                "-i", str(files["video"]),
                                "-frames:v", "1",
                                "-vf", "scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080",
                                str(tmp_frame),
                            ],
                            check=False,
                            timeout=10,
                        )
                        if tmp_frame.is_file():
                            bg_path = tmp_frame

                    bg = QImage(str(bg_path)).convertToFormat(QImage.Format.Format_ARGB32_Premultiplied)
                    if bg.width() != 1920 or bg.height() != 1080:
                        bg = bg.scaled(1920, 1080, Qt.AspectRatioMode.IgnoreAspectRatio, Qt.TransformationMode.SmoothTransformation)

                    sug_path = files["timed_sug"] or files["pre_ai_sug"]
                    track = None
                    if sug_path and sug_path.is_file():
                        mtime = sug_path.stat().st_mtime_ns
                        key = (str(sug_path), mtime)
                        if key not in track_cache:
                            track_cache.clear()
                            track_cache[key] = load_sug_timing_track(sug_path)
                        track = track_cache[key]

                    style = build_style_from_config(cfg)
                    set_singer_avatar_spec(build_singer_avatar_spec(project_dir, cfg))
                    dur_ms = int(cfg["meta"].get("duration_ms") or 240000)
                    overlay = QImage(1920, 1080, QImage.Format.Format_ARGB32_Premultiplied)
                    overlay.fill(Qt.GlobalColor.transparent)
                    paint_frame(overlay, track, t_ms, style, duration_ms=dur_ms)

                    painter = QPainter(bg)
                    painter.drawImage(0, 0, overlay)
                    painter.end()

                    # Optional downscale for snappy web transfer while keeping crisp detail
                    out_w = int(payload.get("preview_width", 1280))
                    if out_w < 1920:
                        bg = bg.scaledToWidth(out_w, Qt.TransformationMode.SmoothTransformation)

                    buf = QBuffer()
                    buf.open(QIODevice.OpenModeFlag.WriteOnly)
                    bg.save(buf, "JPEG", 88)
                    resp_q.put(("ok", bytes(buf.data())))
            except Exception as exc:
                import traceback
                resp_q.put(("err", f"{exc}\n{traceback.format_exc()}"))

    def list_fonts(self) -> dict[str, list[str]]:
        rq: queue.Queue[Any] = queue.Queue()
        self._req_q.put(("fonts", {}, rq))
        status, data = rq.get(timeout=20)
        if status != "ok":
            raise RuntimeError(data)
        return data

    def render_preview(self, project_dir: Path, cfg: dict[str, Any], t_ms: int, preview_width: int = 1280) -> bytes:
        rq: queue.Queue[Any] = queue.Queue()
        self._req_q.put(
            ("preview", {"project_dir": str(project_dir), "config": cfg, "t_ms": t_ms, "preview_width": preview_width}, rq)
        )
        status, data = rq.get(timeout=30)
        if status != "ok":
            raise RuntimeError(data)
        return data


def search_sources_and_lyrics(query: str) -> dict[str, Any]:
    """Search YouTube/Bilibili video candidates via yt-dlp AND 5-provider lyrics in parallel."""
    results: dict[str, Any] = {"videos": [], "lyrics": [], "errors": []}

    def _search_videos() -> None:
        try:
            proc = subprocess.run(
                [
                    "yt-dlp",
                    "--flat-playlist",
                    "--print",
                    "%(id)s\t%(duration)s\t%(uploader)s\t%(title)s\t%(webpage_url)s",
                    f"ytsearch6:{query}",
                ],
                capture_output=True,
                text=True,
                timeout=25,
                encoding="utf-8",
                errors="replace",
            )
            for line in (proc.stdout or "").splitlines():
                parts = line.split("\t")
                if len(parts) >= 5:
                    results["videos"].append(
                        {
                            "id": parts[0],
                            "duration": parts[1],
                            "uploader": parts[2],
                            "title": parts[3],
                            "url": parts[4],
                            "platform": "youtube",
                        }
                    )
        except Exception as exc:
            results["errors"].append(f"视频搜索失败: {exc}")

    def _search_lyrics() -> None:
        try:
            providers = [
                krok_lyrics.NeteaseLyricsProvider(),
                krok_lyrics.QqMusicLyricsProvider(),
                krok_lyrics.KugouLyricsProvider(),
                krok_lyrics.LrclibFallbackProvider(),
                krok_lyrics.UtatenLyricsProvider(),
            ]
            svc = krok_lyrics.LyricsSearchService(providers=providers)
            cands = svc.search(query)
            for c in cands[:12]:
                results["lyrics"].append(
                    {
                        "provider_id": c.provider_id,
                        "provider_name": c.provider_name,
                        "track_id": c.track_id,
                        "title": c.title,
                        "artist": c.artist,
                        "album": c.album,
                        "duration": c.duration_seconds,
                    }
                )
        except Exception as exc:
            results["errors"].append(f"歌词搜索失败: {exc}")

    t1 = threading.Thread(target=_search_videos)
    t2 = threading.Thread(target=_search_lyrics)
    t1.start()
    t2.start()
    t1.join(timeout=30)
    t2.join(timeout=30)
    return results


def fetch_netease_song_info(song_id: str) -> dict[str, Any]:
    """Fetch song metadata (title, artist, cover url) + LRC from NetEase Cloud Music."""
    info: dict[str, Any] = {"song_id": song_id, "title": "", "artist": "", "cover_url": "", "lrc": "", "credits": ""}
    headers = {"Referer": "https://music.163.com/", "User-Agent": "Mozilla/5.0"}
    try:
        req = urllib.request.Request(
            f"https://music.163.com/api/song/detail/?id={song_id}&ids=%5B{song_id}%5D",
            headers=headers,
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
        songs = data.get("songs") or []
        if songs:
            s = songs[0]
            info["title"] = str(s.get("name") or "")
            arts = [str(a.get("name") or "") for a in (s.get("artists") or []) if a.get("name")]
            info["artist"] = " / ".join(arts)
            album = s.get("album") or {}
            info["cover_url"] = str(album.get("picUrl") or "")
    except Exception:
        pass

    try:
        ne = krok_lyrics.NeteaseLyricsProvider()
        cand = krok_lyrics.LyricsSearchCandidate(
            provider_id="ne",
            provider_name="网易云音乐",
            track_id=song_id,
            title=info["title"],
            artist=info["artist"],
            album="",
            duration_seconds=None,
            provider_payload={"id": song_id},
        )
        loaded = ne.fetch_lyrics(cand)
        raw_lrc = loaded.line_lyrics or loaded.plain_lyrics or ""
        info["lrc"] = raw_lrc
        # Extract credits from top lines if present
        creds = []
        for ln in raw_lrc.splitlines()[:6]:
            m = re.match(r"^(?:\[\d+:\d+(?:\.\d+)?\])*\s*((?:作[词詞]|作曲|[编編]曲)\s*[:：].+)$", ln.strip())
            if m:
                creds.append(m.group(1).strip())
        if creds:
            info["credits"] = " / ".join(creds)
    except Exception:
        pass
    return info


def fetch_lyrics_by_provider(provider_id: str, track_id: str, title: str = "", artist: str = "") -> str:
    prov_map = {
        "ne": krok_lyrics.NeteaseLyricsProvider,
        "qm": krok_lyrics.QqMusicLyricsProvider,
        "kg": krok_lyrics.KugouLyricsProvider,
        "lrclib": krok_lyrics.LrclibFallbackProvider,
        "utaten": krok_lyrics.UtatenLyricsProvider,
    }
    cls = prov_map.get(provider_id)
    if not cls:
        return ""
    prov = cls()
    if provider_id == "ne":
        return fetch_netease_song_info(track_id).get("lrc", "")
    # For other providers, search again to get full provider_payload
    svc = krok_lyrics.LyricsSearchService(providers=[prov])
    cands = svc.search(f"{title} {artist}".strip() or track_id)
    for c in cands:
        if str(c.track_id) == str(track_id):
            loaded = svc.fetch_lyrics(c) if hasattr(svc, "fetch_lyrics") else prov.fetch_lyrics(c)
            return loaded.line_lyrics or loaded.plain_lyrics or ""
    return ""


def parse_netease_id(url_or_text: str) -> str | None:
    m = re.search(r"music\.163\.com/.*[?&]id=(\d+)", url_or_text)
    if m:
        return m.group(1)
    return None


def strip_credit_lines_from_lrc(lrc_text: str) -> tuple[str, str]:
    """Remove leading 作词/作曲/编曲 credit lines from LRC and return (clean_lrc, extracted_credits)."""
    clean_lines: list[str] = []
    creds: list[str] = []
    for i, raw in enumerate(lrc_text.splitlines()):
        ln = raw.strip()
        if not ln:
            continue
        if i < 6:
            m = re.match(r"^(?:\[\d+:\d+(?:\.\d+)?\])*\s*((?:作[词詞]|作曲|[编編]曲|詞|曲|編)\s*[:：].+)$", ln)
            if m:
                creds.append(m.group(1).strip())
                continue
        clean_lines.append(ln)
    return "\n".join(clean_lines), " / ".join(creds)


def build_pre_ai_sug_from_lrc(
    project_dir: Path,
    lrc_text: str,
    title: str,
    artist: str,
    audio_path: Path | None,
    auto_furigana: bool = True,
    strip_katakana_ruby: bool = True,
) -> dict[str, Any]:
    """Parse LRC/plain lyrics into a pre-AI .sug project with WinRT Japanese furigana & AutoCheck."""
    from strange_uta_game.backend.application.ai_timing.resolver import PronunciationResolver
    from strange_uta_game.backend.application.auto_check_service import AutoCheckService
    from strange_uta_game.backend.application.project_import_service import ProjectImportService
    from strange_uta_game.backend.domain import Project, Singer
    from strange_uta_game.backend.infrastructure.parsers.ruby_analyzer import create_analyzer
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    clean_lrc, _ = strip_credit_lines_from_lrc(lrc_text)
    lrc_file = project_dir / f"{project_dir.name}_line.lrc"
    lrc_file.write_text(clean_lrc, encoding="utf-8")

    proj = Project()
    if not proj.singers:
        proj.singers.append(Singer(id="singer_1", name=artist or "主唱", color="#E62E2E"))
    else:
        proj.singers[0].name = artist or "主唱"
        proj.singers[0].color = "#E62E2E"
    singer_id = proj.singers[0].id

    imp = ProjectImportService()
    proj.sentences = imp.load_lyrics_from_file(lrc_file, singer_id)
    proj.metadata.title = title
    proj.metadata.artist = artist
    if audio_path:
        proj.audio_path = str(audio_path)

    line_starts: list[int | None] = []
    for sent in proj.sentences:
        t0 = None
        for ch in sent.characters:
            if ch.timestamps and ch.timestamps[0] is not None:
                t0 = ch.timestamps[0]
                break
        line_starts.append(t0)

    if auto_furigana:
        analyzer = create_analyzer()
        ac = AutoCheckService(ruby_analyzer=analyzer)
        ac.analyze_and_apply_pipeline(proj)
        if strip_katakana_ruby:
            for sent in proj.sentences:
                for ch in sent.characters:
                    if ch.char and ("\u30a0" <= ch.char <= "\u30ff"):
                        ch.ruby = None
        ac.update_checkpoints_for_project(proj)
        for sent in proj.sentences:
            for ch in sent.characters:
                if ch.ruby and ch.ruby.parts:
                    for part in ch.ruby.parts:
                        if "^" in part.text:
                            part.text = part.text.replace("^", "")

    for sent, t0 in zip(proj.sentences, line_starts):
        if t0 is not None and sent.characters:
            ch0 = sent.characters[0]
            ch0.timestamps = [int(t0)]

    resolver = PronunciationResolver()
    plan = resolver.resolve_project(proj)

    out_sug = project_dir / f"{project_dir.name}_pre_ai.sug"
    SugProjectParser.save(proj, str(out_sug))
    return {
        "sug_path": str(out_sug),
        "sentences": len(proj.sentences),
        "total_units": len(plan.units),
        "pending_units": len(plan.pending_units),
        "preview_lines": format_sug_ruby_preview(proj),
    }


def format_sug_ruby_preview(proj) -> list[dict[str, Any]]:
    lines = []
    for idx, sent in enumerate(proj.sentences):
        t0 = None
        timed_cnt = 0
        parts = []
        for ch in sent.characters:
            if ch.timestamps and any(t is not None for t in ch.timestamps):
                timed_cnt += 1
                if t0 is None:
                    t0 = next(t for t in ch.timestamps if t is not None)
            if ch.ruby and ch.ruby.text:
                parts.append(f"{ch.char}({ch.ruby.text})")
            else:
                parts.append(ch.char)
        lines.append(
            {
                "index": idx + 1,
                "start_ms": t0,
                "text": "".join(parts),
                "timed_chars": timed_cnt,
                "total_chars": len(sent.characters),
            }
        )
    return lines


def read_project_ruby_preview(project_dir: Path) -> list[dict[str, Any]]:
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    files = find_project_files(project_dir)
    sug_path = files["timed_sug"] or files["pre_ai_sug"]
    if not sug_path or not sug_path.is_file():
        return []
    proj = SugProjectParser.load(str(sug_path))
    return format_sug_ruby_preview(proj)


def _darken_hex(hex_color: str, factor: float = 0.35) -> str:
    r, g, b = _hex_to_rgb(hex_color, (80, 40, 40))
    return f"#{int(r * factor):02X}{int(g * factor):02X}{int(b * factor):02X}"


def _lighten_hex(hex_color: str, amount: float = 0.25) -> str:
    r, g, b = _hex_to_rgb(hex_color, (255, 255, 255))
    r2 = min(255, int(r + (255 - r) * amount))
    g2 = min(255, int(g + (255 - g) * amount))
    b2 = min(255, int(b + (255 - b) * amount))
    return f"#{r2:02X}{g2:02X}{b2:02X}"


def build_singer_schemes(cfg: dict[str, Any]) -> dict[str, SubtitleStyleScheme]:
    """Generate per-singer and combo SubtitleStyleSchemes for karaoke-studio per-char coloring."""
    singers = cfg.get("singers") or []
    if not singers:
        return {}
    by_id = {s["id"]: s for s in singers}
    schemes: dict[str, SubtitleStyleScheme] = {}

    def _make_scheme(colors: list[str], stroke_hex: str) -> SubtitleStyleScheme:
        primary = colors[0]
        if len(colors) >= 2:
            after_text_fill = PaintFill(
                mode="gradient_vertical",
                color=primary,
                start_color=colors[0],
                end_color=colors[-1],
                gradient_stops=[
                    (i / max(1, len(colors) - 1), c) for i, c in enumerate(colors)
                ],
            )
            before_stroke_fill = PaintFill(
                mode="gradient_vertical",
                color=stroke_hex,
                start_color=_darken_hex(colors[0], 0.52),
                end_color=_darken_hex(colors[-1], 0.52),
            )
        else:
            after_text_fill = PaintFill(
                mode="gradient_vertical",
                color=primary,
                start_color=_lighten_hex(primary, 0.22),
                end_color=primary,
            )
            before_stroke_fill = PaintFill(mode="solid", color=stroke_hex)

        kc = KaraokeColors(
            before=KaraokeColorState(
                text=PaintFill(mode="solid", color="#FFFFFF"),
                stroke=before_stroke_fill,
                stroke2=PaintFill(mode="solid", color="#140C14"),
                shadow=PaintFill(mode="solid", color="#000000"),
                glow=PaintFill(mode="solid", color=stroke_hex),
            ),
            after=KaraokeColorState(
                text=after_text_fill,
                stroke=PaintFill(mode="solid", color="#FFFFFF"),
                stroke2=PaintFill(mode="solid", color=_darken_hex(primary, 0.4)),
                shadow=PaintFill(mode="solid", color="#000000"),
                glow=PaintFill(mode="solid", color=primary),
            ),
        )
        return SubtitleStyleScheme(
            base_color="#FFFFFF",
            fill_color=primary,
            stroke_color=stroke_hex,
            karaoke_colors=kc,
            ruby_colors_follow_main=True,
        )

    sub = cfg.get("subtitle") or {}
    for s in singers:
        name = (s.get("name") or "").strip()
        col = s.get("color") or "#FFFFFF"
        stroke = s.get("stroke") or _darken_hex(col, 0.45)
        if name:
            if s.get("id") == "all":
                # Follow active style preset / subtitle default colors so presets & font colors take immediate effect
                after_grad = bool(sub.get("after_grad_enabled", True))
                after_fill = PaintFill(
                    mode="gradient_vertical" if after_grad else "solid",
                    color=sub.get("after_text", "#E84848"),
                    start_color=sub.get("after_grad_start", "#FF6B5B"),
                    end_color=sub.get("after_grad_end", "#C92434"),
                )
                kc = KaraokeColors(
                    before=KaraokeColorState(
                        text=PaintFill(mode="solid", color=sub.get("before_text", "#FFF9F4")),
                        stroke=PaintFill(mode="solid", color=sub.get("before_stroke", "#3B1818")),
                        stroke2=PaintFill(mode="solid", color=sub.get("before_stroke2", "#14070A")),
                        shadow=PaintFill(mode="solid", color="#000000"),
                        glow=PaintFill(mode="solid", color=sub.get("before_stroke", "#3B1818")),
                    ),
                    after=KaraokeColorState(
                        text=after_fill,
                        stroke=PaintFill(mode="solid", color=sub.get("after_stroke", "#FFFDF9")),
                        stroke2=PaintFill(mode="solid", color=sub.get("after_stroke2", "#5A0D18")),
                        shadow=PaintFill(mode="solid", color="#000000"),
                        glow=PaintFill(mode="solid", color=sub.get("after_glow", "#FF5252")),
                    ),
                )
                schemes[name] = SubtitleStyleScheme(
                    base_color=sub.get("before_text", "#FFF9F4"),
                    fill_color=sub.get("after_text", "#E84848"),
                    stroke_color=sub.get("after_stroke", "#FFFDF9"),
                    karaoke_colors=kc,
                    ruby_colors_follow_main=True,
                )
            else:
                schemes[name] = _make_scheme([col], stroke)

    # Also build schemes for any multi-singer combos referenced in cfg["combo_singers"]
    for combo in cfg.get("combo_singers") or []:
        cname = combo.get("name", "")
        ids = combo.get("member_ids") or []
        cols = [by_id[i]["color"] for i in ids if i in by_id]
        if cname and cols:
            schemes[cname] = _make_scheme(cols, _darken_hex(cols[0], 0.48))

    return schemes


def read_project_parts(project_dir: Path) -> dict[str, Any]:
    """Read sentence-by-sentence singer assignments (including intra-line segments) from .sug."""
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    cfg = load_studio_config(project_dir)
    files = find_project_files(project_dir)
    sug_path = files["timed_sug"] or files["pre_ai_sug"]
    singers = cfg.get("singers") or [
        {"id": "all", "name": "全員", "short": "全員", "color": "#FFFFFF", "stroke": "#2D1836", "key": "1"}
    ]
    if not sug_path or not sug_path.is_file():
        return {"singers": singers, "lines": [], "has_timed_sug": False}

    proj = SugProjectParser.load(str(sug_path))
    combo_map: dict[str, list[str]] = {}
    for c in cfg.get("combo_singers") or []:
        combo_map[c["id"]] = list(c.get("member_ids") or [])

    raw_starts: list[int | None] = []
    for sent in proj.sentences:
        t0 = None
        for ch in sent.characters:
            if ch.timestamps:
                for t in ch.timestamps:
                    if t is not None:
                        t0 = t
                        break
            if t0 is not None:
                break
        raw_starts.append(t0)

    dur_ms = int(cfg["meta"].get("duration_ms") or 240000)
    lines_out: list[dict[str, Any]] = []
    for idx, sent in enumerate(proj.sentences):
        t0 = raw_starts[idx]
        # Use exact sentence_end_ts when available (no artificial +600ms linger)
        t_last_char = t0
        max_se: int | None = None
        for ch in sent.characters:
            if ch.timestamps:
                for t in ch.timestamps:
                    if t is not None and (t_last_char is None or t > t_last_char):
                        t_last_char = t
            if ch.sentence_end_ts is not None and (max_se is None or ch.sentence_end_ts > max_se):
                max_se = int(ch.sentence_end_ts)
        next_start = next((raw_starts[j] for j in range(idx + 1, len(raw_starts)) if raw_starts[j] is not None), None)
        if max_se is not None and t0 is not None and max_se >= (t_last_char or t0):
            t_end = max_se
        elif t_last_char is not None and t0 is not None and t_last_char > t0 + 200:
            t_end = int(t_last_char) + 260
        elif next_start is not None and t0 is not None:
            t_end = min(next_start, t0 + 5000)
        else:
            t_end = (t0 + 3500) if t0 is not None else dur_ms

        # Group contiguous characters sharing the same singer_id into segments
        segments: list[dict[str, Any]] = []
        for ch in sent.characters:
            sid = ch.singer_id or "all"
            member_ids = combo_map.get(sid, [sid])
            if segments and segments[-1]["singer_ids"] == member_ids:
                segments[-1]["text"] += ch.char
            else:
                segments.append({"text": ch.char, "singer_ids": list(member_ids)})
        if not segments:
            segments = [{"text": "", "singer_ids": ["all"]}]

        # Build per-character timing & ruby list for real-time NicoKara canvas overlay
        raw_char_starts: list[int | None] = []
        for ch in sent.characters:
            cs = None
            if ch.timestamps:
                for t in ch.timestamps:
                    if t is not None:
                        cs = int(t)
                        break
            raw_char_starts.append(cs)

        chars_out: list[dict[str, Any]] = []
        n_chars = len(sent.characters)
        ci = 0
        while ci < n_chars:
            ch = sent.characters[ci]
            ruby_txt = ""
            if getattr(ch, "ruby", None) and getattr(ch.ruby, "parts", None):
                ruby_txt = "".join(str(p.text) for p in ch.ruby.parts if getattr(p, "text", None))
            cs = raw_char_starts[ci]
            if cs is None:
                # Punctuation / leading quote / untimed char
                if chars_out:
                    c_time = chars_out[-1]["e"]
                elif t0 is not None:
                    c_time = int(t0)
                else:
                    c_time = 0
                chars_out.append({"c": ch.char, "r": ruby_txt, "s": int(c_time), "e": int(c_time)})
                ci += 1
                continue

            # Collect immediately following untimed ASCII letters so Latin syllables (e.g. SU, SHI, DAI, Global)
            # sweep smoothly letter-by-letter instead of snapping
            group_end = ci + 1
            if ch.char.isascii() and ch.char.isalpha():
                while (
                    group_end < n_chars
                    and raw_char_starts[group_end] is None
                    and sent.characters[group_end].char.isascii()
                    and sent.characters[group_end].char.isalpha()
                ):
                    group_end += 1

            # Determine end time of this syllable/character group:
            # Respect valid mid-line breath sentence_end_ts if it falls before next timed char!
            next_cs = None
            for cj in range(group_end, n_chars):
                if raw_char_starts[cj] is not None:
                    next_cs = raw_char_starts[cj]
                    break
            group_se = None
            for cj in range(ci, group_end):
                se_v = sent.characters[cj].sentence_end_ts
                if se_v is not None and int(se_v) >= cs:
                    group_se = int(se_v)

            if group_se is not None and (next_cs is None or group_se <= next_cs):
                ce = group_se
            elif next_cs is not None and next_cs >= cs:
                ce = next_cs
            elif t_end is not None and int(t_end) >= cs:
                ce = int(t_end)
            else:
                ce = cs + 200
            if ce <= cs:
                ce = cs + 120

            g_len = group_end - ci
            for offset in range(g_len):
                g_ch = sent.characters[ci + offset]
                g_ruby = ruby_txt if offset == 0 else ""
                sub_s = int(round(cs + (ce - cs) * (offset / g_len)))
                sub_e = int(round(cs + (ce - cs) * ((offset + 1) / g_len)))
                chars_out.append({"c": g_ch.char, "r": g_ruby, "s": sub_s, "e": max(sub_s, sub_e)})
            ci = group_end

        lines_out.append(
            {
                "index": idx,
                "start_ms": t0,
                "end_ms": t_end,
                "full_text": "".join(ch.char for ch in sent.characters),
                "segments": segments,
                "chars": chars_out,
            }
        )

    return {
        "singers": singers,
        "lines": lines_out,
        "has_timed_sug": bool(files["timed_sug"]),
    }


def apply_project_parts(
    project_dir: Path,
    singers: list[dict[str, Any]],
    lines_data: list[dict[str, Any]],
) -> dict[str, Any]:
    """Write user-annotated per-line / per-segment singer IDs back into .sug files and studio_config.json."""
    from strange_uta_game.backend.domain import Singer
    from strange_uta_game.backend.infrastructure.persistence.sug_io import SugProjectParser

    cfg = load_studio_config(project_dir)
    cfg["singers"] = singers
    by_id = {s["id"]: s for s in singers}

    # Collect unique multi-singer combos used across all segments
    combos: dict[str, dict[str, Any]] = {}

    def resolve_sid(member_ids: list[str]) -> str:
        clean = [m for m in member_ids if m in by_id]
        if not clean:
            return singers[0]["id"] if singers else "all"
        if "all" in clean or len(clean) >= max(3, len([s for s in singers if s["id"] != "all"])):
            return "all" if "all" in by_id else clean[0]
        if len(clean) == 1:
            return clean[0]
        # Deterministic combo ID & label
        order = {s["id"]: idx for idx, s in enumerate(singers)}
        ordered = sorted(dict.fromkeys(clean), key=lambda x: order.get(x, 999))
        cid = "combo_" + "+".join(ordered)
        if cid not in combos:
            cname = "+".join(by_id[m]["name"] for m in ordered)
            combos[cid] = {
                "id": cid,
                "name": cname,
                "member_ids": ordered,
                "color": by_id[ordered[0]]["color"],
            }
        return cid

    # Pre-scan all lines to register combos
    per_line_char_sids: dict[int, list[str]] = {}
    for item in lines_data:
        idx = int(item["index"])
        char_sids: list[str] = []
        for seg in item.get("segments") or []:
            sid = resolve_sid(list(seg.get("singer_ids") or ["all"]))
            txt = str(seg.get("text") or "")
            char_sids.extend([sid] * len(txt))
        per_line_char_sids[idx] = char_sids

    cfg["combo_singers"] = list(combos.values())
    save_studio_config(project_dir, cfg)

    # Build SUG Singer list (solo + all + combos)
    sug_singers = [
        Singer(id=s["id"], name=s["name"], color=s.get("color", "#FFFFFF"))
        for s in singers
    ] + [
        Singer(id=c["id"], name=c["name"], color=c.get("color", "#FFFFFF"))
        for c in combos.values()
    ]

    # Patch both timed.sug and pre_ai.sug if present so assignments survive re-alignment or export
    files = find_project_files(project_dir)
    patched: list[str] = []
    for key in ("timed_sug", "pre_ai_sug"):
        p = files.get(key)
        if not p or not p.is_file():
            continue
        proj = SugProjectParser.load(str(p))
        proj.singers = list(sug_singers)
        for idx, sent in enumerate(proj.sentences):
            if idx not in per_line_char_sids:
                continue
            sids = per_line_char_sids[idx]
            if not sids:
                continue
            for ci, ch in enumerate(sent.characters):
                ch.singer_id = sids[ci] if ci < len(sids) else sids[-1]
        SugProjectParser.save(proj, str(p))
        patched.append(p.name)

    save_yurika_for_project(project_dir, cfg)
    return {"ok": True, "patched": patched, "combos": len(combos)}


def save_yurika_for_project(project_dir: Path, cfg: dict[str, Any]) -> Path:
    files = find_project_files(project_dir)
    style = build_style_from_config(cfg)
    bg_path = render_background_image(project_dir, cfg)
    use_video = cfg["cover"].get("mode") == "video" and files["video"] and files["video"].is_file()
    bg_kind = "video" if use_video else "image"
    bg_target = files["video"] if use_video else bg_path
    sub_path = files["timed_sug"] or files["pre_ai_sug"]
    yurika_path = files["yurika"] or (project_dir / f"{project_dir.name}.yurika")
    out_mp4 = project_dir / f"{project_dir.name}_subtitled.mp4"
    exp = cfg["export"]
    payload = project_payload(
        subtitle_path=sub_path,
        video_path=bg_target,
        audio_path=files["audio"],
        style=style_to_dict(style),
        screen={"width": 1920, "height": 1080, "fps": int(exp.get("fps", 60))},
        selected_scheme_key="default",
        output={
            "output_path": str(out_mp4),
            "encoder_mode": exp.get("encoder_mode", "nvenc"),
            "codec": exp.get("codec", "h264"),
            "crf": int(exp.get("crf", 18)),
            "preset": exp.get("preset", "medium"),
            "output_format": "mp4",
        },
        background={
            "kind": bg_kind,
            "path": str(bg_target) if bg_target else "",
            "color": cfg["cover"].get("solid_color", "#000000"),
            "image_fit": "cover",
        },
    )
    save_render_project(yurika_path, payload)
    return yurika_path
