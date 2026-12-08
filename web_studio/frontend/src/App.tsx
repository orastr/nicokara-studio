import * as React from "react"
import { cn } from "cn"
import {
  DownloadIcon,
  FileDownIcon,
  ImageIcon,
  MicIcon,
  SendIcon,
  SparklesIcon,
  SubtitlesIcon,
  TypeIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Topbar } from "@/components/studio/Topbar"
import {
  LeftStagePane,
  type QuickJumpMode,
} from "@/components/studio/LeftStagePane"
import { PartsTab } from "@/components/studio/PartsTab"
import { ImportTab } from "@/components/studio/ImportTab"
import { LyricsAiTab } from "@/components/studio/LyricsAiTab"
import { CoverTab } from "@/components/studio/CoverTab"
import { FontSubtitleTab } from "@/components/studio/FontSubtitleTab"
import { SignalTitleTab } from "@/components/studio/SignalTitleTab"
import { ExportTab } from "@/components/studio/ExportTab"
import { BilibiliTab } from "@/components/studio/BilibiliTab"
import { studioApi } from "@/lib/api"
import {
  bustAvatarCache,
  drawLiveKaraokeCanvas,
  findPlayingLineIndex,
} from "@/lib/karaokeCanvas"
import type {
  AudioStem,
  PartsData,
  ProjectSummary,
  RubyPreviewLine,
  SingerAvatarConfig,
  StageMode,
  StudioConfig,
  StudioCoverConfig,
  StudioExportConfig,
  StudioMetaConfig,
  StudioSignalConfig,
  StudioSubtitleConfig,
  StudioTitleOverlayConfig,
  StylePreset,
  SystemInfo,
  TaskInfo,
} from "@/types/studio"

const IDLE_TASK: TaskInfo = {
  id: "",
  kind: "",
  project_id: "",
  label: "空闲",
  status: "idle",
  percent: 0,
  message: "可随时导入新歌、执行 AI 分离打轴或导出完整 NicoKara 材料。",
  logs: [],
}

type StudioTab =
  | "parts"
  | "import"
  | "lyrics"
  | "cover"
  | "font"
  | "signal"
  | "export"
  | "bilibili"

export default function App() {
  const [system, setSystem] = React.useState<SystemInfo | null>(null)
  const [projects, setProjects] = React.useState<ProjectSummary[]>([])
  const [currentId, setCurrentId] = React.useState<string | null>(null)
  const [project, setProject] = React.useState<ProjectSummary | null>(null)
  const [config, setConfig] = React.useState<StudioConfig | null>(null)
  const [lrcText, setLrcText] = React.useState("")
  const [rubyLines, setRubyLines] = React.useState<RubyPreviewLine[]>([])
  const [parts, setParts] = React.useState<PartsData>({ singers: [], lines: [] })

  const [activeTab, setActiveTab] = React.useState<StudioTab>("parts")
  const [wideParts, setWideParts] = React.useState(false)
  const [activePresetKey, setActivePresetKey] = React.useState<string | null>(null)
  const [customPresets, setCustomPresets] = React.useState<Record<string, StylePreset>>(() => {
    try {
      const raw = window.localStorage.getItem("nicokara_custom_presets_v1")
      if (raw) return JSON.parse(raw) as Record<string, StylePreset>
    } catch {
      // ignore storage errors
    }
    return {}
  })

  const [stageMode, setStageModeState] = React.useState<StageMode>("frame")
  const [audioStem, setAudioStemState] = React.useState<AudioStem>("on_vocal")
  const [audioRate, setAudioRateState] = React.useState("1")
  const [autoNext, setAutoNext] = React.useState(true)
  const [stopAtEnd, setStopAtEnd] = React.useState(true)
  const [muted, setMuted] = React.useState(false)
  const [volume, setVolume] = React.useState<number>(() => {
    try {
      const raw = localStorage.getItem("nicokara_stage_volume")
      if (raw !== null && raw !== "") {
        const saved = Number(raw)
        if (Number.isFinite(saved) && saved >= 0 && saved <= 1) return saved
      }
    } catch {
      // ignore storage errors
    }
    return 0.8
  })
  const [isPlaying, setIsPlaying] = React.useState(false)
  const [tMs, setTMs] = React.useState(24200)
  const [previewImgUrl, setPreviewImgUrl] = React.useState<string | null>(null)
  const [stageBusyText, setStageBusyText] = React.useState<string | null>(null)

  const [focusLineIdx, setFocusLineIdx] = React.useState(0)
  const [focusSegIdx, setFocusSegIdx] = React.useState(0)
  const [playingLineIdx, setPlayingLineIdx] = React.useState(-1)

  const [savingConfig, setSavingConfig] = React.useState(false)
  const [savingParts, setSavingParts] = React.useState(false)
  const [avatarVersion, setAvatarVersion] = React.useState<number>(() => Date.now())
  const [task, setTask] = React.useState<TaskInfo>(IDLE_TASK)

  // DOM & Mutable Sync Refs (for 60fps rAF loop & media lockstep without stale closures)
  const videoRef = React.useRef<HTMLVideoElement | null>(null)
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const audioRef = React.useRef<HTMLAudioElement | null>(null)

  const currentIdRef = React.useRef<string | null>(null)
  const projectRef = React.useRef<ProjectSummary | null>(null)
  const configRef = React.useRef<StudioConfig | null>(null)
  const partsRef = React.useRef<PartsData>({ singers: [], lines: [] })
  const stageModeRef = React.useRef<StageMode>("frame")
  const audioStemRef = React.useRef<AudioStem>("on_vocal")
  const audioRateRef = React.useRef("1")
  const mutedRef = React.useRef(false)
  const volumeRef = React.useRef(volume)
  const lastNonZeroVolRef = React.useRef(volume > 0 ? volume : 0.8)
  const tMsRef = React.useRef(24200)
  const draggingSliderRef = React.useRef(false)
  const syncingMediaRef = React.useRef(false)
  const loadedVideoKeyRef = React.useRef("")
  const rafIdRef = React.useRef<number | null>(null)
  const lastUiTickRef = React.useRef(0)
  const playingLineIdxRef = React.useRef(-1)
  const audioStopTimerRef = React.useRef<number | null>(null)
  const previewTimerRef = React.useRef<number | null>(null)
  const previewAbortRef = React.useRef<AbortController | null>(null)
  const previewBlobUrlRef = React.useRef<string | null>(null)
  const taskPollTimerRef = React.useRef<number | null>(null)
  const dialogOpenRef = React.useRef(false)
  const activeTabRef = React.useRef<StudioTab>("parts")
  const focusLineIdxRef = React.useRef(0)
  const focusSegIdxRef = React.useRef(0)
  const autoNextRef = React.useRef(true)
  const stopAtEndRef = React.useRef(true)

  // Keep refs in sync with React state
  currentIdRef.current = currentId
  projectRef.current = project
  configRef.current = config
  partsRef.current = parts
  stageModeRef.current = stageMode
  audioStemRef.current = audioStem
  audioRateRef.current = audioRate
  mutedRef.current = muted
  volumeRef.current = volume
  activeTabRef.current = activeTab
  focusLineIdxRef.current = focusLineIdx
  focusSegIdxRef.current = focusSegIdx
  autoNextRef.current = autoNext
  stopAtEndRef.current = stopAtEnd

  const usesExternalAudio = React.useCallback(
    (mode: StageMode = stageModeRef.current, stem: AudioStem = audioStemRef.current) => {
      if (mode === "frame" || mode === "rendered") return true
      return stem !== "on_vocal"
    },
    []
  )

  const checkStagePlaying = React.useCallback(() => {
    const video = videoRef.current
    const audio = audioRef.current
    if (stageModeRef.current === "frame") {
      return Boolean(audio && !audio.paused)
    }
    if (usesExternalAudio()) {
      return Boolean((video && !video.paused) || (audio && !audio.paused))
    }
    return Boolean(video && !video.paused)
  }, [usesExternalAudio])

  const redrawCanvasAt = React.useCallback((ms: number) => {
    const idx = findPlayingLineIndex(partsRef.current.lines, ms)
    if (idx !== playingLineIdxRef.current) {
      playingLineIdxRef.current = idx
      setPlayingLineIdx(idx)
    }
    if (stageModeRef.current === "mv") {
      drawLiveKaraokeCanvas(canvasRef.current, ms, configRef.current, partsRef.current, currentIdRef.current)
    }
  }, [])

  const renderPreviewNow = React.useCallback(async () => {
    const id = currentIdRef.current
    const cfg = configRef.current
    if (!id || !cfg) return
    if (previewAbortRef.current) previewAbortRef.current.abort()
    const ctrl = new AbortController()
    previewAbortRef.current = ctrl
    setStageBusyText("渲染预览中...")
    try {
      const blob = await studioApi.renderPreview(id, tMsRef.current, cfg, ctrl.signal)
      const url = URL.createObjectURL(blob)
      const old = previewBlobUrlRef.current
      previewBlobUrlRef.current = url
      setPreviewImgUrl(url)
      if (old) URL.revokeObjectURL(old)
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "AbortError")) {
        console.error("Preview error:", e)
      }
    } finally {
      if (previewAbortRef.current === ctrl) {
        setStageBusyText(null)
      }
    }
  }, [])

  const pauseStage = React.useCallback(() => {
    if (audioStopTimerRef.current) {
      window.clearTimeout(audioStopTimerRef.current)
      audioStopTimerRef.current = null
    }
    syncingMediaRef.current = true
    const video = videoRef.current
    const audio = audioRef.current
    if (video && !video.paused) video.pause()
    if (audio && !audio.paused) audio.pause()
    window.setTimeout(() => {
      syncingMediaRef.current = false
    }, 120)
    setIsPlaying(false)
  }, [])

  const startStageTick = React.useCallback(() => {
    if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current)
    const tick = (now: number) => {
      if (!checkStagePlaying()) {
        rafIdRef.current = null
        setIsPlaying(false)
        return
      }
      const video = videoRef.current
      const audio = audioRef.current
      const ext = usesExternalAudio()
      const curSec = ext ? audio?.currentTime || 0 : video?.currentTime || 0

      if (
        stageModeRef.current !== "frame" &&
        ext &&
        video &&
        audio &&
        video.readyState >= 2 &&
        Math.abs(video.currentTime - audio.currentTime) > 0.22
      ) {
        video.currentTime = audio.currentTime
      }

      const ms = Math.round(curSec * 1000)
      tMsRef.current = ms
      if (!draggingSliderRef.current && now - lastUiTickRef.current >= 33) {
        lastUiTickRef.current = now
        setTMs(ms)
      }
      redrawCanvasAt(ms)
      rafIdRef.current = requestAnimationFrame(tick)
    }
    rafIdRef.current = requestAnimationFrame(tick)
  }, [checkStagePlaying, redrawCanvasAt, usesExternalAudio])

  const playStage = React.useCallback(
    (fromSec: number | null = null) => {
      if (!currentIdRef.current) return
      if (audioStopTimerRef.current) {
        window.clearTimeout(audioStopTimerRef.current)
        audioStopTimerRef.current = null
      }
      const rate = Number(audioRateRef.current || 1)
      const video = videoRef.current
      const audio = audioRef.current
      const targetSec =
        fromSec != null ? Math.max(0, fromSec) : Math.max(0, tMsRef.current / 1000)
      syncingMediaRef.current = true

      if (stageModeRef.current === "mv" || stageModeRef.current === "rendered") {
        if (video) {
          video.playbackRate = rate
          if (fromSec != null || Math.abs(video.currentTime - targetSec) > 0.15) {
            try {
              video.currentTime = targetSec
            } catch {
              // ignore seek before ready
            }
          }
        }
        if (usesExternalAudio()) {
          if (video) {
            video.muted = true
            video.volume = volumeRef.current
          }
          if (audio) {
            audio.volume = volumeRef.current
            audio.muted = mutedRef.current
            audio.playbackRate = rate
            try {
              audio.currentTime = targetSec
            } catch {
              // ignore seek before ready
            }
          }
          video?.play().catch(() => {})
          audio?.play().catch(() => {})
        } else {
          if (audio && !audio.paused) audio.pause()
          if (video) {
            video.volume = volumeRef.current
            video.muted = mutedRef.current
            video.play().catch(() => {})
          }
        }
      } else {
        if (video && !video.paused) video.pause()
        if (audio) {
          audio.volume = volumeRef.current
          audio.muted = mutedRef.current
          audio.playbackRate = rate
          try {
            audio.currentTime = targetSec
          } catch {
            // ignore seek before ready
          }
          audio.play().catch(() => {})
        }
      }

      window.setTimeout(() => {
        syncingMediaRef.current = false
      }, 150)
      setIsPlaying(true)
      startStageTick()
    },
    [startStageTick, usesExternalAudio]
  )

  const toggleStagePlay = React.useCallback(() => {
    if (checkStagePlaying()) pauseStage()
    else playStage()
  }, [checkStagePlaying, pauseStage, playStage])

  const setStageMode = React.useCallback(
    (requestedMode: StageMode) => {
      const proj = projectRef.current
      if (!proj) return
      let mode = requestedMode
      if (mode === "mv" && !proj.has_video) mode = "frame"
      if (mode === "rendered" && !proj.has_rendered_video) mode = "frame"

      pauseStage()
      stageModeRef.current = mode
      setStageModeState(mode)

      if (mode === "frame") {
        if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current)
        previewTimerRef.current = window.setTimeout(() => {
          renderPreviewNow()
        }, 0)
        return
      }

      const video = videoRef.current
      const id = currentIdRef.current
      if (video && id) {
        const key = `${id}|${mode}`
        if (loadedVideoKeyRef.current !== key) {
          loadedVideoKeyRef.current = key
          setStageBusyText("加载视频中...")
          video.src = `/api/projects/${encodeURIComponent(id)}/video?source=${encodeURIComponent(mode)}`
          const onMeta = () => {
            setStageBusyText(null)
            try {
              video.currentTime = Math.max(0, tMsRef.current / 1000)
            } catch {
              // ignore
            }
            redrawCanvasAt(tMsRef.current)
          }
          const onErr = () => {
            setStageBusyText(null)
          }
          video.addEventListener("loadedmetadata", onMeta, { once: true })
          video.addEventListener("error", onErr, { once: true })
          video.load()
        } else {
          try {
            video.currentTime = Math.max(0, tMsRef.current / 1000)
          } catch {
            // ignore
          }
        }
        video.playbackRate = Number(audioRateRef.current || 1)
      }

      redrawCanvasAt(tMsRef.current)
    },
    [pauseStage, redrawCanvasAt, renderPreviewNow]
  )

  const schedulePreview = React.useCallback(
    (immediate = false, editKind: "cover" | "style" | false = false) => {
      if (!currentIdRef.current || !configRef.current) return
      if (stageModeRef.current === "mv") {
        if (editKind === "cover") {
          setStageMode("frame")
          return
        }
        redrawCanvasAt(tMsRef.current)
        return
      }
      if (stageModeRef.current !== "frame") {
        if (editKind) setStageMode("frame")
        return
      }
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current)
      previewTimerRef.current = window.setTimeout(
        () => {
          renderPreviewNow()
        },
        immediate ? 0 : 220
      )
    },
    [redrawCanvasAt, renderPreviewNow, setStageMode]
  )

  const setPreviewTime = React.useCallback(
    (ms: number, renderStatic = true) => {
      const maxMs = projectRef.current?.duration_ms || 240000
      const clamped = Math.max(0, Math.min(maxMs, Math.round(ms)))
      tMsRef.current = clamped
      setTMs(clamped)
      const sec = clamped / 1000
      const video = videoRef.current
      const audio = audioRef.current
      if (stageModeRef.current !== "frame" && video && video.readyState >= 1) {
        try {
          video.currentTime = sec
        } catch {
          // ignore
        }
      }
      if (audio && audio.readyState >= 1) {
        try {
          audio.currentTime = sec
        } catch {
          // ignore
        }
      }
      redrawCanvasAt(clamped)
      if (stageModeRef.current === "frame" && renderStatic) {
        schedulePreview(true)
      }
    },
    [redrawCanvasAt, schedulePreview]
  )

  const loadAudioStem = React.useCallback(
    (stem: AudioStem, preservePlayback = true) => {
      const id = currentIdRef.current
      if (!id) return
      const wasPlaying = preservePlayback && checkStagePlaying()
      const curSec = tMsRef.current / 1000
      pauseStage()
      audioStemRef.current = stem
      setAudioStemState(stem)
      const audio = audioRef.current
      if (audio) {
        audio.src = `/api/projects/${encodeURIComponent(id)}/audio?stem=${encodeURIComponent(stem)}&v=${Date.now()}`
        audio.playbackRate = Number(audioRateRef.current || 1)
        if (wasPlaying) {
          audio.addEventListener("canplay", () => playStage(curSec), { once: true })
          if (!usesExternalAudio(stageModeRef.current, stem)) {
            playStage(curSec)
          }
        }
      }
    },
    [checkStagePlaying, pauseStage, playStage, usesExternalAudio]
  )

  const loadProject = React.useCallback(
    async (id: string) => {
      pauseStage()
      currentIdRef.current = id
      setCurrentId(id)
      loadedVideoKeyRef.current = ""
      setActivePresetKey(null)

      try {
        const proj = await studioApi.getProject(id)
        projectRef.current = proj
        configRef.current = proj.config
        setProject(proj)
        setConfig(proj.config)
        setLrcText(proj.lrc_text || "")
        setRubyLines(proj.ruby_lines || [])

        // Default stem: vocals when stems exist (easier to identify singers)
        const defaultStem: AudioStem = proj.has_stems ? "vocals" : "on_vocal"
        loadAudioStem(defaultStem, false)

        const partsData = await studioApi.getParts(id)
        partsRef.current = partsData
        setParts(partsData)
        setFocusLineIdx(0)
        setFocusSegIdx(0)
        focusLineIdxRef.current = 0
        focusSegIdxRef.current = 0

        const firstTimed = (proj.ruby_lines || []).find((l) => l.start_ms != null)
        const defaultT =
          firstTimed && firstTimed.start_ms != null && firstTimed.start_ms > 2200
            ? firstTimed.start_ms - 1800
            : 5000
        tMsRef.current = defaultT
        setTMs(defaultT)

        const defaultMode: StageMode = proj.has_video
          ? "mv"
          : proj.has_rendered_video
            ? "rendered"
            : "frame"
        setStageMode(defaultMode)
      } catch (e) {
        toast.error(`加载工程失败: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
    [loadAudioStem, pauseStage, setStageMode]
  )

  const refreshProjects = React.useCallback(
    async (selectId?: string) => {
      try {
        const list = await studioApi.listProjects()
        setProjects(list)
        const target =
          selectId ||
          (currentIdRef.current &&
          list.some((p) => p.id === currentIdRef.current)
            ? currentIdRef.current
            : list[0]?.id)
        if (target) {
          await loadProject(target)
        }
      } catch (e) {
        toast.error(`获取工程列表失败: ${e instanceof Error ? e.message : String(e)}`)
      }
    },
    [loadProject]
  )

  const startPollingTask = React.useCallback(
    (taskId: string, onDone?: (t: TaskInfo) => void) => {
      if (taskPollTimerRef.current) window.clearInterval(taskPollTimerRef.current)
      const poll = async () => {
        try {
          const t = await studioApi.getTask(taskId)
          setTask(t)
          if (t.status === "done" || t.status === "error") {
            if (taskPollTimerRef.current) {
              window.clearInterval(taskPollTimerRef.current)
              taskPollTimerRef.current = null
            }
            if (t.status === "done" && onDone) onDone(t)
            if (t.status === "error") {
              toast.error(t.message || "后台任务执行失败")
            }
          }
        } catch (e) {
          console.error(e)
        }
      }
      poll()
      taskPollTimerRef.current = window.setInterval(poll, 1200)
    },
    []
  )

  // Initial boot
  React.useEffect(() => {
    let mounted = true
    ;(async () => {
      try {
        const sysInfo = await studioApi.getSystem()
        if (!mounted) return
        setSystem(sysInfo)
        await refreshProjects()
      } catch (e) {
        toast.error(`初始化失败: ${e instanceof Error ? e.message : String(e)}`)
      }
    })()

    return () => {
      mounted = false
      if (rafIdRef.current) cancelAnimationFrame(rafIdRef.current)
      if (previewTimerRef.current) window.clearTimeout(previewTimerRef.current)
      if (audioStopTimerRef.current) window.clearTimeout(audioStopTimerRef.current)
      if (taskPollTimerRef.current) window.clearInterval(taskPollTimerRef.current)
      if (previewAbortRef.current) previewAbortRef.current.abort()
      if (previewBlobUrlRef.current) URL.revokeObjectURL(previewBlobUrlRef.current)
    }
  }, [refreshProjects])

  // Redraw live karaoke canvas whenever config, parts, or stageMode changes
  React.useEffect(() => {
    if (stageMode === "mv") {
      drawLiveKaraokeCanvas(canvasRef.current, tMsRef.current, config, parts, currentId)
    }
  }, [config, parts, stageMode, currentId])

  // Native <audio> & <video> event listeners to maintain lockstep sync
  React.useEffect(() => {
    const stageVideo = videoRef.current
    const partsAudio = audioRef.current
    if (!stageVideo || !partsAudio) return

    const onEnded = () => pauseStage()
    const onAudioPlay = () => {
      if (syncingMediaRef.current) return
      if (stageModeRef.current !== "frame") {
        syncingMediaRef.current = true
        stageVideo.muted = true
        stageVideo.playbackRate = partsAudio.playbackRate
        try {
          stageVideo.currentTime = partsAudio.currentTime
        } catch {
          // ignore
        }
        stageVideo.play().catch(() => {})
        window.setTimeout(() => {
          syncingMediaRef.current = false
        }, 120)
      }
      setIsPlaying(true)
      startStageTick()
    }
    const onAudioPause = () => {
      if (syncingMediaRef.current) return
      if (
        stageModeRef.current !== "frame" &&
        usesExternalAudio() &&
        !stageVideo.paused
      ) {
        syncingMediaRef.current = true
        stageVideo.pause()
        window.setTimeout(() => {
          syncingMediaRef.current = false
        }, 120)
      }
      setIsPlaying(checkStagePlaying())
    }
    const onAudioSeeked = () => {
      if (syncingMediaRef.current) return
      const ms = Math.round(partsAudio.currentTime * 1000)
      tMsRef.current = ms
      setTMs(ms)
      if (stageModeRef.current !== "frame" && stageVideo.readyState >= 1) {
        try {
          stageVideo.currentTime = partsAudio.currentTime
        } catch {
          // ignore
        }
      }
      redrawCanvasAt(ms)
    }

    stageVideo.addEventListener("ended", onEnded)
    partsAudio.addEventListener("ended", onEnded)
    partsAudio.addEventListener("play", onAudioPlay)
    partsAudio.addEventListener("pause", onAudioPause)
    partsAudio.addEventListener("seeked", onAudioSeeked)

    return () => {
      stageVideo.removeEventListener("ended", onEnded)
      partsAudio.removeEventListener("ended", onEnded)
      partsAudio.removeEventListener("play", onAudioPlay)
      partsAudio.removeEventListener("pause", onAudioPause)
      partsAudio.removeEventListener("seeked", onAudioSeeked)
    }
  }, [checkStagePlaying, pauseStage, redrawCanvasAt, startStageTick, usesExternalAudio])

  // Play a specific lyric line for parts tagging
  const playLineAudio = React.useCallback(
    (lineIdx: number) => {
      const ln = partsRef.current.lines[lineIdx]
      if (!ln || ln.start_ms == null) return
      if (audioStopTimerRef.current) {
        window.clearTimeout(audioStopTimerRef.current)
        audioStopTimerRef.current = null
      }
      const startSec = Math.max(0, (ln.start_ms - 180) / 1000)
      const endSec = ln.end_ms ? (ln.end_ms + 120) / 1000 : startSec + 4.0
      const rate = Number(audioRateRef.current || 1)

      const startMs = Math.round(startSec * 1000)
      tMsRef.current = startMs
      setTMs(startMs)

      playStage(startSec)
      redrawCanvasAt(ln.start_ms + 300)

      if (stageModeRef.current === "frame") {
        tMsRef.current = ln.start_ms + 500
        setTMs(ln.start_ms + 500)
        schedulePreview(true)
      }

      if (stopAtEndRef.current) {
        const durMs = Math.max(600, ((endSec - startSec) * 1000) / rate)
        audioStopTimerRef.current = window.setTimeout(() => {
          pauseStage()
        }, durMs)
      }
    },
    [pauseStage, playStage, redrawCanvasAt, schedulePreview]
  )

  const assignSingerToSegment = React.useCallback(
    (lineIdx: number, segIdx: number, singerId: string, multiMode = false) => {
      const curParts = partsRef.current
      const targetLine = curParts.lines[lineIdx]
      if (!targetLine || !targetLine.segments[segIdx]) return

      const nextLines = curParts.lines.map((ln, li) => {
        if (li !== lineIdx) return ln
        const nextSegs = ln.segments.map((seg, si) => {
          if (si !== segIdx) return seg
          let nextIds: string[]
          if (!multiMode || singerId === "all") {
            nextIds = [singerId]
          } else {
            const cur = seg.singer_ids.filter((id) => id !== "all")
            const pos = cur.indexOf(singerId)
            if (pos >= 0) {
              cur.splice(pos, 1)
              nextIds = cur.length ? cur : ["all"]
            } else {
              nextIds = [...cur, singerId]
            }
          }
          return { ...seg, singer_ids: nextIds }
        })
        return { ...ln, segments: nextSegs }
      })

      const nextParts: PartsData = { ...curParts, lines: nextLines }
      partsRef.current = nextParts
      setParts(nextParts)
      redrawCanvasAt(tMsRef.current)

      if (!multiMode && autoNextRef.current) {
        if (segIdx + 1 < targetLine.segments.length) {
          focusLineIdxRef.current = lineIdx
          focusSegIdxRef.current = segIdx + 1
          setFocusLineIdx(lineIdx)
          setFocusSegIdx(segIdx + 1)
        } else if (lineIdx + 1 < nextLines.length) {
          focusLineIdxRef.current = lineIdx + 1
          focusSegIdxRef.current = 0
          setFocusLineIdx(lineIdx + 1)
          setFocusSegIdx(0)
          playLineAudio(lineIdx + 1)
        }
      }
    },
    [playLineAudio, redrawCanvasAt]
  )

  // Global keyboard shortcuts (disabled while typing or when a Dialog is open)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (dialogOpenRef.current) return
      const active = document.activeElement as HTMLElement | null
      const tag = (active?.tagName || "").toLowerCase()
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        active?.isContentEditable ||
        active?.getAttribute("role") === "combobox"
      ) {
        return
      }

      if (e.code === "Space") {
        e.preventDefault()
        if (checkStagePlaying()) {
          pauseStage()
        } else if (
          activeTabRef.current === "parts" &&
          partsRef.current.lines.length > 0
        ) {
          playLineAudio(focusLineIdxRef.current)
        } else {
          playStage()
        }
        return
      }

      if (activeTabRef.current !== "parts") return
      if (!partsRef.current.lines.length) return

      if (e.key === "ArrowDown") {
        e.preventDefault()
        const nextIdx = Math.min(
          partsRef.current.lines.length - 1,
          focusLineIdxRef.current + 1
        )
        focusLineIdxRef.current = nextIdx
        focusSegIdxRef.current = 0
        setFocusLineIdx(nextIdx)
        setFocusSegIdx(0)
        playLineAudio(nextIdx)
      } else if (e.key === "ArrowUp") {
        e.preventDefault()
        const nextIdx = Math.max(0, focusLineIdxRef.current - 1)
        focusLineIdxRef.current = nextIdx
        focusSegIdxRef.current = 0
        setFocusLineIdx(nextIdx)
        setFocusSegIdx(0)
        playLineAudio(nextIdx)
      } else {
        const m = /^Digit([1-9])$/.exec(e.code)
        if (m) {
          const idx = Number(m[1]) - 1
          const singer = partsRef.current.singers[idx]
          if (singer) {
            e.preventDefault()
            assignSingerToSegment(
              focusLineIdxRef.current,
              focusSegIdxRef.current,
              singer.id,
              e.shiftKey
            )
          }
        }
      }
    }

    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [assignSingerToSegment, checkStagePlaying, pauseStage, playLineAudio, playStage])

  // Config mutators
  const updateConfigSection = React.useCallback(
    <K extends keyof StudioConfig>(
      section: K,
      patch: Partial<StudioConfig[K]>,
      editKind: "cover" | "style" | false = "style"
    ) => {
      setConfig((prev) => {
        if (!prev) return prev
        const next: StudioConfig = {
          ...prev,
          [section]: {
            ...(prev[section] as Record<string, unknown>),
            ...(patch as Record<string, unknown>),
          },
        }
        configRef.current = next
        return next
      })
      if (section === "subtitle" || section === "signal" || section === "title_overlay") {
        setActivePresetKey("custom")
      }
      if (editKind !== false) {
        schedulePreview(false, editKind)
      }
    },
    [schedulePreview]
  )

  const handleApplyPreset = (key: string, p: StylePreset) => {
    if (!configRef.current) return
    setActivePresetKey(key)
    setConfig((prev) => {
      if (!prev) return prev
      const next: StudioConfig = {
        ...prev,
        subtitle: {
          ...prev.subtitle,
          before_text: p.before_text,
          before_stroke: p.before_stroke,
          before_stroke2: p.before_stroke2,
          after_text: p.after_text,
          after_grad_enabled: p.after_grad_enabled,
          after_grad_start: p.after_grad_start,
          after_grad_end: p.after_grad_end,
          after_stroke: p.after_stroke,
          after_stroke2: p.after_stroke2,
          after_glow: p.after_glow,
        },
        signal: {
          ...prev.signal,
          lit_fill_color: p.lit_fill,
          lit_stroke_color: p.lit_stroke,
        },
        title_overlay: {
          ...prev.title_overlay,
          title_color: p.title_color,
          credits_color: p.credits_color,
        },
        cover: {
          ...prev.cover,
          bg_tint: p.bg_tint,
        },
      }
      configRef.current = next
      return next
    })
    schedulePreview(true, "style")
  }

  const handleSaveCustomPreset = (name: string, preset: StylePreset) => {
    const key = `custom_${Date.now()}`
    const next = { ...customPresets, [key]: { ...preset, name } }
    setCustomPresets(next)
    try {
      window.localStorage.setItem("nicokara_custom_presets_v1", JSON.stringify(next))
    } catch {
      // ignore
    }
    handleApplyPreset(key, { ...preset, name })
    toast.success(`已保存自定义预设「${name}」`)
  }

  const handleDeleteCustomPreset = (key: string) => {
    const next = { ...customPresets }
    const removed = next[key]
    delete next[key]
    setCustomPresets(next)
    try {
      window.localStorage.setItem("nicokara_custom_presets_v1", JSON.stringify(next))
    } catch {
      // ignore
    }
    if (activePresetKey === key) setActivePresetKey("custom")
    if (removed) toast.info(`已删除预设「${removed.name}」`)
  }

  // Topbar actions
  const handleQuickSave = async () => {
    if (!currentId || !config) return
    setSavingConfig(true)
    try {
      await studioApi.saveConfig(currentId, config)
      const msg = "已保存当前样式并更新 .yurika 工程文件。"
      setTask((prev) => ({ ...prev, message: msg }))
      toast.success(msg)
    } catch (e) {
      toast.error(`保存工程失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingConfig(false)
    }
  }

  const handleOpenGui = async (kind: "sug" | "yurika") => {
    if (!currentId) return
    try {
      await studioApi.openGui(currentId, kind)
      toast.success(
        kind === "sug" ? "已启动 Lin-K Lyrics (SUG)" : "已启动 Lin-K Lyrics (字幕工程)"
      )
    } catch (e) {
      toast.error(`打开 GUI 失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleOpenFolder = async () => {
    if (!currentId) return
    try {
      await studioApi.openFolder(currentId)
    } catch (e) {
      toast.error(`打开目录失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // Parts actions
  const handleSaveParts = async () => {
    if (!currentId) return
    setSavingParts(true)
    try {
      const res = await studioApi.saveParts(currentId, partsRef.current)
      const proj = await studioApi.getProject(currentId)
      projectRef.current = proj
      configRef.current = proj.config
      setProject(proj)
      setConfig(proj.config)
      const msg = `已写入多人分唱至 ${res.patched.join(" / ")}（含 ${res.combos} 个双/多人合唱配色），预览已刷新！`
      setTask((prev) => ({ ...prev, message: msg }))
      toast.success(msg)
      redrawCanvasAt(tMsRef.current)
      if (stageModeRef.current === "frame") schedulePreview(true)
    } catch (e) {
      toast.error(`保存分唱失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingParts(false)
    }
  }

  const handleAddSinger = (singer: {
    name: string
    short: string
    color: string
  }) => {
    setParts((prev) => {
      const id = `singer_${Date.now() % 100000}`
      const next: PartsData = {
        ...prev,
        singers: [
          ...prev.singers,
          {
            id,
            name: singer.name,
            short: singer.short,
            color: singer.color,
            stroke: "#222233",
            key: String(prev.singers.length + 1),
          },
        ],
      }
      partsRef.current = next
      return next
    })
    toast.success(`已添加角色「${singer.name}」`)
  }

  const handleChangeSingerColor = (singerId: string, color: string) => {
    setParts((prev) => {
      const next: PartsData = {
        ...prev,
        singers: prev.singers.map((s) =>
          s.id === singerId ? { ...s, color } : s
        ),
      }
      partsRef.current = next
      return next
    })
    redrawCanvasAt(tMsRef.current)
  }

  const handleUploadSingerAvatar = async (singerId: string, file: File) => {
    const pid = currentIdRef.current
    if (!pid) return
    const target = partsRef.current.singers.find((s) => s.id === singerId)
    try {
      const res = await studioApi.uploadSingerAvatar(pid, singerId, file, {
        name: target?.name,
        short: target?.short,
        color: target?.color,
      })
      configRef.current = res.config
      setConfig(res.config)
      setParts((prev) => {
        const next: PartsData = {
          ...prev,
          singers: prev.singers.map((s) =>
            s.id === singerId ? { ...s, avatar: res.avatar } : s
          ),
        }
        partsRef.current = next
        return next
      })
      bustAvatarCache(pid, singerId, res.version)
      setAvatarVersion(res.version)
      redrawCanvasAt(tMsRef.current)
      if (stageModeRef.current === "frame") schedulePreview(true)
      toast.success(`已为「${target?.name || singerId}」一键裁圆并存入角色素材库`)
    } catch (e) {
      toast.error(`角色头像裁圆失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleDeleteSingerAvatar = async (singerId: string) => {
    const pid = currentIdRef.current
    if (!pid) return
    const target = partsRef.current.singers.find((s) => s.id === singerId)
    try {
      const res = await studioApi.deleteSingerAvatar(pid, singerId)
      configRef.current = res.config
      setConfig(res.config)
      setParts((prev) => {
        const next: PartsData = {
          ...prev,
          singers: prev.singers.map((s) => {
            if (s.id !== singerId) return s
            const copy = { ...s }
            delete copy.avatar
            return copy
          }),
        }
        partsRef.current = next
        return next
      })
      const ver = Date.now()
      bustAvatarCache(pid, singerId, ver)
      setAvatarVersion(ver)
      redrawCanvasAt(tMsRef.current)
      if (stageModeRef.current === "frame") schedulePreview(true)
      toast.info(`已移除「${target?.name || singerId}」的小圆圈头像`)
    } catch (e) {
      toast.error(`移除角色头像失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleUpdateSingerAvatars = (patch: Partial<SingerAvatarConfig>) => {
    updateConfigSection("singer_avatars", patch, "style")
    window.setTimeout(() => redrawCanvasAt(tMsRef.current), 0)
  }

  const handleSplitLine = (lineIdx: number, segmentsText: string[]) => {
    setParts((prev) => {
      const nextLines = prev.lines.map((ln, li) => {
        if (li !== lineIdx) return ln
        return {
          ...ln,
          segments: segmentsText.map((txt, idx) => ({
            text: txt,
            singer_ids: ln.segments[idx]?.singer_ids
              ? [...ln.segments[idx].singer_ids]
              : ["all"],
          })),
        }
      })
      const next: PartsData = { ...prev, lines: nextLines }
      partsRef.current = next
      return next
    })
    focusLineIdxRef.current = lineIdx
    focusSegIdxRef.current = 0
    setFocusLineIdx(lineIdx)
    setFocusSegIdx(0)
    redrawCanvasAt(tMsRef.current)
    toast.success(`已拆分为 ${segmentsText.length} 个片段`)
  }

  const handleQuickJump = (mode: QuickJumpMode) => {
    const lines = rubyLines.filter((l) => l.start_ms != null)
    const dur = project?.duration_ms || 240000
    if (mode === "intro") setPreviewTime(5000)
    else if (mode === "leadin")
      setPreviewTime(lines.length ? Math.max(0, lines[0].start_ms! - 1800) : 24000)
    else if (mode === "verse1")
      setPreviewTime(lines.length ? lines[0].start_ms! + 900 : 27000)
    else if (mode === "mid")
      setPreviewTime(
        lines.length > 10
          ? lines[Math.floor(lines.length * 0.35)].start_ms! + 900
          : Math.floor(dur * 0.35)
      )
    else if (mode === "late")
      setPreviewTime(
        lines.length > 15
          ? lines[Math.floor(lines.length * 0.65)].start_ms! + 900
          : Math.floor(dur * 0.68)
      )
  }

  const applyVolumeToMedia = React.useCallback((vol: number, isMuted: boolean) => {
    if (audioRef.current) {
      audioRef.current.volume = vol
      audioRef.current.muted = isMuted
    }
    if (videoRef.current) {
      videoRef.current.volume = vol
      videoRef.current.muted = usesExternalAudio() ? true : isMuted
    }
  }, [usesExternalAudio])

  React.useEffect(() => {
    applyVolumeToMedia(volume, muted)
  }, [volume, muted, stageMode, audioStem, applyVolumeToMedia])

  const handleChangeVolume = (nextVol: number) => {
    const clamped = Math.max(0, Math.min(1, nextVol))
    if (clamped > 0) {
      lastNonZeroVolRef.current = clamped
    }
    const nextMuted = clamped <= 0.001
    volumeRef.current = clamped
    mutedRef.current = nextMuted
    setVolume(clamped)
    setMuted(nextMuted)
    try {
      localStorage.setItem("nicokara_stage_volume", String(clamped))
    } catch {
      // ignore
    }
    applyVolumeToMedia(clamped, nextMuted)
  }

  const handleToggleMute = () => {
    const currentlyMuted = mutedRef.current || volumeRef.current <= 0.001
    if (currentlyMuted) {
      const restored = volumeRef.current > 0.001 ? volumeRef.current : lastNonZeroVolRef.current
      volumeRef.current = restored
      mutedRef.current = false
      setVolume(restored)
      setMuted(false)
      applyVolumeToMedia(restored, false)
    } else {
      mutedRef.current = true
      setMuted(true)
      applyVolumeToMedia(volumeRef.current, true)
    }
  }

  const handleChangeRate = (rateStr: string) => {
    audioRateRef.current = rateStr
    setAudioRateState(rateStr)
    const r = Number(rateStr || 1)
    if (audioRef.current) audioRef.current.playbackRate = r
    if (videoRef.current) videoRef.current.playbackRate = r
  }

  const stemNameMap: Record<AudioStem, string> = {
    on_vocal: "原唱",
    vocals: "纯人声",
    lead_vocal: "纯主唱",
  }
  const stemLabel = stemNameMap[audioStem] || audioStem
  const audioSyncHint =
    stageMode === "mv"
      ? usesExternalAudio(stageMode, audioStem)
        ? `声画同步：MV + ${stemLabel}`
        : "声画同步：MV 原声"
      : stageMode === "rendered"
        ? `成品预览 + ${stemLabel}`
        : `静态字幕精确帧 (${stemLabel})`

  const gpuLabel = system ? (system.gpu ? `GPU: ${system.gpu}` : "CPU 模式") : "检测 GPU..."

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <Topbar
        gpuLabel={gpuLabel}
        projects={projects}
        currentId={currentId}
        savingConfig={savingConfig}
        onSelectProject={loadProject}
        onRefreshProjects={() => refreshProjects()}
        onOpenGuiSug={() => handleOpenGui("sug")}
        onOpenGuiYurika={() => handleOpenGui("yurika")}
        onOpenFolder={handleOpenFolder}
        onQuickSave={handleQuickSave}
      />

      <main
        className={cn(
          "grid flex-1 min-h-0 overflow-hidden transition-[grid-template-columns] duration-200",
          wideParts
            ? "grid-cols-[minmax(360px,0.78fr)_minmax(620px,1.5fr)]"
            : "grid-cols-[minmax(500px,1.3fr)_minmax(420px,1fr)]"
        )}
      >
        <LeftStagePane
          project={project}
          config={config}
          stageMode={stageMode}
          isPlaying={isPlaying}
          muted={muted}
          volume={volume}
          audioSyncHint={audioSyncHint}
          tMs={tMs}
          durationMs={project?.duration_ms || 240000}
          previewImgUrl={previewImgUrl}
          stageBusyText={stageBusyText}
          presets={system?.presets || {}}
          customPresets={customPresets}
          activePresetKey={activePresetKey}
          task={task}
          videoRef={videoRef}
          canvasRef={canvasRef}
          onTogglePlay={toggleStagePlay}
          onToggleMute={handleToggleMute}
          onChangeVolume={handleChangeVolume}
          onChangeStageMode={setStageMode}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
          onDialogOpenChange={(open) => {
            dialogOpenRef.current = open
          }}
          onSeekTimeline={(ms) => {
            tMsRef.current = ms
            setTMs(ms)
            const sec = ms / 1000
            if (stageModeRef.current !== "frame" && videoRef.current && videoRef.current.readyState >= 1) {
              try {
                videoRef.current.currentTime = sec
              } catch {
                // ignore
              }
            }
            if (audioRef.current && audioRef.current.readyState >= 1) {
              try {
                audioRef.current.currentTime = sec
              } catch {
                // ignore
              }
            }
            redrawCanvasAt(ms)
            if (stageModeRef.current === "frame") schedulePreview(false)
          }}
          onTimelineDragStart={() => {
            draggingSliderRef.current = true
          }}
          onTimelineDragEnd={() => {
            draggingSliderRef.current = false
          }}
          onRenderFrameClick={() => {
            if (stageModeRef.current !== "frame") setStageMode("frame")
            else renderPreviewNow()
          }}
          onQuickJump={handleQuickJump}
          onApplyPreset={handleApplyPreset}
        />

        {/* Right Pane: 7 Studio Control Tabs */}
        <aside className="flex h-full min-h-0 flex-col overflow-hidden bg-card">
          <Tabs
            value={activeTab}
            onValueChange={(v) => setActiveTab(v as StudioTab)}
            className="flex h-full min-h-0 flex-col gap-0"
          >
            <div className="shrink-0 border-b border-border bg-studio-surface/70 px-1.5 pt-1.5">
              <TabsList
                variant="line"
                className="grid w-full grid-cols-8 h-9 gap-0 p-0"
              >
                <TabsTrigger value="parts" className="text-[11px] gap-1 px-0.5">
                  <MicIcon className="size-3.5 hidden 2xl:block" />
                  分唱标注
                </TabsTrigger>
                <TabsTrigger value="import" className="text-[11px] gap-1 px-0.5">
                  <DownloadIcon className="size-3.5 hidden 2xl:block" />
                  导入歌曲
                </TabsTrigger>
                <TabsTrigger value="lyrics" className="text-[11px] gap-1 px-0.5">
                  <SubtitlesIcon className="size-3.5 hidden 2xl:block" />
                  歌词/AI
                </TabsTrigger>
                <TabsTrigger value="cover" className="text-[11px] gap-1 px-0.5">
                  <ImageIcon className="size-3.5 hidden 2xl:block" />
                  封面背景
                </TabsTrigger>
                <TabsTrigger value="font" className="text-[11px] gap-1 px-0.5">
                  <TypeIcon className="size-3.5 hidden 2xl:block" />
                  字体字幕
                </TabsTrigger>
                <TabsTrigger value="signal" className="text-[11px] gap-1 px-0.5">
                  <SparklesIcon className="size-3.5 hidden 2xl:block" />
                  导唱标题
                </TabsTrigger>
                <TabsTrigger value="export" className="text-[11px] gap-1 px-0.5">
                  <FileDownIcon className="size-3.5 hidden 2xl:block" />
                  导出材料
                </TabsTrigger>
                <TabsTrigger value="bilibili" className="text-[11px] gap-1 px-0.5">
                  <SendIcon className="size-3.5 hidden 2xl:block" />
                  B站投稿
                </TabsTrigger>
              </TabsList>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3.5 pb-8">
              {/* forceMount keeps #partsAudio mounted across tab switches for continuous synced playback */}
              <TabsContent
                value="parts"
                forceMount
                className="m-0 data-[state=inactive]:hidden"
              >
                <PartsTab
                  projectId={currentId}
                  parts={parts}
                  singerAvatars={config?.singer_avatars}
                  avatarVersion={avatarVersion}
                  hasProject={Boolean(currentId)}
                  savingParts={savingParts}
                  wideParts={wideParts}
                  audioStem={audioStem}
                  audioRate={audioRate}
                  autoNext={autoNext}
                  stopAtEnd={stopAtEnd}
                  focusLineIdx={focusLineIdx}
                  focusSegIdx={focusSegIdx}
                  playingLineIdx={playingLineIdx}
                  audioRef={audioRef}
                  onToggleWideParts={() => setWideParts((v) => !v)}
                  onSaveParts={handleSaveParts}
                  onChangeStem={(stem) => loadAudioStem(stem, true)}
                  onChangeRate={handleChangeRate}
                  onChangeAutoNext={setAutoNext}
                  onChangeStopAtEnd={setStopAtEnd}
                  onAddSinger={handleAddSinger}
                  onChangeSingerColor={handleChangeSingerColor}
                  onUploadSingerAvatar={handleUploadSingerAvatar}
                  onDeleteSingerAvatar={handleDeleteSingerAvatar}
                  onUpdateSingerAvatars={handleUpdateSingerAvatars}
                  onFocusSegment={(li, si) => {
                    focusLineIdxRef.current = li
                    focusSegIdxRef.current = si
                    setFocusLineIdx(li)
                    setFocusSegIdx(si)
                  }}
                  onPlayLine={playLineAudio}
                  onAssignSinger={assignSingerToSegment}
                  onSplitLine={handleSplitLine}
                  onDialogOpenChange={(open) => {
                    dialogOpenRef.current = open
                  }}
                />
              </TabsContent>

              <TabsContent value="import" className="m-0">
                <ImportTab
                  currentId={currentId}
                  onStartTask={startPollingTask}
                  onRefreshProjects={refreshProjects}
                  onReloadCurrent={() => {
                    if (currentIdRef.current) loadProject(currentIdRef.current)
                  }}
                  onCoverUploaded={() => schedulePreview(true, "cover")}
                />
              </TabsContent>

              <TabsContent value="lyrics" className="m-0">
                <LyricsAiTab
                  currentId={currentId}
                  lrcText={lrcText}
                  rubyLines={rubyLines}
                  exportConfig={config?.export || null}
                  onChangeLrcText={setLrcText}
                  onUpdateRubyLines={(lines: RubyPreviewLine[]) => setRubyLines(lines)}
                  onUpdateExportConfig={(patch: Partial<StudioExportConfig>) =>
                    updateConfigSection("export", patch, false)
                  }
                  onJumpToTime={(ms) => setPreviewTime(ms)}
                  onLyricsSaved={(msg) => {
                    setTask((prev) => ({ ...prev, message: msg }))
                    schedulePreview(true)
                  }}
                  onStartTask={startPollingTask}
                  onReloadCurrent={() => {
                    if (currentIdRef.current) loadProject(currentIdRef.current)
                  }}
                />
              </TabsContent>

              <TabsContent value="cover" className="m-0">
                <CoverTab
                  currentId={currentId}
                  cover={config?.cover || null}
                  onUpdateCover={(patch: Partial<StudioCoverConfig>) =>
                    updateConfigSection("cover", patch, "cover")
                  }
                  onCoverUploaded={() => schedulePreview(true, "cover")}
                />
              </TabsContent>

              <TabsContent value="font" className="m-0">
                <FontSubtitleTab
                  subtitle={config?.subtitle || null}
                  fonts={system?.fonts || { preferred: [], all: [] }}
                  onUpdateSubtitle={(patch: Partial<StudioSubtitleConfig>) =>
                    updateConfigSection("subtitle", patch, "style")
                  }
                />
              </TabsContent>

              <TabsContent value="signal" className="m-0">
                <SignalTitleTab
                  meta={config?.meta || null}
                  signal={config?.signal || null}
                  titleOverlay={config?.title_overlay || null}
                  onUpdateMeta={(patch: Partial<StudioMetaConfig>) =>
                    updateConfigSection("meta", patch, "style")
                  }
                  onUpdateSignal={(patch: Partial<StudioSignalConfig>) =>
                    updateConfigSection("signal", patch, "style")
                  }
                  onUpdateTitleOverlay={(patch: Partial<StudioTitleOverlayConfig>) =>
                    updateConfigSection("title_overlay", patch, "style")
                  }
                />
              </TabsContent>

              <TabsContent value="export" className="m-0">
                <ExportTab
                  currentId={currentId}
                  config={config}
                  outputs={project?.outputs || []}
                  onUpdateExportConfig={(patch: Partial<StudioExportConfig>) =>
                    updateConfigSection("export", patch, false)
                  }
                  onStartTask={startPollingTask}
                  onReloadCurrent={() => {
                    if (currentIdRef.current) loadProject(currentIdRef.current)
                  }}
                />
              </TabsContent>

              <TabsContent value="bilibili" className="m-0">
                <BilibiliTab
                  currentId={currentId}
                  outputCount={(project?.outputs || []).length}
                  onGoToExport={() => setActiveTab("export")}
                  onStartTask={startPollingTask}
                  onDialogOpenChange={(open) => {
                    dialogOpenRef.current = open
                  }}
                />
              </TabsContent>
            </div>
          </Tabs>
        </aside>
      </main>
    </div>
  )
}
