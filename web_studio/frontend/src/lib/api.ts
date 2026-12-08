import type {
  BilibiliAccountStatus,
  BilibiliDraft,
  BilibiliDraftResponse,
  PartsData,
  ProjectSummary,
  RubyPreviewLine,
  SearchResponse,
  StudioConfig,
  SystemInfo,
  TaskInfo,
} from "@/types/studio"

export function fmtMs(ms: number): string {
  const s = Math.max(0, ms) / 1000
  const m = Math.floor(s / 60)
  const sec = (s % 60).toFixed(3).padStart(6, "0")
  return `${String(m).padStart(2, "0")}:${sec}`
}

export async function apiJson<T>(url: string, opts: RequestInit = {}): Promise<T> {
  const res = await fetch(url, opts)
  if (!res.ok) {
    const txt = await res.text()
    let message = txt || `HTTP ${res.status}`
    try {
      const parsed = JSON.parse(txt) as { detail?: string }
      if (parsed?.detail) message = parsed.detail
    } catch {
      // plain text error
    }
    throw new Error(message)
  }
  return res.json() as Promise<T>
}

export const studioApi = {
  getSystem: () => apiJson<SystemInfo>("/api/system"),
  listProjects: () => apiJson<ProjectSummary[]>("/api/projects"),
  getProject: (id: string) =>
    apiJson<ProjectSummary>(`/api/projects/${encodeURIComponent(id)}`),
  getParts: (id: string) =>
    apiJson<PartsData>(`/api/projects/${encodeURIComponent(id)}/parts`),
  saveParts: (id: string, parts: PartsData) =>
    apiJson<{ patched: string[]; combos: number }>(
      `/api/projects/${encodeURIComponent(id)}/parts`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          singers: parts.singers,
          lines: parts.lines,
        }),
      }
    ),
  saveConfig: (id: string, config: StudioConfig) =>
    apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/config`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    }),
  renderPreview: async (
    id: string,
    tMs: number,
    config: StudioConfig,
    signal?: AbortSignal
  ): Promise<Blob> => {
    const res = await fetch(`/api/projects/${encodeURIComponent(id)}/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ t_ms: tMs, config, preview_width: 1280 }),
      signal,
    })
    if (!res.ok) throw new Error(await res.text())
    return res.blob()
  },
  openGui: (id: string, kind: "sug" | "yurika") =>
    apiJson<{ ok: boolean; opened: string }>(
      `/api/projects/${encodeURIComponent(id)}/open-gui?kind=${encodeURIComponent(kind)}`,
      { method: "POST" }
    ),
  openFolder: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}/open-folder`, {
      method: "POST",
    }),
  searchSong: (query: string) =>
    apiJson<SearchResponse>("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    }),
  importSong: (payload: {
    source_input: string
    title: string
    artist: string
    credits: string
    lyrics_provider: string
    lyrics_track_id: string
  }) =>
    apiJson<{ task_id: string; project_id: string }>("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  uploadCover: (id: string, file: File) => {
    const fd = new FormData()
    fd.append("file", file)
    return apiJson<{ ok: boolean; cover: string }>(
      `/api/projects/${encodeURIComponent(id)}/cover`,
      { method: "POST", body: fd }
    )
  },
  uploadSingerAvatar: (
    id: string,
    singerId: string,
    file: File,
    meta?: { name?: string; short?: string; color?: string; zoom?: number; offset_x?: number; offset_y?: number }
  ) => {
    const fd = new FormData()
    fd.append("file", file)
    if (meta?.name) fd.append("singer_name", meta.name)
    if (meta?.short) fd.append("singer_short", meta.short)
    if (meta?.color) fd.append("singer_color", meta.color)
    if (meta?.zoom != null) fd.append("zoom", String(meta.zoom))
    if (meta?.offset_x != null) fd.append("offset_x", String(meta.offset_x))
    if (meta?.offset_y != null) fd.append("offset_y", String(meta.offset_y))
    return apiJson<{
      ok: boolean
      singer_id: string
      avatar: string
      config: StudioConfig
      version: number
    }>(
      `/api/projects/${encodeURIComponent(id)}/avatar/${encodeURIComponent(singerId)}`,
      { method: "POST", body: fd }
    )
  },
  deleteSingerAvatar: (id: string, singerId: string) =>
    apiJson<{ ok: boolean; config: StudioConfig }>(
      `/api/projects/${encodeURIComponent(id)}/avatar/${encodeURIComponent(singerId)}`,
      { method: "DELETE" }
    ),
  uploadAudio: (id: string, file: File) => {
    const fd = new FormData()
    fd.append("file", file)
    return apiJson<{ ok: boolean; duration_ms: number }>(
      `/api/projects/${encodeURIComponent(id)}/upload-audio`,
      { method: "POST", body: fd }
    )
  },
  saveLyrics: (
    id: string,
    payload: {
      lrc_text: string
      auto_furigana: boolean
      strip_katakana_ruby: boolean
    }
  ) =>
    apiJson<{
      sentences: number
      total_units: number
      pending_units: number
      preview_lines: RubyPreviewLine[]
    }>(`/api/projects/${encodeURIComponent(id)}/lyrics`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  runAi: (id: string, payload: { sep_quality: string; align_scope: string }) =>
    apiJson<{ task_id: string }>(`/api/projects/${encodeURIComponent(id)}/run-ai`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  startExport: (id: string, payload: { targets: string[]; config: StudioConfig }) =>
    apiJson<{ task_id: string }>(`/api/projects/${encodeURIComponent(id)}/export`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  getTask: (taskId: string) => apiJson<TaskInfo>(`/api/tasks/${encodeURIComponent(taskId)}`),
  getBilibiliStatus: () => apiJson<BilibiliAccountStatus>("/api/bilibili/status"),
  generateBilibiliQr: () =>
    apiJson<{ auth_code: string; url: string; qr_data_url: string }>(
      "/api/bilibili/qr/generate",
      { method: "POST" }
    ),
  pollBilibiliQr: (authCode: string) =>
    apiJson<{
      status: "waiting" | "scanned" | "expired" | "confirmed" | "error"
      message: string
      account?: BilibiliAccountStatus
    }>(`/api/bilibili/qr/poll?auth_code=${encodeURIComponent(authCode)}`),
  logoutBilibili: () => apiJson<{ ok: boolean }>("/api/bilibili/logout", { method: "POST" }),
  getBilibiliDraft: (id: string, reset = false) =>
    apiJson<BilibiliDraftResponse>(
      `/api/projects/${encodeURIComponent(id)}/bilibili-draft?reset=${reset ? "true" : "false"}`
    ),
  saveBilibiliDraft: (id: string, draft: BilibiliDraft) =>
    apiJson<{ ok: boolean; draft: BilibiliDraft }>(
      `/api/projects/${encodeURIComponent(id)}/bilibili-draft`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft }),
      }
    ),
  uploadBilibiliCover: (id: string, file: File) => {
    const fd = new FormData()
    fd.append("file", file)
    return apiJson<{ ok: boolean; cover_rel_path: string }>(
      `/api/projects/${encodeURIComponent(id)}/bilibili-cover`,
      { method: "POST", body: fd }
    )
  },
  publishBilibili: (id: string, draft: BilibiliDraft) =>
    apiJson<{ task_id: string }>(
      `/api/projects/${encodeURIComponent(id)}/bilibili-publish`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft }),
      }
    ),
}
