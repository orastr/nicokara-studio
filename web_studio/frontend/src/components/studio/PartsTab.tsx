import * as React from "react"
import { cn } from "cn"
import {
  ImagePlusIcon,
  Maximize2Icon,
  Minimize2Icon,
  PlayIcon,
  PlusIcon,
  SaveIcon,
  ScissorsIcon,
  XIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { fmtMs } from "@/lib/api"
import type { AudioStem, PartLine, PartsData, Singer, SingerAvatarConfig } from "@/types/studio"

const SUGGESTED_SINGER_COLORS = [
  "#38BDF8",
  "#A78BFA",
  "#34D399",
  "#FB923C",
  "#F472B6",
  "#FACC15",
  "#F87171",
  "#2DD4BF",
]

interface PartsTabProps {
  projectId: string | null
  parts: PartsData
  singerAvatars: SingerAvatarConfig | undefined
  avatarVersion: number
  hasProject: boolean
  savingParts: boolean
  wideParts: boolean
  audioStem: AudioStem
  audioRate: string
  autoNext: boolean
  stopAtEnd: boolean
  focusLineIdx: number
  focusSegIdx: number
  playingLineIdx: number
  audioRef: React.RefObject<HTMLAudioElement | null>
  onToggleWideParts: () => void
  onSaveParts: () => void
  onChangeStem: (stem: AudioStem) => void
  onChangeRate: (rate: string) => void
  onChangeAutoNext: (val: boolean) => void
  onChangeStopAtEnd: (val: boolean) => void
  onAddSinger: (singer: { name: string; short: string; color: string }) => void
  onChangeSingerColor: (singerId: string, color: string) => void
  onUploadSingerAvatar: (singerId: string, file: File) => Promise<void>
  onDeleteSingerAvatar: (singerId: string) => Promise<void>
  onUpdateSingerAvatars: (patch: Partial<SingerAvatarConfig>) => void
  onFocusSegment: (lineIdx: number, segIdx: number) => void
  onPlayLine: (lineIdx: number) => void
  onAssignSinger: (
    lineIdx: number,
    segIdx: number,
    singerId: string,
    multiMode: boolean
  ) => void
  onSplitLine: (lineIdx: number, segmentsText: string[]) => void
  onDialogOpenChange: (open: boolean) => void
}

export function PartsTab({
  projectId,
  parts,
  singerAvatars,
  avatarVersion,
  hasProject,
  savingParts,
  wideParts,
  audioStem,
  audioRate,
  autoNext,
  stopAtEnd,
  focusLineIdx,
  focusSegIdx,
  playingLineIdx,
  audioRef,
  onToggleWideParts,
  onSaveParts,
  onChangeStem,
  onChangeRate,
  onChangeAutoNext,
  onChangeStopAtEnd,
  onAddSinger,
  onChangeSingerColor,
  onUploadSingerAvatar,
  onDeleteSingerAvatar,
  onUpdateSingerAvatars,
  onFocusSegment,
  onPlayLine,
  onAssignSinger,
  onSplitLine,
  onDialogOpenChange,
}: PartsTabProps) {
  const [addOpen, setAddOpen] = React.useState(false)
  const [newName, setNewName] = React.useState("")
  const [newShort, setNewShort] = React.useState("")
  const [newColor, setNewColor] = React.useState(SUGGESTED_SINGER_COLORS[0])

  const [splitLineIdx, setSplitLineIdx] = React.useState<number | null>(null)
  const [splitText, setSplitText] = React.useState("")

  const [dragSingerId, setDragSingerId] = React.useState<string | null>(null)
  const [uploadingSingerId, setUploadingSingerId] = React.useState<string | null>(null)
  const fileInputRefs = React.useRef<Map<string, HTMLInputElement>>(new Map())

  const cardRefs = React.useRef<Map<number, HTMLDivElement>>(new Map())

  const hasAnyAvatar = React.useMemo(
    () => parts.singers.some((s) => s.id !== "all" && Boolean(s.avatar)),
    [parts.singers]
  )

  const handleAvatarFile = React.useCallback(
    async (singerId: string, file: File | null | undefined) => {
      if (!file || !hasProject) return
      if (file.type && !file.type.startsWith("image/")) return
      setUploadingSingerId(singerId)
      try {
        await onUploadSingerAvatar(singerId, file)
      } finally {
        setUploadingSingerId((cur) => (cur === singerId ? null : cur))
      }
    },
    [hasProject, onUploadSingerAvatar]
  )

  const isAnyDialogOpen = addOpen || splitLineIdx !== null
  React.useEffect(() => {
    onDialogOpenChange(isAnyDialogOpen)
  }, [isAnyDialogOpen, onDialogOpenChange])

  // Auto-scroll focused card into view when focus changes
  React.useEffect(() => {
    const el = cardRefs.current.get(focusLineIdx)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }, [focusLineIdx])

  const getSinger = React.useCallback(
    (sid: string): Singer | undefined => parts.singers.find((s) => s.id === sid),
    [parts.singers]
  )

  const openAddSinger = () => {
    setNewName("")
    setNewShort("")
    setNewColor(
      SUGGESTED_SINGER_COLORS[parts.singers.length % SUGGESTED_SINGER_COLORS.length]
    )
    setAddOpen(true)
  }

  const handleConfirmAddSinger = (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = newName.trim()
    if (!trimmed) return
    const shortLabel = newShort.trim() || trimmed.slice(0, 3)
    onAddSinger({ name: trimmed, short: shortLabel, color: newColor.toUpperCase() })
    setAddOpen(false)
  }

  const openSplitDialog = (li: number) => {
    const ln = parts.lines[li]
    if (!ln) return
    let suggested = ln.segments.map((s) => s.text).join("|")
    if (ln.segments.length === 1) {
      suggested = ln.full_text
        .replace(/」\s*「/g, "」|「")
        .replace(/([^\s|])（/g, "$1|（")
        .replace(/）([^\s|])/g, "）|$1")
    }
    setSplitLineIdx(li)
    setSplitText(suggested)
  }

  const activeSplitLine: PartLine | null =
    splitLineIdx !== null ? parts.lines[splitLineIdx] || null : null

  const splitParts = React.useMemo(
    () => splitText.split("|").filter((p) => p.length > 0),
    [splitText]
  )

  const splitMismatch =
    activeSplitLine !== null &&
    (splitParts.length === 0 || splitParts.join("") !== activeSplitLine.full_text)

  const handleConfirmSplit = (e: React.FormEvent) => {
    e.preventDefault()
    if (splitLineIdx === null || !activeSplitLine || splitMismatch) return
    onSplitLine(splitLineIdx, splitParts)
    setSplitLineIdx(null)
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider uppercase text-primary/90">
          多人分唱快速标注
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant={wideParts ? "secondary" : "outline"}
            size="xs"
            onClick={onToggleWideParts}
          >
            {wideParts ? (
              <Minimize2Icon data-icon="inline-start" />
            ) : (
              <Maximize2Icon data-icon="inline-start" />
            )}
            {wideParts ? "标准宽度" : "宽屏标注"}
          </Button>
          <Button
            variant="outline"
            size="xs"
            disabled={!hasProject}
            onClick={openAddSinger}
          >
            <PlusIcon data-icon="inline-start" />
            添加角色
          </Button>
          <Button
            size="xs"
            disabled={!hasProject || savingParts}
            onClick={onSaveParts}
          >
            {savingParts ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <SaveIcon data-icon="inline-start" />
            )}
            保存分唱并刷新预览
          </Button>
        </div>
      </div>

      {/* Synced Audio Control Bar */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-secondary/45 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={audioStem}
            onValueChange={(v) => onChangeStem(v as AudioStem)}
            disabled={!hasProject}
          >
            <SelectTrigger size="sm" className="w-52 bg-background/80 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value="on_vocal">原唱 (On Vocal)</SelectItem>
                <SelectItem value="vocals">纯人声 (Vocals · 易辨声)</SelectItem>
                <SelectItem value="lead_vocal">纯主唱 (Lead Vocal)</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <Select
            value={audioRate}
            onValueChange={onChangeRate}
            disabled={!hasProject}
          >
            <SelectTrigger size="sm" className="w-28 bg-background/80 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value="0.75">0.75× 慢放</SelectItem>
                <SelectItem value="1">1.0× 原速</SelectItem>
                <SelectItem value="1.2">1.2× 加速</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>

          <div className="flex flex-wrap items-center gap-3 ml-auto">
            <label
              htmlFor="chkAutoNext"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none"
            >
              <Switch
                id="chkAutoNext"
                size="sm"
                checked={autoNext}
                onCheckedChange={onChangeAutoNext}
              />
              标完自动跳下句试听
            </label>
            <label
              htmlFor="chkStopAtEnd"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer select-none"
            >
              <Switch
                id="chkStopAtEnd"
                size="sm"
                checked={stopAtEnd}
                onCheckedChange={onChangeStopAtEnd}
              />
              播完本句自动停
            </label>
          </div>
        </div>

        <audio
          id="partsAudio"
          ref={audioRef}
          controls
          preload="metadata"
          className="studio-audio"
        />

        <p className="text-[11px] text-muted-foreground leading-relaxed">
          快捷键：选中句子后按{" "}
          <span className="font-mono font-semibold text-foreground/90">1~9</span>{" "}
          秒标角色（
          <span className="font-mono font-semibold text-foreground/90">
            Shift+数字
          </span>{" "}
          叠加多人合唱），
          <span className="font-mono font-semibold text-foreground/90">Space</span>{" "}
          播放/重听，
          <span className="font-mono font-semibold text-foreground/90">↑/↓</span>{" "}
          切句。一句内轮唱可点「拆句」。
        </p>
      </div>

      {/* Singer Palette Chips (with drag-and-drop one-click circular avatar upload) */}
      {parts.singers.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {parts.singers.map((singer, idx) => {
              const isAll = singer.id === "all" || singer.name === "全員"
              const isDragging = dragSingerId === singer.id
              const isUploading = uploadingSingerId === singer.id
              const hasAvatar = !isAll && Boolean(singer.avatar) && Boolean(projectId)
              const avatarUrl = hasAvatar
                ? `/api/projects/${encodeURIComponent(projectId!)}/avatar/${encodeURIComponent(singer.id)}?v=${avatarVersion}`
                : ""

              return (
                <div
                  key={singer.id}
                  onDragOver={(e) => {
                    if (isAll || !hasProject) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = "copy"
                    if (dragSingerId !== singer.id) setDragSingerId(singer.id)
                  }}
                  onDragLeave={(e) => {
                    if (isAll) return
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setDragSingerId((cur) => (cur === singer.id ? null : cur))
                    }
                  }}
                  onDrop={(e) => {
                    if (isAll || !hasProject) return
                    e.preventDefault()
                    setDragSingerId(null)
                    const file = e.dataTransfer.files?.[0]
                    if (file) {
                      void handleAvatarFile(singer.id, file)
                    }
                  }}
                  className={cn(
                    "group inline-flex items-center gap-1.5 rounded-full border border-border bg-background/85 px-2.5 py-1 text-xs transition-all",
                    !isAll && "hover:border-primary/45",
                    isDragging &&
                      "border-primary bg-primary/15 ring-2 ring-primary/35 scale-[1.02]"
                  )}
                  title={
                    isAll
                      ? undefined
                      : "可将角色立绘/头像图片直接拖到此标签上，一键裁圆"
                  }
                >
                  <Badge
                    variant="secondary"
                    className="h-4.5 px-1.5 font-mono text-[10px] rounded"
                  >
                    {singer.key || idx + 1}
                  </Badge>

                  {!isAll && (
                    <>
                      <input
                        ref={(el) => {
                          if (el) fileInputRefs.current.set(singer.id, el)
                          else fileInputRefs.current.delete(singer.id)
                        }}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0]
                          e.target.value = ""
                          if (file) {
                            void handleAvatarFile(singer.id, file)
                          }
                        }}
                      />
                      <button
                        type="button"
                        disabled={!hasProject || isUploading}
                        onClick={() => fileInputRefs.current.get(singer.id)?.click()}
                        title={
                          hasAvatar
                            ? "点击或拖入新图片更换头像（自动双环裁圆）"
                            : "点击或拖入图片，一键裁圆生成角色小圆圈"
                        }
                        className={cn(
                          "relative flex size-6 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer",
                          hasAvatar
                            ? "ring-1 ring-border/80 hover:ring-primary"
                            : "border border-dashed border-muted-foreground/50 bg-secondary/50 text-muted-foreground hover:border-primary hover:text-primary"
                        )}
                      >
                        {isUploading ? (
                          <Spinner className="size-3.5" />
                        ) : hasAvatar ? (
                          <img
                            src={avatarUrl}
                            alt={singer.name}
                            className="size-6 rounded-full object-cover"
                          />
                        ) : (
                          <ImagePlusIcon className="size-3.5" />
                        )}
                      </button>
                    </>
                  )}

                  <input
                    type="color"
                    aria-label={`调整 ${singer.name} 代表色`}
                    title="调整角色代表色"
                    value={
                      /^#[0-9a-fA-F]{6}$/.test(singer.color || "")
                        ? singer.color
                        : "#FFFFFF"
                    }
                    onChange={(e) =>
                      onChangeSingerColor(singer.id, e.target.value.toUpperCase())
                    }
                    className="studio-color-swatch size-4 rounded-full"
                  />
                  <span className="font-semibold text-foreground">{singer.name}</span>

                  {hasAvatar && (
                    <button
                      type="button"
                      disabled={isUploading}
                      title="移除该角色小圆圈"
                      aria-label={`移除 ${singer.name} 头像`}
                      onClick={(e) => {
                        e.stopPropagation()
                        void onDeleteSingerAvatar(singer.id)
                      }}
                      className="ml-0.5 flex size-4 items-center justify-center rounded-full text-muted-foreground/70 hover:bg-destructive/15 hover:text-destructive transition-colors cursor-pointer"
                    >
                      <XIcon className="size-3" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>

          {/* Compact Circular Avatar Settings & Drop Hint */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-border/75 bg-secondary/30 px-2.5 py-1.5 text-[11px] text-muted-foreground">
            <label
              htmlFor="chkSingerAvatars"
              className="inline-flex items-center gap-1.5 font-medium text-foreground/90 cursor-pointer select-none"
            >
              <Switch
                id="chkSingerAvatars"
                size="sm"
                disabled={!hasProject || !hasAnyAvatar}
                checked={Boolean(singerAvatars?.enabled) && hasAnyAvatar}
                onCheckedChange={(checked) =>
                  onUpdateSingerAvatars({ enabled: checked })
                }
              />
              角色小圆圈
            </label>

            {hasAnyAvatar ? (
              <>
                <label className="inline-flex items-center gap-1">
                  <span>直径</span>
                  <Input
                    type="number"
                    min={32}
                    max={120}
                    step={2}
                    value={singerAvatars?.size ?? 68}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      if (Number.isFinite(v) && v >= 24 && v <= 140) {
                        onUpdateSingerAvatars({ size: Math.round(v) })
                      }
                    }}
                    className="h-6 w-14 px-1.5 text-xs font-mono bg-background/80"
                  />
                </label>
                <label className="inline-flex items-center gap-1">
                  <span>下距</span>
                  <Input
                    type="number"
                    min={0}
                    max={64}
                    step={2}
                    value={singerAvatars?.offset_y ?? 24}
                    onChange={(e) => {
                      const v = Number(e.target.value)
                      if (Number.isFinite(v) && v >= 0 && v <= 80) {
                        onUpdateSingerAvatars({ offset_y: Math.round(v) })
                      }
                    }}
                    className="h-6 w-14 px-1.5 text-xs font-mono bg-background/80"
                  />
                </label>
                <span className="ml-auto text-[11px] text-muted-foreground/85">
                  拖图到角色卡或点头像即可替换裁圆
                </span>
              </>
            ) : (
              <span className="text-[11px] text-muted-foreground/90">
                将角色图片直接拖到角色标签上，或点击圆框图标，即可一键裁圆并存入全局素材库
              </span>
            )}
          </div>
        </div>
      )}

      {/* Lyric Lines List */}
      <div className="flex flex-col gap-1.5">
        {parts.lines.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            当前工程暂无歌词，请先导入或在「歌词 / AI」保存歌词。
          </div>
        ) : (
          parts.lines.map((ln, li) => {
            const firstSid = ln.segments[0]?.singer_ids?.[0] || "all"
            const leadSinger = getSinger(firstSid)
            const isFocused = li === focusLineIdx
            const isPlayingNow = li === playingLineIdx
            const ts = ln.start_ms != null ? fmtMs(ln.start_ms).slice(0, 8) : "--:--.--"

            return (
              <div
                key={li}
                ref={(el) => {
                  if (el) cardRefs.current.set(li, el)
                  else cardRefs.current.delete(li)
                }}
                data-line={li}
                className={cn(
                  "rounded-lg border border-border border-l-4 bg-background/70 p-2 transition-colors",
                  isFocused &&
                    "border-primary/50 bg-secondary/70 ring-1 ring-primary/30",
                  isPlayingNow &&
                    "border-studio-ok/60 bg-studio-ok-soft"
                )}
                style={{ borderLeftColor: leadSinger?.color || "#666666" }}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums min-w-6">
                      #{String(li + 1).padStart(2, "0")}
                    </span>
                    <span className="font-mono text-[11px] text-primary tabular-nums">
                      {ts}
                    </span>
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={(e) => {
                        e.stopPropagation()
                        onFocusSegment(li, 0)
                        onPlayLine(li)
                      }}
                    >
                      <PlayIcon data-icon="inline-start" />
                      试听
                    </Button>
                  </div>
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={(e) => {
                      e.stopPropagation()
                      openSplitDialog(li)
                    }}
                  >
                    <ScissorsIcon data-icon="inline-start" />
                    拆句
                  </Button>
                </div>

                <div className="flex flex-col gap-1">
                  {ln.segments.map((seg, si) => {
                    const segFocused = isFocused && si === focusSegIdx
                    const cols = seg.singer_ids
                      .map((id) => getSinger(id)?.color)
                      .filter((c): c is string => Boolean(c))

                    const textStyle: React.CSSProperties =
                      cols.length === 1
                        ? { color: cols[0] }
                        : cols.length >= 2
                          ? {
                              background: `linear-gradient(90deg, ${cols.join(", ")})`,
                              WebkitBackgroundClip: "text",
                              WebkitTextFillColor: "transparent",
                            }
                          : {}

                    return (
                      <div
                        key={si}
                        onClick={() => onFocusSegment(li, si)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-md border border-transparent bg-muted/35 px-2 py-1.5 cursor-pointer transition-colors hover:bg-muted/60",
                          segFocused && "border-primary/50 bg-primary/10"
                        )}
                      >
                        <span
                          className="flex-1 text-[13.5px] font-semibold tracking-tight leading-snug"
                          style={textStyle}
                        >
                          {seg.text}
                        </span>
                        <div className="flex flex-wrap items-center gap-1 shrink-0">
                          {parts.singers.map((s) => {
                            const isOn = seg.singer_ids.includes(s.id)
                            return (
                              <button
                                key={s.id}
                                type="button"
                                title={`${s.name}（按住 Shift 点击可多选合唱）`}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onFocusSegment(li, si)
                                  onAssignSinger(
                                    li,
                                    si,
                                    s.id,
                                    e.shiftKey || e.ctrlKey
                                  )
                                }}
                                className={cn(
                                  "rounded-md border px-2 py-0.5 text-[11px] font-bold transition-all cursor-pointer",
                                  isOn
                                    ? "border-transparent text-zinc-950 shadow-xs"
                                    : "bg-background/80 text-muted-foreground hover:text-foreground"
                                )}
                                style={
                                  isOn
                                    ? { backgroundColor: s.color || "#FFFFFF" }
                                    : { borderColor: `${s.color || "#666666"}55` }
                                }
                              >
                                {s.short || s.name.slice(0, 3)}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })
        )}
      </div>

      {/* Add Singer Dialog */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="sm:max-w-md">
          <form onSubmit={handleConfirmAddSinger}>
            <DialogHeader>
              <DialogTitle>添加分唱角色</DialogTitle>
              <DialogDescription>
                配置角色名称、按钮简称与代表色，将自动分配数字快捷键。
              </DialogDescription>
            </DialogHeader>
            <FieldGroup className="py-4">
              <Field>
                <FieldLabel htmlFor="add-singer-name">角色名称</FieldLabel>
                <Input
                  id="add-singer-name"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                  required
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="add-singer-short">
                  按钮简称（2–4 字，留空自动取前 3 字）
                </FieldLabel>
                <Input
                  id="add-singer-short"
                  value={newShort}
                  onChange={(e) => setNewShort(e.target.value)}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="add-singer-color">角色代表色</FieldLabel>
                <div className="flex items-center gap-2">
                  <input
                    id="add-singer-color"
                    type="color"
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value.toUpperCase())}
                    className="studio-color-swatch h-8 w-10 shrink-0 rounded-md"
                  />
                  <Input
                    value={newColor}
                    onChange={(e) => setNewColor(e.target.value)}
                    className="font-mono text-xs uppercase h-8 flex-1"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {SUGGESTED_SINGER_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`选择颜色 ${hex}`}
                      onClick={() => setNewColor(hex)}
                      className={cn(
                        "size-5 rounded-full border transition-transform hover:scale-110 cursor-pointer",
                        newColor.toUpperCase() === hex
                          ? "border-white ring-2 ring-primary"
                          : "border-white/30"
                      )}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(false)}
              >
                取消
              </Button>
              <Button type="submit" disabled={!newName.trim()}>
                添加角色
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Split Line Dialog */}
      <Dialog
        open={splitLineIdx !== null}
        onOpenChange={(open) => {
          if (!open) setSplitLineIdx(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <form onSubmit={handleConfirmSplit}>
            <DialogHeader>
              <DialogTitle>拆分句内轮唱片段</DialogTitle>
              <DialogDescription>
                使用竖线 <code className="font-mono text-foreground">|</code>{" "}
                分隔同一句中不同歌手的片段（删除全部{" "}
                <code className="font-mono text-foreground">|</code> 可合并回整句）。
              </DialogDescription>
            </DialogHeader>
            {activeSplitLine && (
              <FieldGroup className="py-4">
                <Field>
                  <FieldLabel>原句全文（用于严格逐字校验）</FieldLabel>
                  <div className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-sm font-medium text-foreground">
                    {activeSplitLine.full_text}
                  </div>
                </Field>
                <Field data-invalid={splitMismatch || undefined}>
                  <FieldLabel htmlFor="split-line-input">
                    拆分内容（仅允许增删竖线 |）
                  </FieldLabel>
                  <Input
                    id="split-line-input"
                    value={splitText}
                    onChange={(e) => setSplitText(e.target.value)}
                    aria-invalid={splitMismatch || undefined}
                    autoFocus
                  />
                  {splitMismatch ? (
                    <FieldError>
                      拆分后的文字必须与原句完全一致（仅能添加或删除竖线 |），以确保 .sug 逐字时间轴不错位。
                    </FieldError>
                  ) : (
                    <FieldDescription>
                      校验通过：将拆分为 {splitParts.length} 个片段。
                    </FieldDescription>
                  )}
                </Field>
                {!splitMismatch && splitParts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {splitParts.map((seg, i) => (
                      <Badge key={i} variant="secondary" className="text-xs font-normal">
                        {i + 1}. {seg}
                      </Badge>
                    ))}
                  </div>
                )}
              </FieldGroup>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSplitLineIdx(null)}
              >
                取消
              </Button>
              <Button type="submit" disabled={splitMismatch}>
                确认拆分
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
