import * as React from "react"
import { CpuIcon, FileTextIcon } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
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
import { Textarea } from "@/components/ui/textarea"
import { SectionHeading, SwitchRow } from "@/components/studio/StudioControls"
import { fmtMs, studioApi } from "@/lib/api"
import type { RubyPreviewLine, StudioExportConfig } from "@/types/studio"

interface LyricsAiTabProps {
  currentId: string | null
  lrcText: string
  rubyLines: RubyPreviewLine[]
  exportConfig: StudioExportConfig | null
  onChangeLrcText: (text: string) => void
  onUpdateRubyLines: (lines: RubyPreviewLine[]) => void
  onUpdateExportConfig: (patch: Partial<StudioExportConfig>) => void
  onJumpToTime: (ms: number) => void
  onLyricsSaved: (summaryMsg: string) => void
  onStartTask: (taskId: string, onDone: () => void) => void
  onReloadCurrent: () => void
}

export function LyricsAiTab({
  currentId,
  lrcText,
  rubyLines,
  exportConfig,
  onChangeLrcText,
  onUpdateRubyLines,
  onUpdateExportConfig,
  onJumpToTime,
  onLyricsSaved,
  onStartTask,
  onReloadCurrent,
}: LyricsAiTabProps) {
  const [autoFurigana, setAutoFurigana] = React.useState(true)
  const [stripKata, setStripKata] = React.useState(true)
  const [savingLyrics, setSavingLyrics] = React.useState(false)
  const [startingAi, setStartingAi] = React.useState(false)

  const handleSaveLyrics = async () => {
    if (!currentId) return
    setSavingLyrics(true)
    try {
      const info = await studioApi.saveLyrics(currentId, {
        lrc_text: lrcText,
        auto_furigana: autoFurigana,
        strip_katakana_ruby: stripKata,
      })
      onUpdateRubyLines(info.preview_lines || [])
      const msg = `歌词已保存并注音：共 ${info.sentences} 行，${info.total_units} 个音拍（缺失 ${info.pending_units}）。`
      onLyricsSaved(msg)
      toast.success(msg)
    } catch (e) {
      toast.error(`保存歌词失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingLyrics(false)
    }
  }

  const handleRunAi = async () => {
    if (!currentId || !exportConfig) return
    setStartingAi(true)
    try {
      const res = await studioApi.runAi(currentId, {
        sep_quality: exportConfig.sep_quality || "fast_mdx",
        align_scope: exportConfig.align_scope || "lrc_window",
      })
      toast.info("已启动三轨分离 + AI 逐字打轴任务")
      onStartTask(res.task_id, () => {
        toast.success("AI 分离与逐字打轴完成！")
        onReloadCurrent()
      })
    } catch (e) {
      toast.error(`启动 AI 任务失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setStartingAi(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>逐行歌词 LRC 编辑与自动注音</SectionHeading>

      <FieldGroup className="gap-2.5">
        <Field>
          <Textarea
            id="lrcTextarea"
            rows={8}
            value={lrcText}
            onChange={(e) => onChangeLrcText(e.target.value)}
            className="font-mono text-xs leading-relaxed"
          />
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <SwitchRow
            id="chkAutoFurigana"
            label="WinRT 自动汉字注音"
            checked={autoFurigana}
            onCheckedChange={setAutoFurigana}
          />
          <SwitchRow
            id="chkStripKata"
            label="去掉片假名多余注音"
            checked={stripKata}
            onCheckedChange={setStripKata}
          />
        </div>

        <Button
          className="w-full"
          disabled={!currentId || savingLyrics}
          onClick={handleSaveLyrics}
        >
          {savingLyrics ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <FileTextIcon data-icon="inline-start" />
          )}
          保存歌词并重新注音生成 .sug
        </Button>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">音轨分离 + SUG AI 逐字打轴</SectionHeading>

      <FieldGroup className="gap-2.5">
        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              人声/伴奏/和声分离模型
            </FieldLabel>
            <Select
              value={exportConfig?.sep_quality || "fast_mdx"}
              onValueChange={(v) => onUpdateExportConfig({ sep_quality: v })}
              disabled={!exportConfig}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="fast_mdx">
                    UVR MDX-Net（快速高质，~4 分钟）
                  </SelectItem>
                  <SelectItem value="hq_roformer">
                    BS/Mel-Band RoFormer（极限音质，较慢）
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              AI 逐字对齐范围
            </FieldLabel>
            <Select
              value={exportConfig?.align_scope || "lrc_window"}
              onValueChange={(v) => onUpdateExportConfig({ align_scope: v })}
              disabled={!exportConfig}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="lrc_window">
                    LRC 行锚点分窗（推荐，最稳）
                  </SelectItem>
                  <SelectItem value="whole">整曲自由对齐（无行时间时）</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <Button
          className="w-full"
          disabled={!currentId || startingAi}
          onClick={handleRunAi}
        >
          {startingAi ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <CpuIcon data-icon="inline-start" />
          )}
          一键执行三轨分离 + AI 逐字打轴
        </Button>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">当前注音与时间轴（点击行跳转预览）</SectionHeading>
      <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto rounded-lg border border-border bg-background/80 p-1.5">
        {rubyLines.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">
            暂无注音数据，请先保存歌词并生成 .sug
          </p>
        ) : (
          rubyLines.map((ln, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => {
                if (ln.start_ms != null) onJumpToTime(ln.start_ms + 700)
              }}
              className="flex items-center gap-2 rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-secondary/70 cursor-pointer"
            >
              <span className="min-w-16 font-mono text-[11px] tabular-nums text-primary">
                {ln.start_ms != null ? fmtMs(ln.start_ms) : "--:--"}
              </span>
              <span className="text-foreground/90">{ln.text}</span>
            </button>
          ))
        )}
      </div>
    </div>
  )
}
