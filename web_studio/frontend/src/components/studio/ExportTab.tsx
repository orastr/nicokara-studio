import * as React from "react"
import { DownloadIcon, PackageCheckIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { SectionHeading } from "@/components/studio/StudioControls"
import { studioApi } from "@/lib/api"
import type {
  OutputFileItem,
  StudioConfig,
  StudioExportConfig,
} from "@/types/studio"

interface ExportTargetOption {
  value: string
  title: string
  desc?: string
  defaultChecked: boolean
  compact?: boolean
}

const EXPORT_TARGETS: ExportTargetOption[] = [
  {
    value: "on_vocal_mkv",
    title: "[on vocal].mkv",
    desc: "原唱 Hi-Res FLAC 成品视频",
    defaultChecked: true,
  },
  {
    value: "off_vocal_mkv",
    title: "[off vocal].mkv",
    desc: "纯伴奏 Hi-Res FLAC 成品视频",
    defaultChecked: true,
  },
  {
    value: "harmony_mkv",
    title: "[off vocal 含和声].mkv",
    desc: "去主唱留和声 Hi-Res 成品",
    defaultChecked: true,
  },
  {
    value: "transparent_mov",
    title: "透明通道字幕 .mov",
    desc: "ProRes 4444 带 Alpha（PR / AE 剪辑用）",
    defaultChecked: false,
  },
  {
    value: "transparent_png_seq",
    title: "透明通道 PNG 帧序列",
    desc: "逐帧 Alpha 图片包",
    defaultChecked: false,
  },
  {
    value: "sug_project",
    title: ".sug 打轴工程",
    defaultChecked: true,
    compact: true,
  },
  {
    value: "yurika_project",
    title: ".yurika 字幕工程",
    defaultChecked: true,
    compact: true,
  },
  {
    value: "nicokara_lrc",
    title: "Nicokara (带注音) .lrc",
    defaultChecked: true,
    compact: true,
  },
  {
    value: "ass_sub",
    title: "ASS 字幕文件",
    defaultChecked: true,
    compact: true,
  },
  {
    value: "srt_sub",
    title: "SRT 字幕文件",
    defaultChecked: false,
    compact: true,
  },
  {
    value: "stems_flac",
    title: "无损分离音轨 FLAC 包",
    defaultChecked: true,
    compact: true,
  },
]

interface ExportTabProps {
  currentId: string | null
  config: StudioConfig | null
  outputs: OutputFileItem[]
  onUpdateExportConfig: (patch: Partial<StudioExportConfig>) => void
  onStartTask: (taskId: string, onDone: () => void) => void
  onReloadCurrent: () => void
}

export function ExportTab({
  currentId,
  config,
  outputs,
  onUpdateExportConfig,
  onStartTask,
  onReloadCurrent,
}: ExportTabProps) {
  const [selectedTargets, setSelectedTargets] = React.useState<Set<string>>(
    () =>
      new Set(
        EXPORT_TARGETS.filter((t) => t.defaultChecked).map((t) => t.value)
      )
  )
  const [exporting, setExporting] = React.useState(false)

  const toggleTarget = (value: string, checked: boolean) => {
    setSelectedTargets((prev) => {
      const next = new Set(prev)
      if (checked) next.add(value)
      else next.delete(value)
      return next
    })
  }

  const handleStartExport = async () => {
    if (!currentId || !config) return
    const targets = EXPORT_TARGETS.map((t) => t.value).filter((v) =>
      selectedTargets.has(v)
    )
    if (!targets.length) {
      toast.warning("请至少勾选一项要导出的材料。")
      return
    }
    setExporting(true)
    try {
      const res = await studioApi.startExport(currentId, { targets, config })
      toast.info(`已启动批量导出任务（${targets.length} 项）`)
      onStartTask(res.task_id, () => {
        toast.success("全部选定 NicoKara 材料已导出完成！")
        onReloadCurrent()
      })
    } catch (e) {
      toast.error(`导出失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  const fullTargets = EXPORT_TARGETS.filter((t) => !t.compact)
  const compactTargets = EXPORT_TARGETS.filter((t) => t.compact)

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>渲染编码参数</SectionHeading>

      <FieldGroup className="gap-3">
        <div className="grid grid-cols-3 gap-2.5">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              帧率 FPS
            </FieldLabel>
            <Select
              value={String(config?.export.fps || 60)}
              onValueChange={(v) => onUpdateExportConfig({ fps: Number(v) })}
              disabled={!config}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="60">60 fps</SelectItem>
                  <SelectItem value="120">120 fps</SelectItem>
                  <SelectItem value="30">30 fps</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              编码器
            </FieldLabel>
            <Select
              value={config?.export.encoder_mode || "nvenc"}
              onValueChange={(v) => onUpdateExportConfig({ encoder_mode: v })}
              disabled={!config}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="nvenc">NVIDIA NVENC 硬编</SelectItem>
                  <SelectItem value="auto">自动硬编</SelectItem>
                  <SelectItem value="cpu">CPU 软编</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              视频编码
            </FieldLabel>
            <Select
              value={config?.export.codec || "h264"}
              onValueChange={(v) => onUpdateExportConfig({ codec: v })}
              disabled={!config}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="h264">H.264 (AVC)</SelectItem>
                  <SelectItem value="hevc">H.265 (HEVC)</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>
      </FieldGroup>

      <Separator />

      <FieldSet className="gap-2">
        <FieldLegend
          variant="label"
          className="text-[11px] font-semibold tracking-wider uppercase text-primary/90 mb-1"
        >
          选择要导出的完整 NicoKara 材料
        </FieldLegend>

        <div className="flex flex-col gap-1.5">
          {fullTargets.map((item) => {
            const checked = selectedTargets.has(item.value)
            const id = `exp-target-${item.value}`
            return (
              <label
                key={item.value}
                htmlFor={id}
                className="flex items-center gap-2.5 rounded-lg border border-border bg-secondary/45 px-2.5 py-2 text-xs cursor-pointer hover:bg-secondary/70 transition-colors"
              >
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={(v) => toggleTarget(item.value, v === true)}
                />
                <span className="leading-snug">
                  <strong className="font-semibold text-foreground">
                    {item.title}
                  </strong>
                  {item.desc && (
                    <span className="text-muted-foreground"> — {item.desc}</span>
                  )}
                </span>
              </label>
            )
          })}
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
          {compactTargets.map((item) => {
            const checked = selectedTargets.has(item.value)
            const id = `exp-target-${item.value}`
            return (
              <label
                key={item.value}
                htmlFor={id}
                className="flex items-center gap-2 rounded-lg border border-border bg-secondary/45 px-2.5 py-2 text-xs cursor-pointer hover:bg-secondary/70 transition-colors"
              >
                <Checkbox
                  id={id}
                  checked={checked}
                  onCheckedChange={(v) => toggleTarget(item.value, v === true)}
                />
                <strong className="font-semibold text-foreground truncate">
                  {item.title}
                </strong>
              </label>
            )
          })}
        </div>
      </FieldSet>

      <Button
        className="w-full"
        size="lg"
        disabled={!currentId || exporting}
        onClick={handleStartExport}
      >
        {exporting ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <PackageCheckIcon data-icon="inline-start" />
        )}
        开始批量渲染并导出全部选定材料
      </Button>

      <Separator />

      <SectionHeading className="mt-0">当前工程已生成材料（点击下载）</SectionHeading>
      <div className="flex flex-col gap-1.5">
        {outputs.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            尚无导出成品，勾选上方材料点击导出即可生成。
          </p>
        ) : (
          outputs.map((f) => {
            const href = currentId
              ? `/api/projects/${encodeURIComponent(currentId)}/files/${encodeURI(f.rel_path)}`
              : "#"
            return (
              <div
                key={f.rel_path}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-foreground">
                    {f.name}
                  </div>
                  <div className="text-[11px] tabular-nums text-muted-foreground">
                    {f.size_mb} MB
                  </div>
                </div>
                <Button variant="outline" size="xs" asChild>
                  <a href={href} download={f.name}>
                    <DownloadIcon data-icon="inline-start" />
                    下载
                  </a>
                </Button>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
