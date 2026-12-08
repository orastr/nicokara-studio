import {
  CpuIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SaveIcon,
  SlidersHorizontalIcon,
  SubtitlesIcon,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { ProjectSummary } from "@/types/studio"

interface TopbarProps {
  gpuLabel: string
  projects: ProjectSummary[]
  currentId: string | null
  savingConfig: boolean
  onSelectProject: (id: string) => void
  onRefreshProjects: () => void
  onOpenGuiSug: () => void
  onOpenGuiYurika: () => void
  onOpenFolder: () => void
  onQuickSave: () => void
}

function shortGpuText(raw: string): string {
  const m = raw.match(/(RTX\s*\d+\w*|GTX\s*\d+\w*|RX\s*\d+\w*|Arc\s*\w+|CPU\s*模式?)/i)
  if (m) return m[1].toUpperCase()
  return raw.replace(/^GPU:\s*/i, "").split(",")[0].slice(0, 16)
}

export function Topbar({
  gpuLabel,
  projects,
  currentId,
  savingConfig,
  onSelectProject,
  onRefreshProjects,
  onOpenGuiSug,
  onOpenGuiYurika,
  onOpenFolder,
  onQuickSave,
}: TopbarProps) {
  const compactGpu = shortGpuText(gpuLabel)
  return (
    <header className="flex h-13 shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3.5 overflow-hidden">
      <div className="flex items-center gap-2 min-w-0 shrink">
        <div className="flex items-center gap-2 shrink-0">
          <span className="size-2.5 rounded-full bg-primary shadow-[0_0_10px_var(--primary)]" />
          <span className="text-sm font-semibold tracking-tight text-foreground whitespace-nowrap">
            NicoKara Studio
          </span>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge
              variant="secondary"
              className="hidden md:inline-flex shrink-0 gap-1 border border-studio-ok/30 bg-studio-ok-soft text-studio-ok font-normal text-[11px] px-2 py-0.5 cursor-default"
            >
              <CpuIcon className="size-3 shrink-0" />
              <span className="whitespace-nowrap">{compactGpu}</span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent>{gpuLabel}</TooltipContent>
        </Tooltip>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <Select
          value={currentId || undefined}
          onValueChange={onSelectProject}
          disabled={projects.length === 0}
        >
          <SelectTrigger
            id="projectSelect"
            size="sm"
            className="w-44 xl:w-56 bg-background/80 text-xs"
            aria-label="切换当前歌曲工程"
          >
            <SelectValue placeholder="选择歌曲工程..." />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectGroup>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.artist ? `${p.title} - ${p.artist}` : p.title}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={onRefreshProjects}
              aria-label="刷新工程列表"
            >
              <RefreshCwIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>重新扫描本地工程列表</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={!currentId}
              onClick={onOpenGuiSug}
            >
              <SlidersHorizontalIcon data-icon="inline-start" />
              <span className="hidden lg:inline">GUI </span>精修轴
            </Button>
          </TooltipTrigger>
          <TooltipContent>在 Lin-K Lyrics (SUG) 中精修逐字时间轴</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={!currentId}
              onClick={onOpenGuiYurika}
            >
              <SubtitlesIcon data-icon="inline-start" />
              <span className="hidden lg:inline">GUI </span>字幕工程
            </Button>
          </TooltipTrigger>
          <TooltipContent>在 Lin-K Lyrics 中打开字幕渲染工程</TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              disabled={!currentId}
              onClick={onOpenFolder}
            >
              <FolderOpenIcon data-icon="inline-start" />
              成品目录
            </Button>
          </TooltipTrigger>
          <TooltipContent>打开当前工程的成品输出目录</TooltipContent>
        </Tooltip>

        <Button
          size="sm"
          disabled={!currentId || savingConfig}
          onClick={onQuickSave}
        >
          {savingConfig ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <SaveIcon data-icon="inline-start" />
          )}
          保存工程
        </Button>
      </div>
    </header>
  )
}
