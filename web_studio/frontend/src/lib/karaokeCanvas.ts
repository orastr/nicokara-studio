import type { PartChar, PartLine, PartsData, Singer, StudioConfig } from "@/types/studio"

interface SingerVisual {
  beforeText: string
  beforeStroke: string[]
  beforeStroke2: string
  afterStops: string[]
  afterStroke: string
  afterStroke2: string
  afterGlow: string
}

function hexToRgb(hex: string): [number, number, number] {
  const h = (hex || "#FFFFFF").replace("#", "")
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h.padEnd(6, "F")
  return [
    parseInt(full.slice(0, 2), 16) || 0,
    parseInt(full.slice(2, 4), 16) || 0,
    parseInt(full.slice(4, 6), 16) || 0,
  ]
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, "0")
  return `#${c(r)}${c(g)}${c(b)}`
}

function darkenHex(hex: string, factor = 0.45): string {
  const [r, g, b] = hexToRgb(hex)
  return rgbToHex(r * factor, g * factor, b * factor)
}

function lightenHex(hex: string, amt = 0.22): string {
  const [r, g, b] = hexToRgb(hex)
  return rgbToHex(r + (255 - r) * amt, g + (255 - g) * amt, b + (255 - b) * amt)
}

function getSingerById(singers: Singer[], sid: string): Singer | undefined {
  return singers.find((s) => s.id === sid)
}

function getVisualForSingerIds(
  singerIds: string[] | undefined,
  singers: Singer[],
  config: StudioConfig | null
): SingerVisual {
  const ids = (singerIds || []).filter((id) => id && id !== "all")
  const hasAll = !ids.length || (singerIds || []).includes("all")
  if (hasAll) {
    const sub = config?.subtitle
    const useGrad = sub?.after_grad_enabled !== false
    const afterStops = useGrad
      ? [sub?.after_grad_start || "#FF6B5B", sub?.after_grad_end || "#C92434"]
      : [sub?.after_text || "#E84848"]
    return {
      beforeText: sub?.before_text || "#FFF9F4",
      beforeStroke: [sub?.before_stroke || "#3B1818"],
      beforeStroke2: sub?.before_stroke2 || "#14070A",
      afterStops,
      afterStroke: sub?.after_stroke || "#FFFDF9",
      afterStroke2: sub?.after_stroke2 || "#5A0D18",
      afterGlow: sub?.after_glow || "#FF5252",
    }
  }

  const cols = ids
    .map((id) => getSingerById(singers, id)?.color)
    .filter((c): c is string => Boolean(c))
  if (!cols.length) cols.push("#FF5252")

  if (cols.length === 1) {
    const c = cols[0]
    const sObj = getSingerById(singers, ids[0])
    const st = sObj?.stroke || darkenHex(c, 0.45)
    return {
      beforeText: "#FFFFFF",
      beforeStroke: [st],
      beforeStroke2: "#140C14",
      afterStops: [lightenHex(c, 0.22), c],
      afterStroke: "#FFFFFF",
      afterStroke2: darkenHex(c, 0.4),
      afterGlow: c,
    }
  }

  return {
    beforeText: "#FFFFFF",
    beforeStroke: [darkenHex(cols[0], 0.52), darkenHex(cols[cols.length - 1], 0.52)],
    beforeStroke2: "#140C14",
    afterStops: cols,
    afterStroke: "#FFFFFF",
    afterStroke2: darkenHex(cols[0], 0.4),
    afterGlow: cols[0],
  }
}

function makeVGrad(
  ctx: CanvasRenderingContext2D,
  yTop: number,
  yBot: number,
  stops: string[]
): string | CanvasGradient {
  if (!stops || stops.length <= 1) return (stops && stops[0]) || "#FFFFFF"
  const g = ctx.createLinearGradient(0, yTop, 0, yBot)
  stops.forEach((c, idx) => g.addColorStop(idx / Math.max(1, stops.length - 1), c))
  return g
}

function fontStr(family: string, sizePx: number, weight = 700, italic = false): string {
  const fam = family
    ? `"${family}", "Yu Gothic UI", "Meiryo", sans-serif`
    : `"Yu Gothic UI", "Meiryo", sans-serif`
  return `${italic ? "italic " : ""}${weight} ${sizePx}px ${fam}`
}

function isLatinChar(ch: string): boolean {
  return /^[\x20-\x7E\u2600-\u26FF]$/.test(ch)
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fillStyle: string | CanvasGradient,
  stroke1Style: string | CanvasGradient,
  w1: number,
  stroke2Style: string | CanvasGradient,
  w2: number,
  glowColor: string | null = null,
  glowBlur = 0
): void {
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  if (glowColor && glowBlur > 0) {
    ctx.save()
    ctx.shadowColor = glowColor
    ctx.shadowBlur = glowBlur
    ctx.strokeStyle = stroke2Style
    ctx.lineWidth = w1 + w2 * 2
    ctx.strokeText(text, x, y)
    ctx.restore()
  }
  if (w2 > 0) {
    ctx.strokeStyle = stroke2Style
    ctx.lineWidth = w1 + w2 * 2
    ctx.strokeText(text, x, y)
  }
  if (w1 > 0) {
    ctx.strokeStyle = stroke1Style
    ctx.lineWidth = w1
    ctx.strokeText(text, x, y)
  }
  ctx.fillStyle = fillStyle
  ctx.fillText(text, x, y)
}

function drawTitleOverlayOnCanvas(
  ctx: CanvasRenderingContext2D,
  ms: number,
  config: StudioConfig | null
): void {
  if (!config || !config.title_overlay || !config.title_overlay.enabled) return
  const tit = config.title_overlay
  const meta = config.meta || { title: "", artist: "", credits: "", duration_ms: 240000 }
  const dur = meta.duration_ms || 240000
  if (tit.show_mode === "none") return
  if (tit.show_mode === "head" && ms > 20000) return
  if (tit.show_mode === "head_tail" && ms > 20000 && ms < dur - 20000) return

  const sub = config.subtitle
  const fam = sub?.font_family || "Yu Gothic UI"
  const mainSize = Number(tit.main_font_size || 32)
  const credSize = Number(tit.credits_font_size || 20)
  const ox = Number(tit.offset_x || 48)
  const oy = Number(tit.offset_y || 40)
  const anchor = tit.anchor || "top_left"
  const isRight = anchor.includes("right")
  const isBottom = anchor.includes("bottom")

  const rows: Array<{ text: string; size: number; color: string; weight: number }> = []
  if (meta.title) {
    rows.push({
      text: meta.title,
      size: mainSize,
      color: tit.title_color || "#FFF5F0",
      weight: 800,
    })
  }
  if (meta.artist) {
    rows.push({
      text: meta.artist,
      size: Math.round(mainSize * 0.88),
      color: tit.title_color || "#FFF5F0",
      weight: 700,
    })
  }
  if (tit.show_credits && meta.credits) {
    rows.push({
      text: meta.credits,
      size: credSize,
      color: tit.credits_color || "#E6D5D5",
      weight: 600,
    })
  }
  if (!rows.length) return

  ctx.save()
  ctx.textAlign = isRight ? "right" : "left"
  ctx.textBaseline = "top"
  const x = isRight ? 1920 - ox : ox
  const totalH = rows.reduce((acc, r) => acc + r.size * 1.22, 0)
  let y = isBottom ? 1080 - oy - totalH : oy

  rows.forEach((r) => {
    ctx.font = fontStr(fam, r.size, r.weight, false)
    drawOutlinedText(
      ctx,
      r.text,
      x,
      y,
      r.color,
      "#2A151B",
      Math.max(4, r.size * 0.16),
      "#0D070A",
      2,
      null,
      0
    )
    y += r.size * 1.22
  })
  ctx.restore()
}

export function findPlayingLineIndex(lines: PartLine[], ms: number): number {
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    if (ln.start_ms == null) continue
    const endMs = ln.end_ms != null ? ln.end_ms : ln.start_ms + 4000
    if (ms >= ln.start_ms - 220 && ms <= endMs + 180) {
      return i
    }
  }
  return -1
}

const avatarImgCache = new Map<string, HTMLImageElement | "loading" | "error">()
const avatarVersionMap = new Map<string, number>()

export function bustAvatarCache(projectId: string, singerId?: string, version?: number): void {
  const ver = version ?? Date.now()
  if (singerId) {
    const key = `${projectId}::${singerId}`
    avatarImgCache.delete(key)
    avatarVersionMap.set(key, ver)
    return
  }
  const prefix = `${projectId}::`
  for (const k of Array.from(avatarImgCache.keys())) {
    if (k.startsWith(prefix)) {
      avatarImgCache.delete(k)
      avatarVersionMap.set(k, ver)
    }
  }
}

function getCachedAvatarImage(
  projectId: string,
  singerId: string,
  onReady?: () => void
): HTMLImageElement | null {
  const key = `${projectId}::${singerId}`
  const existing = avatarImgCache.get(key)
  if (existing instanceof HTMLImageElement) return existing
  if (existing === "loading" || existing === "error") return null
  avatarImgCache.set(key, "loading")
  const img = new Image()
  img.crossOrigin = "anonymous"
  img.onload = () => {
    avatarImgCache.set(key, img)
    if (onReady) onReady()
  }
  img.onerror = () => {
    avatarImgCache.set(key, "error")
  }
  const ver = avatarVersionMap.get(key)
  const qs = ver ? `?v=${ver}` : ""
  img.src = `/api/projects/${encodeURIComponent(projectId)}/avatar/${encodeURIComponent(singerId)}${qs}`
  return null
}

export function drawLiveKaraokeCanvas(
  canvas: HTMLCanvasElement | null,
  ms: number,
  config: StudioConfig | null,
  parts: PartsData,
  projectId?: string | null
): void {
  if (!canvas) return
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  ctx.clearRect(0, 0, 1920, 1080)

  // 1. Persistent top-left title / artist / credits overlay (no album)
  drawTitleOverlayOnCanvas(ctx, ms, config)

  const lines = parts?.lines || []
  const singers = parts?.singers || []
  if (!lines.length || !config) return

  const sub = config.subtitle
  const sig = config.signal
  const fontSize = Number(sub.font_size_px || 72)
  const fontWeight = Number(sub.font_weight || 700)
  const italic = Boolean(sub.italic)
  const letterSpacing = Number(sub.letter_spacing_px ?? 2)
  const rubySize = Number(sub.ruby_font_size_px || 30)
  const rubyGap = Number(sub.ruby_gap_px ?? 4)
  const lineGap = Number(sub.line_gap_px ?? 64)
  const yMargin = Number(sub.line_y_margin_px ?? 54)
  const layout = sub.line_horizontal_layout || "per_row"
  const w1 = Number(sub.stroke_width_px ?? 10)
  const w2 = Number(sub.stroke2_width_px ?? 4)
  const glowR = sub.decoration_after === "glow" ? Number(sub.glow_radius_px ?? 8) * 1.8 : 0
  const famMain = sub.font_family || "Yu Gothic UI"
  const famLatin = sub.font_family_latin || famMain

  const row1BaselineY = 1080 - yMargin - 16
  const row0BaselineY = row1BaselineY - fontSize - lineGap

  // Alternating 2-row NicoKara visibility windows
  const timedIndices: number[] = []
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].start_ms != null) timedIndices.push(i)
  }
  if (!timedIndices.length) return

  for (let row = 0; row < 2; row++) {
    const rowLines = timedIndices.filter((_, pos) => pos % 2 === row)
    let picked: PartLine | null = null
    let pickedPosInAll = -1
    let alpha = 1
    let gapBefore = 99999

    for (let rIdx = 0; rIdx < rowLines.length; rIdx++) {
      const li = rowLines[rIdx]
      const ln = lines[li]
      const start = ln.start_ms!
      const end = ln.end_ms != null ? ln.end_ms : start + 4000

      const prevSameEnd =
        rIdx > 0
          ? (lines[rowLines[rIdx - 1]].end_ms ?? lines[rowLines[rIdx - 1]].start_ms! + 3000)
          : -99999
      const nextSameStart =
        rIdx + 1 < rowLines.length ? lines[rowLines[rIdx + 1]].start_ms! : 999999999

      const allPos = timedIndices.indexOf(li)
      const prevAnyEnd =
        allPos > 0
          ? (lines[timedIndices[allPos - 1]].end_ms ??
            lines[timedIndices[allPos - 1]].start_ms! + 3000)
          : -99999
      const gBefore = start - prevAnyEnd

      const preRoll = gBefore >= 2800 ? 3200 : 1800
      const enterMs = Math.max(prevSameEnd + 180, start - preRoll)
      const exitMs = Math.min(nextSameStart - 160, end + 180)

      if (ms >= enterMs && ms <= exitMs) {
        picked = ln
        pickedPosInAll = allPos
        gapBefore = gBefore
        const fadeIn = Math.min(1, Math.max(0, (ms - enterMs) / 150))
        const fadeOut = Math.min(1, Math.max(0, (exitMs - ms) / 150))
        alpha = Math.min(fadeIn, fadeOut)
        break
      }
    }

    if (!picked || alpha <= 0.01) continue

    const charSingerIds: string[][] = []
    ;(picked.segments || []).forEach((seg) => {
      const sids = seg.singer_ids || ["all"]
      for (let k = 0; k < (seg.text || "").length; k++) charSingerIds.push(sids)
    })

    const chars: PartChar[] =
      picked.chars && picked.chars.length
        ? picked.chars
        : Array.from(picked.full_text || "").map((c, idx, arr) => {
            const st = picked!.start_ms ?? 0
            const en = picked!.end_ms ?? st + 3500
            const step = (en - st) / Math.max(1, arr.length)
            return {
              c,
              r: "",
              s: Math.round(st + idx * step),
              e: Math.round(st + (idx + 1) * step),
            }
          })

    interface MeasuredChar {
      ch: PartChar
      ci: number
      fStr: string
      xOff: number
      w: number
      adv: number
      sids: string[]
    }

    const measured: MeasuredChar[] = []
    let totalW = 0
    chars.forEach((ch, ci) => {
      const isLat = isLatinChar(ch.c)
      const fStr = fontStr(isLat ? famLatin : famMain, fontSize, fontWeight, italic)
      ctx.font = fStr
      const cw = ctx.measureText(ch.c).width
      const adv = cw + (ci < chars.length - 1 ? letterSpacing : 0)
      measured.push({
        ch,
        ci,
        fStr,
        xOff: totalW,
        w: cw,
        adv,
        sids: charSingerIds[ci] || ["all"],
      })
      totalW += adv
    })

    let startX = 180
    if (layout === "center") {
      startX = Math.max(40, (1920 - totalW) / 2)
    } else if (row === 0) {
      const pref = Number(sub.row1_offset_x ?? 235)
      startX = Math.max(60, Math.min(pref, 1920 - 80 - totalW))
    } else {
      const prefR = Number(sub.row2_offset_x ?? -96)
      startX = Math.max(80, Math.min(1920 + prefR - totalW, 1920 - 60 - totalW))
    }

    const baseY = row === 0 ? row0BaselineY : row1BaselineY
    const textTopY = baseY - fontSize
    const rubyBaseY = textTopY - rubyGap - 4
    const rubyTopY = rubyBaseY - rubySize

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.textAlign = "left"
    ctx.textBaseline = "alphabetic"

    // Left-side lead-in countdown dots after gaps >= 2800ms (disappearing LEFT -> RIGHT)
    if (sig.lit_enabled !== false && (pickedPosInAll === 0 || gapBefore >= 2800)) {
      const pickedStart = picked.start_ms!
      const leadDur = Math.max(800, Number(sig.signals_duration_ms || 3200))
      const leadStart = pickedStart - leadDur
      const leadEnd = pickedStart + 80
      if (ms >= leadStart && ms <= leadEnd) {
        const dotN = Math.max(1, Number(sig.lit_number || 4))
        const dotD = Number(sig.lit_size || 26)
        const dotR = dotD / 2
        const dotTrack = Number(sig.lit_tracking ?? 4)
        const dotPitch = dotD * 1.35 + dotTrack
        const totalDotW = (dotN - 1) * dotPitch + dotD
        const progress = Math.max(0, Math.min(1, (ms - leadStart) / leadDur))
        const goneUnits = progress * dotN // 0 -> dotN: dot 0 (leftmost) disappears first

        let dotsStartX = Math.max(24, startX - totalDotW - 26)
        let dotCenterY = baseY - fontSize * 0.38
        if (sig.lit_position === "top") {
          dotsStartX = startX
          dotCenterY = rubyTopY - dotR - 14
        } else if (sig.lit_position === "custom") {
          dotsStartX = startX + Number(sig.lit_offset_x ?? -182)
          dotCenterY = textTopY + Number(sig.lit_offset_y ?? 56)
        }

        const fillCol = sig.lit_fill_color || "#FF4444"
        const strokeCol = sig.lit_stroke_color || "#FFFFFF"
        const strokeW = Math.max(2, Number(sig.lit_stroke_width || 3))

        for (let d = 0; d < dotN; d++) {
          if (goneUnits >= d + 1) continue // Already disappeared (from left to right)
          const cx = dotsStartX + d * dotPitch + dotR
          const wipeFrac = goneUnits > d ? goneUnits - d : 0 // 0 = full, 0..1 = wiping away L->R

          ctx.save()
          if (wipeFrac > 0) {
            const pad = strokeW + 14
            const clipLeft = cx - dotR + wipeFrac * dotD
            ctx.beginPath()
            ctx.rect(clipLeft, dotCenterY - dotR - pad, dotD + pad * 2, dotD + pad * 2)
            ctx.clip()
          }
          ctx.beginPath()
          ctx.arc(cx, dotCenterY, dotR, 0, Math.PI * 2)
          ctx.fillStyle = fillCol
          ctx.shadowColor = fillCol
          ctx.shadowBlur = 10
          ctx.fill()
          ctx.lineWidth = strokeW
          ctx.strokeStyle = strokeCol
          ctx.stroke()
          ctx.restore()
        }
      }
    }

    // Pass 1: Un-sung main text + furigana
    measured.forEach((m) => {
      const vis = getVisualForSingerIds(m.sids, singers, config)
      const x = startX + m.xOff
      const st1 = makeVGrad(ctx, textTopY, baseY, vis.beforeStroke)
      ctx.font = m.fStr
      drawOutlinedText(
        ctx,
        m.ch.c,
        x,
        baseY,
        vis.beforeText,
        st1,
        w1,
        vis.beforeStroke2,
        w2,
        null,
        0
      )

      if (m.ch.r) {
        ctx.font = fontStr(famMain, rubySize, Math.min(700, fontWeight), italic)
        const rw = ctx.measureText(m.ch.r).width
        const rx = x + (m.w - rw) / 2
        const rst1 = makeVGrad(ctx, rubyTopY, rubyBaseY, vis.beforeStroke)
        drawOutlinedText(
          ctx,
          m.ch.r,
          rx,
          rubyBaseY,
          vis.beforeText,
          rst1,
          Math.max(3, w1 * 0.55),
          vis.beforeStroke2,
          Math.max(1.5, w2 * 0.55),
          null,
          0
        )
      }
    })

    // Pass 2: Sung karaoke wipe per character (exact millisecond sweep + singer color!)
    measured.forEach((m) => {
      if (ms <= m.ch.s) return
      const dur = Math.max(1, m.ch.e - m.ch.s)
      const p = m.ch.e > m.ch.s ? Math.min(1, Math.max(0, (ms - m.ch.s) / dur)) : 1
      const vis = getVisualForSingerIds(m.sids, singers, config)
      const x = startX + m.xOff
      const pad = w1 + w2 + 18
      const clipX = x - (m.ci === 0 ? pad : 0)
      const clipRight = x + m.w * p + (p >= 1 ? pad : 0)
      const clipW = Math.max(0, clipRight - clipX)
      if (clipW <= 0) return

      ctx.save()
      ctx.beginPath()
      ctx.rect(clipX, rubyTopY - pad, clipW, baseY - rubyTopY + pad * 2.2)
      ctx.clip()

      const fillG = makeVGrad(ctx, textTopY, baseY, vis.afterStops)
      ctx.font = m.fStr
      drawOutlinedText(
        ctx,
        m.ch.c,
        x,
        baseY,
        fillG,
        vis.afterStroke,
        w1,
        vis.afterStroke2,
        w2,
        vis.afterGlow,
        glowR
      )

      if (m.ch.r) {
        ctx.font = fontStr(famMain, rubySize, Math.min(700, fontWeight), italic)
        const rw = ctx.measureText(m.ch.r).width
        const rx = x + (m.w - rw) / 2
        const rFillG = makeVGrad(ctx, rubyTopY, rubyBaseY, vis.afterStops)
        drawOutlinedText(
          ctx,
          m.ch.r,
          rx,
          rubyBaseY,
          rFillG,
          vis.afterStroke,
          Math.max(3, w1 * 0.55),
          vis.afterStroke2,
          Math.max(1.5, w2 * 0.55),
          vis.afterGlow,
          glowR * 0.6
        )
      }
      ctx.restore()
    })

    // Pass 3: Optional circular chibi singer avatar badges below each segment start
    const avCfg = config.singer_avatars
    if (projectId && avCfg?.enabled) {
      const avSize = Number(avCfg.size ?? 50)
      const avOx = Number(avCfg.offset_x ?? 2)
      const avOy = Number(avCfg.offset_y ?? 14)
      const avGap = Number(avCfg.gap ?? 6)
      const allIds = singers
        .filter((s) => s.id !== "all" && s.name !== "全員" && s.avatar)
        .map((s) => s.id)
      const avSegs: { key: string; ids: string[]; x: number }[] = []
      measured.forEach((m) => {
        if (!m.ch.c || !m.ch.c.trim()) return
        const resolved =
          !m.sids.length || m.sids.includes("all")
            ? allIds
            : m.sids.filter((id) => allIds.includes(id))
        const key = resolved.join("+")
        if (!avSegs.length || avSegs[avSegs.length - 1].key !== key) {
          avSegs.push({ key, ids: resolved, x: startX + m.xOff })
        }
      })
      // Skip repeating the avatar at line start when previous line ended with the same singer(s)
      // without a long instrumental break (>= 4000ms)
      let prevEndKey: string | null = null
      if (pickedPosInAll > 0 && gapBefore < 4000) {
        const prevLn = lines[timedIndices[pickedPosInAll - 1]]
        const prevSegs = prevLn?.segments || []
        for (let k = prevSegs.length - 1; k >= 0; k--) {
          if ((prevSegs[k].text || "").trim()) {
            const pSids = prevSegs[k].singer_ids || ["all"]
            const pResolved =
              !pSids.length || pSids.includes("all")
                ? allIds
                : pSids.filter((id) => allIds.includes(id))
            prevEndKey = pResolved.join("+")
            break
          }
        }
      }

      const drawY = baseY + avOy
      let lastRight = -1e9
      avSegs.forEach((seg, segIdx) => {
        if (!seg.ids.length) return
        if (segIdx === 0 && prevEndKey !== null && seg.key === prevEndKey) return
        let curX = Math.max(seg.x + avOx, lastRight + avGap)
        seg.ids.forEach((sid) => {
          const img = getCachedAvatarImage(projectId, sid, () => {
            drawLiveKaraokeCanvas(canvas, ms, config, parts, projectId)
          })
          if (img) {
            ctx.save()
            ctx.fillStyle = "rgba(0,0,0,0.42)"
            ctx.beginPath()
            ctx.arc(curX + avSize / 2 + 1.5, drawY + avSize / 2 + 2, avSize / 2, 0, Math.PI * 2)
            ctx.fill()
            ctx.drawImage(img, curX, drawY, avSize, avSize)
            ctx.restore()
          }
          curX += avSize + avGap
        })
        lastRight = curX - avGap
      })
    }

    ctx.restore()
  }
}
