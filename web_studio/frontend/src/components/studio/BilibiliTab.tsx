import * as React from "react"
import { cn } from "cn"
import {
  CheckCircle2Icon,
  ExternalLinkIcon,
  LogOutIcon,
  PlusIcon,
  QrCodeIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SendIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { studioApi } from "@/lib/api"
import type {
  BilibiliAccountStatus,
  BilibiliAvailableVideo,
  BilibiliDraft,
  BilibiliPartition,
} from "@/types/studio"

interface BilibiliTabProps {
  currentId: string | null
  outputCount: number
  onGoToExport: () => void
  onStartTask: (taskId: string, onDone: () => void) => void
  onDialogOpenChange?: (open: boolean) => void
}

export function BilibiliTab({
  currentId,
  outputCount,
  onGoToExport,
  onStartTask,
  onDialogOpenChange,
}: BilibiliTabProps) {
  const [account, setAccount] = React.useState<BilibiliAccountStatus | null>(null)
  const [loadingDraft, setLoadingDraft] = React.useState(false)
  const [draft, setDraft] = React.useState<BilibiliDraft | null>(null)
  const [availableVideos, setAvailableVideos] = React.useState<BilibiliAvailableVideo[]>([])
  const [partitions, setPartitions] = React.useState<BilibiliPartition[]>([])
  const [tagInput, setTagInput] = React.useState("")
  const [coverBust, setCoverBust] = React.useState(0)
  const [savingDraft, setSavingDraft] = React.useState(false)
  const [publishing, setPublishing] = React.useState(false)

  // QR Login Dialog state
  const [qrOpen, setQrOpen] = React.useState(false)
  const [qrLoading, setQrLoading] = React.useState(false)
  const [qrDataUrl, setQrDataUrl] = React.useState<string | null>(null)
  const [qrAuthCode, setQrAuthCode] = React.useState<string | null>(null)
  const [qrStatusText, setQrStatusText] = React.useState("")
  const qrPollRef = React.useRef<number | null>(null)

  // Mandatory Publish Confirmation Dialog state
  const [confirmOpen, setConfirmOpen] = React.useState(false)

  const refreshAccount = React.useCallback(async () => {
    try {
      const st = await studioApi.getBilibiliStatus()
      setAccount(st)
    } catch {
      // ignore
    }
  }, [])

  const loadDraft = React.useCallback(
    async (reset = false) => {
      if (!currentId) return
      setLoadingDraft(true)
      try {
        const res = await studioApi.getBilibiliDraft(currentId, reset)
        setDraft(res.draft)
        setAvailableVideos(res.available_videos || [])
        setPartitions(res.partitions || [])
        if (reset) toast.success("已按 B站历史 NicoKara 风格重置草稿")
      } catch (e) {
        toast.error(`加载 B站投稿草稿失败: ${e instanceof Error ? e.message : String(e)}`)
      } finally {
        setLoadingDraft(false)
      }
    },
    [currentId]
  )

  React.useEffect(() => {
    refreshAccount()
  }, [refreshAccount])

  React.useEffect(() => {
    loadDraft(false)
  }, [loadDraft, outputCount])

  const stopQrPoll = React.useCallback(() => {
    if (qrPollRef.current) {
      window.clearInterval(qrPollRef.current)
      qrPollRef.current = null
    }
  }, [])

  React.useEffect(() => {
    return () => stopQrPoll()
  }, [stopQrPoll])

  const startQrLogin = async () => {
    stopQrPoll()
    setQrOpen(true)
    onDialogOpenChange?.(true)
    setQrLoading(true)
    setQrDataUrl(null)
    setQrAuthCode(null)
    setQrStatusText("正在获取 B站官方登录二维码...")
    try {
      const res = await studioApi.generateBilibiliQr()
      setQrDataUrl(res.qr_data_url)
      setQrAuthCode(res.auth_code)
      setQrStatusText("请打开手机 B站 App 扫描下方二维码")

      qrPollRef.current = window.setInterval(async () => {
        try {
          const poll = await studioApi.pollBilibiliQr(res.auth_code)
          setQrStatusText(poll.message)
          if (poll.status === "confirmed") {
            stopQrPoll()
            if (poll.account) setAccount(poll.account)
            else await refreshAccount()
            toast.success(poll.message || "B站账号登录成功！")
            setQrOpen(false)
            onDialogOpenChange?.(false)
          } else if (poll.status === "expired" || poll.status === "error") {
            stopQrPoll()
          }
        } catch {
          // transient network error, keep polling
        }
      }, 2000)
    } catch (e) {
      setQrStatusText(`获取二维码失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setQrLoading(false)
    }
  }

  const handleLogout = async () => {
    try {
      await studioApi.logoutBilibili()
      await refreshAccount()
      toast.info("已退出 B站登录并清除本地凭证")
    } catch (e) {
      toast.error(`退出失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const updateDraft = (patch: Partial<BilibiliDraft>) => {
    setDraft((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  const toggleVideoSelection = (relPath: string, checked: boolean) => {
    if (!draft) return
    const cur = draft.selected_videos || []
    const next = checked
      ? Array.from(new Set([...cur, relPath]))
      : cur.filter((p) => p !== relPath)
    updateDraft({ selected_videos: next })
  }

  const toggleSelfUsePrefix = (useSelfUse: boolean) => {
    if (!draft) return
    let nextTitle = draft.title || ""
    if (useSelfUse) {
      nextTitle = nextTitle.replace(/^【ニコカラ(?:\/自用)?】/, "【ニコカラ/自用】")
      if (!nextTitle.startsWith("【ニコカラ/自用】")) {
        nextTitle = `【ニコカラ/自用】${nextTitle}`
      }
    } else {
      nextTitle = nextTitle.replace(/^【ニコカラ\/自用】/, "【ニコカラ】")
    }
    updateDraft({ title: nextTitle.slice(0, 80), title_prefix_self_use: useSelfUse })
  }

  const addTag = () => {
    if (!draft) return
    const val = tagInput.trim()
    if (!val) return
    if (draft.tags.length >= 10) {
      toast.warning("B站最多支持 10 个标签")
      return
    }
    if (val.length > 20) {
      toast.warning("单个标签最长 20 字")
      return
    }
    if (!draft.tags.includes(val)) {
      updateDraft({ tags: [...draft.tags, val] })
    }
    setTagInput("")
  }

  const removeTag = (tag: string) => {
    if (!draft) return
    updateDraft({ tags: draft.tags.filter((t) => t !== tag) })
  }

  const handleUploadCover = async (file: File | undefined) => {
    if (!file || !currentId) return
    try {
      const res = await studioApi.uploadBilibiliCover(currentId, file)
      updateDraft({ cover_rel_path: res.cover_rel_path })
      setCoverBust(Date.now())
      toast.success("已更换 B站投稿封面")
    } catch (e) {
      toast.error(`上传封面失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const handleSaveDraft = async () => {
    if (!currentId || !draft) return
    setSavingDraft(true)
    try {
      await studioApi.saveBilibiliDraft(currentId, draft)
      toast.success("已保存 B站投稿草稿")
    } catch (e) {
      toast.error(`保存草稿失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setSavingDraft(false)
    }
  }

  const openConfirmPublish = () => {
    if (!draft) return
    if (!account?.biliup_ready) {
      toast.error("未找到 biliup.exe，请先检查 bin/biliup.exe")
      return
    }
    if (!account?.logged_in) {
      toast.warning("请先扫码登录 B站账号后再发布")
      startQrLogin()
      return
    }
    if (!draft.selected_videos.length) {
      toast.warning("请先导出视频并在上方至少勾选一个要发布的成品视频")
      return
    }
    if (!draft.title.trim()) {
      toast.warning("投稿标题不能为空")
      return
    }
    setConfirmOpen(true)
    onDialogOpenChange?.(true)
  }

  const handleConfirmPublish = async () => {
    if (!currentId || !draft) return
    setPublishing(true)
    setConfirmOpen(false)
    onDialogOpenChange?.(false)
    try {
      const res = await studioApi.publishBilibili(currentId, draft)
      toast.info("已开始直传投稿至 B站，请在左侧任务面板查看实时进度")
      onStartTask(res.task_id, () => {
        toast.success("B站投稿完成！已记录 BV 号")
        loadDraft(false)
      })
    } catch (e) {
      toast.error(`启动投稿失败: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setPublishing(false)
    }
  }

  if (!currentId) {
    return <p className="p-2 text-xs text-muted-foreground">请先加载歌曲工程。</p>
  }

  const coverUrl =
    draft?.cover_rel_path && currentId
      ? `/api/projects/${encodeURIComponent(currentId)}/files/${encodeURI(draft.cover_rel_path)}?v=${coverBust}`
      : null

  const activePartitionName =
    partitions.find((p) => p.tid === draft?.tid)?.name || `分区 ${draft?.tid ?? ""}`

  return (
    <div className="flex flex-col gap-3">
      {/* 1. Bilibili Account Status */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2.5">
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-foreground">B站投稿账号</span>
            <Badge
              variant="secondary"
              className={cn(
                "text-[10.5px] font-normal",
                account?.biliup_ready
                  ? "border border-studio-ok/30 bg-studio-ok-soft text-studio-ok"
                  : "text-destructive"
              )}
            >
              {account?.biliup_ready ? "biliup 就绪" : "缺少 biliup.exe"}
            </Badge>
          </div>
          {account?.logged_in ? (
            <div className="flex items-center gap-1.5 text-xs text-studio-ok">
              <CheckCircle2Icon className="size-3.5 shrink-0" />
              <span className="truncate font-medium">
                {account.uname} (UID {account.mid} · Lv.{account.level})
              </span>
            </div>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              尚未登录（扫码登录一次即可长期使用，凭证仅存本机）
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {account?.logged_in ? (
            <Button variant="outline" size="xs" onClick={handleLogout}>
              <LogOutIcon data-icon="inline-start" />
              退出
            </Button>
          ) : (
            <Button size="xs" onClick={startQrLogin}>
              <QrCodeIcon data-icon="inline-start" />
              扫码登录 B站
            </Button>
          )}
        </div>
      </div>

      {/* Last Published Banner */}
      {draft?.last_published?.url && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-studio-ok/35 bg-studio-ok-soft px-3 py-2 text-xs">
          <div className="min-w-0">
            <div className="font-semibold text-studio-ok">
              上次已成功投稿：{draft.last_published.bvid || "查看稿件管理"}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              {draft.last_published.published_at} · {draft.last_published.title}
            </div>
          </div>
          <Button variant="outline" size="xs" asChild className="shrink-0">
            <a href={draft.last_published.url} target="_blank" rel="noreferrer">
              <ExternalLinkIcon data-icon="inline-start" />
              打开视频
            </a>
          </Button>
        </div>
      )}

      {loadingDraft || !draft ? (
        <div className="flex items-center gap-2 py-8 justify-center text-xs text-muted-foreground">
          <Spinner className="size-4" />
          正在按 B站历史风格生成投稿草稿...
        </div>
      ) : (
        <>
          {/* 2. Select Exported Videos (Single-P default or Multi-P) */}
          <div className="flex items-center justify-between">
            <SectionHeading className="m-0">
              选择要投稿的成品视频（单 P / 多 P）
            </SectionHeading>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => loadDraft(true)}
              title="按 B站历史 NicoKara 规范重新生成标题、标签和简介"
            >
              <RotateCcwIcon data-icon="inline-start" />
              重置模板
            </Button>
          </div>

          {availableVideos.length === 0 ? (
            <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-secondary/20 p-3 text-xs text-muted-foreground">
              <span>当前工程尚无已渲染的 MKV/MP4 成品视频，请先渲染验收后再发布。</span>
              <Button variant="outline" size="xs" className="self-start" onClick={onGoToExport}>
                前往「导出材料」渲染视频
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              {availableVideos.map((v) => {
                const checked = draft.selected_videos.includes(v.rel_path)
                return (
                  <div
                    key={v.rel_path}
                    className={cn(
                      "flex flex-col gap-1.5 rounded-lg border border-border bg-secondary/35 px-2.5 py-2",
                      checked && "border-primary/50 bg-primary/10"
                    )}
                  >
                    <label className="flex items-center justify-between gap-2 cursor-pointer text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(c) => toggleVideoSelection(v.rel_path, Boolean(c))}
                        />
                        <span className="truncate font-medium text-foreground">{v.name}</span>
                      </div>
                      <Badge variant="outline" className="shrink-0 text-[10.5px] tabular-nums">
                        {v.size_mb} MB
                      </Badge>
                    </label>
                    {checked && draft.selected_videos.length > 1 && (
                      <div className="flex items-center gap-2 pl-6">
                        <span className="text-[11px] text-muted-foreground shrink-0">分P名</span>
                        <Input
                          value={draft.part_titles[v.rel_path] || v.part_title}
                          onChange={(e) =>
                            updateDraft({
                              part_titles: {
                                ...draft.part_titles,
                                [v.rel_path]: e.target.value,
                              },
                            })
                          }
                          className="h-7 text-xs"
                        />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <Separator />

          {/* 3. Video Metadata (Auto-filled clean NicoKara draft) */}
          <SectionHeading className="mt-0">稿件信息（已按历史 NicoKara 风格自动填充）</SectionHeading>

          <FieldGroup className="gap-2.5">
            {/* Title */}
            <Field>
              <div className="flex items-center justify-between gap-2">
                <FieldLabel htmlFor="bili_title" className="text-xs text-muted-foreground">
                  稿件标题（{draft.title.length}/80）
                </FieldLabel>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
                  <Checkbox
                    checked={draft.title.startsWith("【ニコカラ/自用】")}
                    onCheckedChange={(c) => toggleSelfUsePrefix(Boolean(c))}
                  />
                  加「/自用」前缀
                </label>
              </div>
              <Input
                id="bili_title"
                maxLength={80}
                value={draft.title}
                onChange={(e) => updateDraft({ title: e.target.value })}
              />
            </Field>

            {/* Cover thumbnail preview */}
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                视频封面（默认纯净 16:9 原图，不叠多余文字）
              </FieldLabel>
              <div className="flex items-center gap-3 rounded-lg border border-border bg-secondary/30 p-2">
                <div className="aspect-video w-36 shrink-0 overflow-hidden rounded-md border border-border bg-black">
                  {coverUrl ? (
                    <img
                      src={coverUrl}
                      alt="B站投稿封面"
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="flex size-full items-center justify-center text-[11px] text-muted-foreground">
                      暂无封面
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col gap-1.5 min-w-0">
                  <span className="truncate text-[11px] text-muted-foreground">
                    {draft.cover_rel_path || "未选择封面"}
                  </span>
                  <label className="inline-flex">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        handleUploadCover(e.target.files?.[0])
                        e.target.value = ""
                      }}
                    />
                    <span className="inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-secondary cursor-pointer">
                      <UploadIcon className="size-3.5" />
                      更换自定义封面
                    </span>
                  </label>
                </div>
              </div>
            </Field>

            {/* Partition + Copyright */}
            <div className="grid grid-cols-2 gap-2.5">
              <Field>
                <FieldLabel className="text-xs text-muted-foreground">投稿分区</FieldLabel>
                <Select
                  value={String(draft.tid)}
                  onValueChange={(v) => updateDraft({ tid: Number(v) })}
                >
                  <SelectTrigger className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectGroup>
                      {partitions.map((p) => (
                        <SelectItem key={p.tid} value={String(p.tid)}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>

              <Field>
                <FieldLabel className="text-xs text-muted-foreground">稿件类型</FieldLabel>
                <Select
                  value={String(draft.copyright)}
                  onValueChange={(v) => updateDraft({ copyright: Number(v) })}
                >
                  <SelectTrigger className="w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    <SelectGroup>
                      <SelectItem value="1">自制</SelectItem>
                      <SelectItem value="2">转载</SelectItem>
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </div>

            {draft.copyright === 2 && (
              <Field>
                <FieldLabel htmlFor="bili_source" className="text-xs text-muted-foreground">
                  转载来源链接
                </FieldLabel>
                <Input
                  id="bili_source"
                  value={draft.source}
                  onChange={(e) => updateDraft({ source: e.target.value })}
                />
              </Field>
            )}

            {/* Hi-Res & No-Reprint toggles */}
            <div className="grid grid-cols-2 gap-2">
              <SwitchRow
                id="bili_hires"
                label="开启 Hi-Res 无损音质"
                checked={Boolean(draft.hires)}
                onCheckedChange={(v) => updateDraft({ hires: v ? 1 : 0 })}
              />
              <SwitchRow
                id="bili_no_reprint"
                label="未经授权禁止转载"
                checked={Boolean(draft.no_reprint)}
                onCheckedChange={(v) => updateDraft({ no_reprint: v ? 1 : 0 })}
              />
            </div>

            {/* Tags */}
            <Field>
              <FieldLabel className="text-xs text-muted-foreground">
                标签（{draft.tags.length}/10）
              </FieldLabel>
              <div className="flex flex-wrap gap-1.5 pb-1">
                {draft.tags.map((t) => (
                  <Badge
                    key={t}
                    variant="secondary"
                    className="gap-1 pr-1 text-[11px] font-normal"
                  >
                    <span>{t}</span>
                    <button
                      type="button"
                      onClick={() => removeTag(t)}
                      className="rounded-full p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                      aria-label={`移除标签 ${t}`}
                    >
                      <XIcon className="size-2.5" />
                    </button>
                  </Badge>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      addTag()
                    }
                  }}
                  className="h-8 flex-1 text-xs"
                  disabled={draft.tags.length >= 10}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={draft.tags.length >= 10}
                  onClick={addTag}
                >
                  <PlusIcon data-icon="inline-start" />
                  添加标签
                </Button>
              </div>
            </Field>

            {/* Description */}
            <Field>
              <FieldLabel htmlFor="bili_desc" className="text-xs text-muted-foreground">
                视频简介（纯净官方制作信息）
              </FieldLabel>
              <Textarea
                id="bili_desc"
                rows={5}
                value={draft.desc}
                onChange={(e) => updateDraft({ desc: e.target.value })}
                className="text-xs leading-relaxed"
              />
            </Field>

            {/* Dynamic */}
            <Field>
              <FieldLabel htmlFor="bili_dynamic" className="text-xs text-muted-foreground">
                粉丝动态文案（留空则不额外发文字）
              </FieldLabel>
              <Input
                id="bili_dynamic"
                value={draft.dynamic}
                onChange={(e) => updateDraft({ dynamic: e.target.value })}
                className="text-xs"
              />
            </Field>
          </FieldGroup>

          {/* 4. Action Buttons */}
          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="outline"
              disabled={savingDraft}
              onClick={handleSaveDraft}
            >
              {savingDraft ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SaveIcon data-icon="inline-start" />
              )}
              保存草稿
            </Button>
            <Button
              className="flex-1"
              disabled={publishing}
              onClick={openConfirmPublish}
            >
              {publishing ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <SendIcon data-icon="inline-start" />
              )}
              预览并确认发布到 B站
            </Button>
          </div>
        </>
      )}

      {/* QR Login Dialog */}
      <Dialog
        open={qrOpen}
        onOpenChange={(open) => {
          setQrOpen(open)
          onDialogOpenChange?.(open)
          if (!open) stopQrPoll()
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>扫码登录 B站</DialogTitle>
            <DialogDescription>
              使用官方 TV 接口扫码登录，凭证仅加密/本地保存于本机，用于 biliup 高速投稿。
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3 py-2">
            <div className="flex size-52 items-center justify-center rounded-xl border border-border bg-white p-2">
              {qrLoading ? (
                <Spinner className="size-6 text-black" />
              ) : qrDataUrl ? (
                <img src={qrDataUrl} alt="B站登录二维码" className="size-full object-contain" />
              ) : (
                <span className="text-xs text-zinc-500">二维码未就绪</span>
              )}
            </div>
            <p className="text-center text-xs text-muted-foreground">{qrStatusText}</p>
            {qrAuthCode && (
              <Button variant="outline" size="xs" onClick={startQrLogin}>
                <RefreshCwIcon data-icon="inline-start" />
                刷新二维码
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Mandatory Pre-Publish Confirmation Dialog */}
      <Dialog
        open={confirmOpen}
        onOpenChange={(open) => {
          setConfirmOpen(open)
          onDialogOpenChange?.(open)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>确认投稿到 B站</DialogTitle>
            <DialogDescription>
              请最后核对以下稿件信息，确认无误后点击「确认立即投稿」开始高速直传。
            </DialogDescription>
          </DialogHeader>

          {draft && (
            <div className="flex flex-col gap-2.5 rounded-lg border border-border bg-secondary/35 p-3 text-xs">
              <div className="flex items-start gap-3">
                {coverUrl && (
                  <img
                    src={coverUrl}
                    alt="确认封面"
                    className="aspect-video w-32 shrink-0 rounded-md border border-border object-cover"
                  />
                )}
                <div className="flex flex-1 flex-col gap-1 min-w-0">
                  <div className="font-semibold text-foreground leading-snug">
                    {draft.title}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    账号：{account?.uname} · 分区：{activePartitionName} ·{" "}
                    {draft.copyright === 1 ? "自制" : "转载"}
                    {draft.hires ? " · Hi-Res 无损" : ""}
                  </div>
                </div>
              </div>

              <Separator />

              <div className="flex flex-col gap-1">
                <span className="text-[11px] font-semibold text-muted-foreground">
                  上传文件（{draft.selected_videos.length} P）
                </span>
                {draft.selected_videos.map((rel, i) => (
                  <div key={rel} className="truncate font-mono text-[11px] text-foreground">
                    P{i + 1}: {draft.part_titles[rel] || rel} ({rel})
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-1">
                {draft.tags.map((t) => (
                  <Badge key={t} variant="outline" className="text-[10.5px] font-normal">
                    #{t}
                  </Badge>
                ))}
              </div>

              {draft.desc && (
                <pre className="max-h-24 overflow-y-auto whitespace-pre-wrap rounded bg-background/70 p-2 font-sans text-[11px] text-muted-foreground">
                  {draft.desc}
                </pre>
              )}
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setConfirmOpen(false)
                onDialogOpenChange?.(false)
              }}
            >
              返回修改
            </Button>
            <Button onClick={handleConfirmPublish} disabled={publishing}>
              <SendIcon data-icon="inline-start" />
              确认立即投稿
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
