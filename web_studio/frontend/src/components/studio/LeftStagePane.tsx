import * as React from "react"
import { cn } from "cn"
import {
  CheckIcon,
  CircleIcon,
  FilmIcon,
  ImageIcon,
  PaletteIcon,
  PauseIcon,
  PlayIcon,
  SaveIcon,
  SparklesIcon,
  TerminalIcon,
  VideoIcon,
  Volume1Icon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Slider } from "@/components/ui/slider"
import { Spinner } from "@/components/ui/spinner"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ColorField, SwitchRow } from "@/components/studio/StudioControls"
import { fmtMs } from "@/lib/api"
import type {
  ProjectSummary,
  StageMode,
  StudioConfig,
  StylePreset,
  TaskInfo,
} from "@/types/studio"

export type QuickJumpMode = "intro" | "leadin" | "verse1" | "mid" | "late"

interface LeftStagePaneProps {
  project: ProjectSummary | null
  config: StudioConfig | null
  stageMode: StageMode
  isPlaying: boolean
  muted: boolean
  volume: number
  audioSyncHint: string
  tMs: number
  durationMs: number
  previewImgUrl: string | null
  stageBusyText: string | null
  presets: Record<string, StylePreset>
  customPresets: Record<string, StylePreset>
  activePresetKey: string | null
  task: TaskInfo
  videoRef: React.RefObject<HTMLVideoElement | null>
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  onTogglePlay: () => void
  onToggleMute: () => void
  onChangeVolume: (vol: number) => void
  onChangeStageMode: (mode: StageMode) => void
  onSeekTimeline: (ms: number) => void
  onTimelineDragStart: () => void
  onTimelineDragEnd: () => void
  onRenderFrameClick: () => void
  onQuickJump: (mode: QuickJumpMode) => void
  onApplyPreset: (key: string, preset: StylePreset) => void
  onSaveCustomPreset: (name: string, preset: StylePreset) => void
  onDeleteCustomPreset: (key: string) => void
  onDialogOpenChange?: (open: boolean) => void
}

const QUICK_JUMPS: Array<{ mode: QuickJumpMode; label: string }> = [
  { mode: "intro", label: "片头 00:05" },
  { mode: "leadin", label: "导唱圆点" },
  { mode: "verse1", label: "主歌首句" },
  { mode: "mid", label: "副歌中段" },
  { mode: "late", label: "后段高潮" },
]

export function LeftStagePane({
  project,
  config,
  stageMode,
  isPlaying,
  muted,
  volume,
  audioSyncHint,
  tMs,
  durationMs,
  previewImgUrl,
  stageBusyText,
  presets,
  customPresets,
  activePresetKey,
  task,
  videoRef,
  canvasRef,
  onTogglePlay,
  onToggleMute,
  onChangeVolume,
  onChangeStageMode,
  onSeekTimeline,
  onTimelineDragStart,
  onTimelineDragEnd,
  onRenderFrameClick,
  onQuickJump,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onDialogOpenChange,
}: LeftStagePaneProps) {
  const [showLog, setShowLog] = React.useState(true)
  const [customOpen, setCustomOpen] = React.useState(false)
  const [customName, setCustomName] = React.useState("")
  const [draft, setDraft] = React.useState<StylePreset>({
    name: "自定义",
    before_text: "#FFF9F4",
    before_stroke: "#3B1818",
    before_stroke2: "#14070A",
    after_text: "#E84848",
    after_grad_enabled: true,
    after_grad_start: "#FF6B5B",
    after_grad_end: "#C92434",
    after_stroke: "#FFFDF9",
    after_stroke2: "#5A0D18",
    after_glow: "#FF5252",
    lit_fill: "#E62E2E",
    lit_stroke: "#FAF6EC",
    title_color: "#FAF6EC",
    credits_color: "#F5D3D3",
    bg_tint: "#16100F",
  })
  const logRef = React.useRef<HTMLPreElement | null>(null)

  const openCustomDialog = () => {
    if (config) {
      setDraft({
        name: "自定义",
        before_text: config.subtitle.before_text,
        before_stroke: config.subtitle.before_stroke,
        before_stroke2: config.subtitle.before_stroke2,
        after_text: config.subtitle.after_text,
        after_grad_enabled: config.subtitle.after_grad_enabled,
        after_grad_start: config.subtitle.after_grad_start,
        after_grad_end: config.subtitle.after_grad_end,
        after_stroke: config.subtitle.after_stroke,
        after_stroke2: config.subtitle.after_stroke2,
        after_glow: config.subtitle.after_glow,
        lit_fill: config.signal.lit_fill_color,
        lit_stroke: config.signal.lit_stroke_color,
        title_color: config.title_overlay.title_color,
        credits_color: config.title_overlay.credits_color,
        bg_tint: config.cover.bg_tint,
      })
    }
    setCustomName("")
    setCustomOpen(true)
    onDialogOpenChange?.(true)
  }

  const updateDraft = (patch: Partial<StylePreset>) => {
    const next = { ...draft, ...patch }
    setDraft(next)
    onApplyPreset("custom", next)
  }

  React.useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [task.logs])

  const statusItems: Array<[string, boolean]> = project
    ? [
        ["音源", project.has_audio],
        ["封面", project.has_cover],
        ["歌词", project.has_lyrics],
        ["纯伴奏", project.has_stems],
        ["和声伴奏", project.has_harmony],
        ["逐字轴", project.has_timed_sug],
      ]
    : []

  return (
    <section className="flex flex-col gap-3 overflow-y-auto border-r border-border bg-studio-surface/60 p-4">
      {/* 16:9 Live Stage */}
      <div
        id="stageWrap"
        className="relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border border-border bg-black shadow-lg"
      >
        <img
          id="previewImg"
          src={previewImgUrl || undefined}
          alt="实时预览画面"
          className={cn(
            "size-full object-contain bg-black",
            stageMode === "frame" ? "block" : "hidden"
          )}
        />
        <video
          id="stageVideo"
          ref={videoRef}
          playsInline
          preload="auto"
          onClick={onTogglePlay}
          className={cn(
            "size-full cursor-pointer object-contain bg-black",
            stageMode === "frame" ? "hidden" : "block"
          )}
        />
        <canvas
          id="liveKaraokeCanvas"
          ref={canvasRef}
          width={1920}
          height={1080}
          className={cn(
            "pointer-events-none absolute inset-0 size-full object-contain",
            stageMode === "mv" ? "block" : "hidden"
          )}
        />
        {stageBusyText && (
          <div className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-background/85 px-3 py-1 text-xs text-primary backdrop-blur-sm">
            <Spinner className="size-3.5" />
            <span>{stageBusyText}</span>
          </div>
        )}
      </div>

      {/* Transport & Mode Controls */}
      <Card size="sm">
        <CardContent className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              id="btnStagePlay"
              size="sm"
              onClick={onTogglePlay}
              disabled={!project}
              title="播放 / 暂停 (Space)"
            >
              {isPlaying ? (
                <PauseIcon data-icon="inline-start" />
              ) : (
                <PlayIcon data-icon="inline-start" />
              )}
              {isPlaying ? "暂停" : "播放"}
            </Button>

            <div className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-input bg-background/60 pr-2.5 pl-0.5">
              <Button
                id="btnStageMute"
                variant="ghost"
                size="icon-sm"
                className="size-7"
                onClick={onToggleMute}
                disabled={!project}
                title={muted || volume <= 0.001 ? "取消静音" : "静音"}
                aria-label={muted || volume <= 0.001 ? "取消静音" : "静音"}
              >
                {muted || volume <= 0.001 ? (
                  <VolumeXIcon className="size-4 text-muted-foreground" />
                ) : volume < 0.5 ? (
                  <Volume1Icon className="size-4" />
                ) : (
                  <Volume2Icon className="size-4" />
                )}
              </Button>
              <Slider
                id="stageVolumeSlider"
                aria-label="音量调节"
                min={0}
                max={100}
                step={1}
                disabled={!project}
                value={[muted ? 0 : Math.round(volume * 100)]}
                onValueChange={([v]) => onChangeVolume(v / 100)}
                className="w-20 cursor-pointer"
              />
              <span className="w-8 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
                {muted ? 0 : Math.round(volume * 100)}%
              </span>
            </div>

            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              spacing={0}
              value={stageMode}
              onValueChange={(val) => {
                if (val === "mv" || val === "rendered" || val === "frame") {
                  onChangeStageMode(val)
                }
              }}
            >
              <ToggleGroupItem
                value="mv"
                disabled={!project?.has_video}
                className="gap-1.5 text-xs data-[state=on]:bg-primary/15 data-[state=on]:text-foreground"
              >
                <VideoIcon className="size-3.5" />
                MV 视频
              </ToggleGroupItem>
              <ToggleGroupItem
                value="rendered"
                disabled={!project?.has_rendered_video}
                className="gap-1.5 text-xs data-[state=on]:bg-primary/15 data-[state=on]:text-foreground"
              >
                <FilmIcon className="size-3.5" />
                成品视频
              </ToggleGroupItem>
              <ToggleGroupItem
                value="frame"
                disabled={!project}
                className="gap-1.5 text-xs data-[state=on]:bg-primary/15 data-[state=on]:text-foreground"
              >
                <ImageIcon className="size-3.5" />
                静态字幕帧
              </ToggleGroupItem>
            </ToggleGroup>

            <span className="ml-auto text-xs text-muted-foreground">
              {audioSyncHint}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="min-w-22 font-mono text-xs font-semibold tabular-nums text-primary">
              {fmtMs(tMs)}
            </span>
            <Slider
              min={0}
              max={Math.max(1000, durationMs)}
              step={50}
              value={[Math.min(Math.max(0, tMs), Math.max(1000, durationMs))]}
              onPointerDown={onTimelineDragStart}
              onPointerUp={onTimelineDragEnd}
              onValueChange={(vals) => {
                if (vals.length > 0) onSeekTimeline(vals[0])
              }}
              className="flex-1"
              aria-label="时间轴进度"
            />
            <Button
              variant="outline"
              size="xs"
              disabled={!project}
              onClick={onRenderFrameClick}
              title="渲染当前时间点的精确字幕静态帧"
            >
              {stageMode === "frame" ? "立即刷新" : "看字幕帧"}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_JUMPS.map((item) => (
              <Button
                key={item.mode}
                variant="ghost"
                size="xs"
                disabled={!project}
                onClick={() => onQuickJump(item.mode)}
                className="text-muted-foreground hover:text-foreground"
              >
                {item.label}
              </Button>
            ))}
          </div>

          {statusItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {statusItems.map(([label, ok]) => (
                <Badge
                  key={label}
                  variant={ok ? "secondary" : "outline"}
                  className={cn(
                    "gap-1 font-normal text-[11px]",
                    ok
                      ? "border-studio-ok/30 bg-studio-ok-soft text-studio-ok"
                      : "text-muted-foreground"
                  )}
                >
                  {ok ? (
                    <CheckIcon className="size-3" />
                  ) : (
                    <CircleIcon className="size-2.5 opacity-50" />
                  )}
                  {label}
                </Badge>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* One-click Style Presets */}
      <Card size="sm">
        <CardHeader className="pb-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-1.5 text-xs font-semibold">
              <SparklesIcon className="size-3.5 text-primary" />
              一键风格预设
            </CardTitle>
            <CardDescription className="text-[11px]">
              修改默认/全員歌词、导唱点与标题配色（单人句保持各自角色色）
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-1.5">
            {Object.entries(presets).map(([key, preset]) => {
              const isActive = activePresetKey === key
              return (
                <Button
                  key={key}
                  type="button"
                  variant={isActive ? "secondary" : "outline"}
                  size="xs"
                  disabled={!project}
                  onClick={() => onApplyPreset(key, preset)}
                  className={cn(
                    "rounded-full px-2.5 font-normal",
                    isActive && "border-primary/60 bg-primary/15 text-foreground"
                  )}
                >
                  <span
                    className="size-2.5 rounded-full border border-white/40 shrink-0"
                    style={{ backgroundColor: preset.after_text }}
                  />
                  <span>{preset.name}</span>
                </Button>
              )
            })}

            {Object.entries(customPresets).map(([key, preset]) => {
              const isActive = activePresetKey === key
              return (
                <div key={key} className="inline-flex items-center">
                  <Button
                    type="button"
                    variant={isActive ? "secondary" : "outline"}
                    size="xs"
                    disabled={!project}
                    onClick={() => onApplyPreset(key, preset)}
                    className={cn(
                      "rounded-full rounded-r-none border-r-0 pl-2.5 pr-1.5 font-normal",
                      isActive && "border-primary/60 bg-primary/15 text-foreground"
                    )}
                  >
                    <span
                      className="size-2.5 rounded-full border border-white/40 shrink-0"
                      style={{ backgroundColor: preset.after_text }}
                    />
                    <span>{preset.name}</span>
                  </Button>
                  <Button
                    type="button"
                    variant={isActive ? "secondary" : "outline"}
                    size="xs"
                    onClick={() => onDeleteCustomPreset(key)}
                    title="删除该自定义预设"
                    aria-label={`删除 ${preset.name}`}
                    className={cn(
                      "rounded-full rounded-l-none px-1.5 text-muted-foreground hover:text-destructive",
                      isActive && "border-primary/60 bg-primary/15"
                    )}
                  >
                    <XIcon className="size-3" />
                  </Button>
                </div>
              )
            })}

            <Button
              type="button"
              variant={activePresetKey === "custom" ? "secondary" : "outline"}
              size="xs"
              disabled={!project}
              onClick={openCustomDialog}
              className={cn(
                "rounded-full px-2.5 font-normal border-dashed",
                activePresetKey === "custom" &&
                  "border-solid border-primary/60 bg-primary/15 text-foreground"
              )}
            >
              <PaletteIcon className="size-3 text-primary" />
              <span>自定义</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Custom Style Preset Dialog */}
      <Dialog
        open={customOpen}
        onOpenChange={(open) => {
          setCustomOpen(open)
          onDialogOpenChange?.(open)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>自定义风格预设</DialogTitle>
            <DialogDescription>
              调整颜色后会立即在左侧 MV 字幕上实时生效，也可保存为常用预设随时复用。
            </DialogDescription>
          </DialogHeader>

          <FieldGroup className="gap-3 py-1">
            <Field>
              <FieldLabel htmlFor="customPresetName" className="text-xs text-muted-foreground">
                预设名称（保存为常用预设时填写）
              </FieldLabel>
              <Input
                id="customPresetName"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </Field>

            <SwitchRow
              id="custom_after_grad"
              label="已唱歌词使用双色垂直渐变"
              checked={Boolean(draft.after_grad_enabled)}
              onCheckedChange={(v) => updateDraft({ after_grad_enabled: v })}
            />

            <div className="grid grid-cols-2 gap-2.5">
              <ColorField
                id="custom_before_text"
                label="未唱填充色"
                value={draft.before_text}
                onChange={(v) => updateDraft({ before_text: v })}
              />
              <ColorField
                id="custom_after_text"
                label="已唱主色"
                value={draft.after_text}
                onChange={(v) => updateDraft({ after_text: v })}
              />
              <ColorField
                id="custom_grad_start"
                label="已唱渐变（上）"
                value={draft.after_grad_start}
                onChange={(v) => updateDraft({ after_grad_start: v })}
              />
              <ColorField
                id="custom_grad_end"
                label="已唱渐变（下）"
                value={draft.after_grad_end}
                onChange={(v) => updateDraft({ after_grad_end: v })}
              />
              <ColorField
                id="custom_before_stroke"
                label="未唱描边色"
                value={draft.before_stroke}
                onChange={(v) => updateDraft({ before_stroke: v })}
              />
              <ColorField
                id="custom_after_stroke"
                label="已唱描边色"
                value={draft.after_stroke}
                onChange={(v) => updateDraft({ after_stroke: v })}
              />
              <ColorField
                id="custom_after_glow"
                label="已唱发光色"
                value={draft.after_glow}
                onChange={(v) => updateDraft({ after_glow: v })}
              />
              <ColorField
                id="custom_lit_fill"
                label="导唱圆点色"
                value={draft.lit_fill}
                onChange={(v) => updateDraft({ lit_fill: v })}
              />
            </div>
          </FieldGroup>

          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCustomOpen(false)
                onDialogOpenChange?.(false)
              }}
            >
              完成
            </Button>
            <Button
              type="button"
              onClick={() => {
                const name = customName.trim() || `自定义 ${Object.keys(customPresets).length + 1}`
                onSaveCustomPreset(name, { ...draft, name })
                setCustomOpen(false)
                onDialogOpenChange?.(false)
              }}
            >
              <SaveIcon data-icon="inline-start" />
              保存为常用预设
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Background Task Monitor */}
      <Card size="sm">
        <CardHeader className="pb-0">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-xs font-semibold">
              后台任务：{task.status === "idle" ? "空闲" : task.label}
            </CardTitle>
            <div className="flex items-center gap-1.5">
              {task.logs.length > 0 && (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => setShowLog((v) => !v)}
                  className="text-muted-foreground"
                >
                  <TerminalIcon data-icon="inline-start" />
                  {showLog ? "收起日志" : "展开日志"}
                </Button>
              )}
              <Badge
                variant={task.status === "error" ? "destructive" : "secondary"}
                className="tabular-nums"
              >
                {task.percent}%
              </Badge>
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <Progress value={task.percent} className="h-1.5" />
          <p className="text-xs text-muted-foreground leading-relaxed">
            {task.message}
          </p>
          {task.logs.length > 0 && showLog && (
            <pre
              ref={logRef}
              className="max-h-32 overflow-y-auto rounded-lg border border-border bg-background/90 p-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground whitespace-pre-wrap"
            >
              {task.logs.slice(-40).join("\n")}
            </pre>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
