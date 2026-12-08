import * as React from "react"
import { cn } from "cn"
import { DownloadCloudIcon, SearchIcon, UploadIcon } from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { SectionHeading } from "@/components/studio/StudioControls"
import { studioApi } from "@/lib/api"
import type {
  LyricsSearchCandidate,
  SearchResponse,
  VideoSearchCandidate,
} from "@/types/studio"

interface ImportTabProps {
  currentId: string | null
  onStartTask: (taskId: string, onDone: () => void) => void
  onRefreshProjects: (selectId?: string) => void
  onReloadCurrent: () => void
  onCoverUploaded: () => void
}

export function ImportTab({
  currentId,
  onStartTask,
  onRefreshProjects,
  onReloadCurrent,
  onCoverUploaded,
}: ImportTabProps) {
  const [sourceInput, setSourceInput] = React.useState("")
  const [title, setTitle] = React.useState("")
  const [artist, setArtist] = React.useState("")
  const [credits, setCredits] = React.useState("")
  const [searching, setSearching] = React.useState(false)
  const [importing, setImporting] = React.useState(false)
  const [searchRes, setSearchRes] = React.useState<SearchResponse | null>(null)
  const [selectedVideo, setSelectedVideo] = React.useState<VideoSearchCandidate | null>(
    null
  )
  const [selectedLyrics, setSelectedLyrics] =
    React.useState<LyricsSearchCandidate | null>(null)

  const handleSearch = async () => {
    const q = sourceInput.trim()
    if (!q) {
      toast.warning("请输入歌名、关键词或链接")
      return
    }
    setSearching(true)
    try {
      const res = await studioApi.searchSong(q)
      setSearchRes(res)
      setSelectedVideo(null)
      setSelectedLyrics(null)
      if (res.netease_direct) {
        if (!title && res.netease_direct.title) setTitle(res.netease_direct.title)
        if (!artist && res.netease_direct.artist) setArtist(res.netease_direct.artist)
        if (!credits && res.netease_direct.credits) setCredits(res.netease_direct.credits)
      }
      toast.success("检索完成，请点选候选项或直接导入")
    } catch (e) {
      toast.error(`检索失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSearching(false)
    }
  }

  const handleStartImport = async () => {
    if (!sourceInput.trim() && !title.trim()) {
      toast.warning("请提供 B站 / YouTube / 网易云链接或歌名")
      return
    }
    setImporting(true)
    try {
      const res = await studioApi.importSong({
        source_input: sourceInput.trim(),
        title: title.trim(),
        artist: artist.trim(),
        credits: credits.trim(),
        lyrics_provider: selectedLyrics?.provider_id || "",
        lyrics_track_id: selectedLyrics?.track_id || "",
      })
      toast.info("已开始导入任务，请在左侧任务面板查看进度")
      onStartTask(res.task_id, () => {
        toast.success("歌曲导入完成！")
        onRefreshProjects(res.project_id)
      })
    } catch (e) {
      toast.error(`导入请求失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setImporting(false)
    }
  }

  const handleAudioUpload = async (file: File | undefined) => {
    if (!file || !currentId) return
    try {
      await studioApi.uploadAudio(currentId, file)
      toast.success("已替换本地无损音源")
      onReloadCurrent()
    } catch (e) {
      toast.error(`上传音源失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleCoverUpload = async (file: File | undefined) => {
    if (!file || !currentId) return
    try {
      await studioApi.uploadCover(currentId, file)
      toast.success("已替换自定义封面图")
      onCoverUploaded()
    } catch (e) {
      toast.error(`上传封面失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>在线链接或歌名搜索导入</SectionHeading>

      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="importInput" className="text-xs text-muted-foreground">
            B站 / YouTube / 网易云链接，或直接输入歌名
          </FieldLabel>
          <div className="flex items-center gap-2">
            <Input
              id="importInput"
              value={sourceInput}
              onChange={(e) => setSourceInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSearch()
              }}
              className="flex-1"
            />
            <Button
              variant="secondary"
              disabled={searching}
              onClick={handleSearch}
            >
              {searching ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SearchIcon data-icon="inline-start" />
              )}
              {searching ? "检索中" : "检索"}
            </Button>
          </div>
        </Field>

        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel htmlFor="importTitle" className="text-xs text-muted-foreground">
              曲名（留空自动识别）
            </FieldLabel>
            <Input
              id="importTitle"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="importArtist" className="text-xs text-muted-foreground">
              歌手（留空自动识别）
            </FieldLabel>
            <Input
              id="importArtist"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
            />
          </Field>
        </div>

        <Field>
          <FieldLabel htmlFor="importCredits" className="text-xs text-muted-foreground">
            词曲编信息（常驻左上角，可选）
          </FieldLabel>
          <Input
            id="importCredits"
            value={credits}
            onChange={(e) => setCredits(e.target.value)}
          />
        </Field>
      </FieldGroup>

      {searchRes && (
        <div className="flex flex-col gap-2">
          <SectionHeading>视频 / 音源候选（点击选中）</SectionHeading>
          <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-1">
            {(searchRes.videos || []).length === 0 ? (
              <p className="text-xs text-muted-foreground">未找到视频候选。</p>
            ) : (
              (searchRes.videos || []).map((v, i) => {
                const active = selectedVideo?.url === v.url
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setSelectedVideo(v)
                      setSourceInput(v.url)
                      if (!title) setTitle(v.title)
                      if (!artist) setArtist(v.uploader.replace(" - Topic", ""))
                    }}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-left transition-colors cursor-pointer hover:border-primary/60",
                      active && "border-primary bg-primary/15"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-foreground">
                        {v.title}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {v.uploader} · {v.duration}s
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      YouTube
                    </Badge>
                  </button>
                )
              })
            )}
          </div>

          <SectionHeading>五源歌词候选（点击选中）</SectionHeading>
          <div className="flex max-h-48 flex-col gap-1.5 overflow-y-auto pr-1">
            {(searchRes.lyrics || []).length === 0 ? (
              <p className="text-xs text-muted-foreground">未找到歌词候选。</p>
            ) : (
              (searchRes.lyrics || []).map((l, i) => {
                const active =
                  selectedLyrics?.provider_id === l.provider_id &&
                  selectedLyrics?.track_id === l.track_id
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      setSelectedLyrics(l)
                      if (!title) setTitle(l.title)
                      if (!artist) setArtist(l.artist)
                    }}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-left transition-colors cursor-pointer hover:border-primary/60",
                      active && "border-primary bg-primary/15"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-foreground">
                        {l.title}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        {l.artist}
                        {l.album ? ` · ${l.album}` : ""}
                      </div>
                    </div>
                    <Badge variant="outline" className="shrink-0 text-[10px]">
                      {l.provider_name}
                    </Badge>
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}

      <Button
        className="w-full"
        disabled={importing}
        onClick={handleStartImport}
      >
        {importing ? (
          <Spinner data-icon="inline-start" />
        ) : (
          <DownloadCloudIcon data-icon="inline-start" />
        )}
        一键导入创建工程
      </Button>

      <Separator className="my-2" />

      <SectionHeading className="mt-0">为当前工程替换本地素材</SectionHeading>
      <div className="grid grid-cols-2 gap-2.5">
        <Field>
          <FieldLabel htmlFor="uploadAudioInput" className="text-xs text-muted-foreground">
            <UploadIcon className="size-3.5" />
            上传本地音源（FLAC/WAV/MP3）
          </FieldLabel>
          <Input
            id="uploadAudioInput"
            type="file"
            accept="audio/*,video/*"
            disabled={!currentId}
            onChange={(e) => {
              handleAudioUpload(e.target.files?.[0])
              e.target.value = ""
            }}
            className="text-xs file:text-xs file:text-foreground"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="uploadCoverInput" className="text-xs text-muted-foreground">
            <UploadIcon className="size-3.5" />
            上传自定义封面图（PNG/JPG）
          </FieldLabel>
          <Input
            id="uploadCoverInput"
            type="file"
            accept="image/*"
            disabled={!currentId}
            onChange={(e) => {
              handleCoverUpload(e.target.files?.[0])
              e.target.value = ""
            }}
            className="text-xs file:text-xs file:text-foreground"
          />
        </Field>
      </div>
    </div>
  )
}
