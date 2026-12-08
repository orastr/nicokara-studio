export type StageMode = "mv" | "rendered" | "frame"
export type AudioStem = "on_vocal" | "vocals" | "lead_vocal"

export interface StylePreset {
  name: string
  before_text: string
  before_stroke: string
  before_stroke2: string
  after_text: string
  after_grad_enabled: boolean
  after_grad_start: string
  after_grad_end: string
  after_stroke: string
  after_stroke2: string
  after_glow: string
  lit_fill: string
  lit_stroke: string
  title_color: string
  credits_color: string
  bg_tint: string
}

export interface SystemInfo {
  gpu: string
  fonts: {
    preferred: string[]
    all: string[]
  }
  presets: Record<string, StylePreset>
  songs_root: string
  gui_exe: string
}

export interface StudioMetaConfig {
  title: string
  artist: string
  credits: string
  source_url?: string
  duration_ms: number
}

export interface StudioCoverConfig {
  mode: string
  crop_square: boolean
  card_size: number
  card_y: number
  card_x: number
  border_radius: number
  border_enabled: boolean
  border_color: string
  border_alpha?: number
  shadow_enabled: boolean
  bg_blur: number
  bg_brightness: number
  bg_saturation: number
  vignette_strength: number
  bg_tint: string
  solid_color: string
}

export interface StudioSubtitleConfig {
  font_family: string
  font_family_latin: string
  font_size_px: number
  font_weight: number
  italic: boolean
  letter_spacing_px: number
  ruby_font_size_px: number
  ruby_gap_px: number
  before_text: string
  before_stroke: string
  before_stroke2: string
  after_text: string
  after_grad_enabled: boolean
  after_grad_start: string
  after_grad_end: string
  after_stroke: string
  after_stroke2: string
  after_glow: string
  stroke_width_px: number
  stroke2_enabled?: boolean
  stroke2_width_px: number
  ruby_stroke_width_px?: number
  ruby_stroke2_width_px?: number
  decoration_after: string
  glow_radius_px: number
  line_y_position?: string
  line_y_margin_px: number
  dual_line_layout?: boolean
  line_horizontal_layout: string
  line_gap_px: number
  row1_offset_x: number
  row2_offset_x: number
  karaoke_anim: string
  entry_anim?: string
  exit_anim?: string
}

export interface StudioSignalConfig {
  lit_enabled: boolean
  lit_position: string
  lit_number: number
  lit_size: number
  lit_tracking: number
  lit_offset_x: number
  lit_offset_y: number
  lit_fill_color: string
  lit_stroke_color: string
  lit_stroke_width?: number
  signals_duration_ms?: number
}

export interface StudioTitleOverlayConfig {
  enabled: boolean
  show_mode: string
  anchor: string
  offset_x: number
  offset_y: number
  main_font_size: number
  credits_font_size: number
  title_color: string
  credits_color: string
  show_credits: boolean
}

export interface StudioExportConfig {
  fps: number
  encoder_mode: string
  codec: string
  crf?: number
  preset?: string
  sep_quality: string
  align_scope: string
}

export interface SingerAvatarConfig {
  enabled?: boolean
  size?: number
  offset_x?: number
  offset_y?: number
  gap?: number
}

export interface StudioConfig {
  meta: StudioMetaConfig
  cover: StudioCoverConfig
  subtitle: StudioSubtitleConfig
  signal: StudioSignalConfig
  title_overlay: StudioTitleOverlayConfig
  export: StudioExportConfig
  singers?: Singer[]
  singer_avatars?: SingerAvatarConfig
  [key: string]: unknown
}

export interface OutputFileItem {
  name: string
  rel_path: string
  size_mb: number
}

export interface RubyPreviewLine {
  start_ms: number | null
  text: string
}

export interface ProjectSummary {
  id: string
  title: string
  artist: string
  duration_ms: number
  has_audio: boolean
  has_video: boolean
  has_rendered_video: boolean
  has_cover: boolean
  has_lyrics: boolean
  has_stems: boolean
  has_harmony: boolean
  has_timed_sug: boolean
  outputs: OutputFileItem[]
  config: StudioConfig
  lrc_text?: string
  ruby_lines?: RubyPreviewLine[]
}

export interface Singer {
  id: string
  name: string
  short?: string
  color: string
  stroke?: string
  key?: string
  avatar?: string
}

export interface PartSegment {
  text: string
  singer_ids: string[]
}

export interface PartChar {
  c: string
  r?: string
  s: number
  e: number
}

export interface PartLine {
  full_text: string
  start_ms: number | null
  end_ms: number | null
  segments: PartSegment[]
  chars?: PartChar[]
  [key: string]: unknown
}

export interface PartsData {
  singers: Singer[]
  lines: PartLine[]
}

export interface VideoSearchCandidate {
  title: string
  uploader: string
  duration: number | string
  url: string
}

export interface LyricsSearchCandidate {
  title: string
  artist: string
  album?: string
  provider_id: string
  provider_name: string
  track_id: string
}

export interface SearchResponse {
  netease_direct?: {
    title?: string
    artist?: string
    credits?: string
    cover_url?: string
    lrc?: string
  }
  videos?: VideoSearchCandidate[]
  lyrics?: LyricsSearchCandidate[]
}

export interface TaskInfo {
  id: string
  kind: string
  project_id: string
  label: string
  status: "idle" | "running" | "done" | "error"
  percent: number
  message: string
  logs: string[]
  started_at?: number
  finished_at?: number | null
}

export interface BilibiliAccountStatus {
  biliup_ready: boolean
  biliup_path: string
  logged_in: boolean
  uname: string
  mid: number
  face: string
  level: number
  cookies_path: string
}

export interface BilibiliAvailableVideo {
  rel_path: string
  name: string
  part_title: string
  size_mb: number
}

export interface BilibiliPartition {
  tid: number
  name: string
}

export interface BilibiliPublishRecord {
  bvid: string
  aid: string
  url: string
  title: string
  published_at: string
}

export interface BilibiliDraft {
  title: string
  title_prefix_self_use?: boolean
  tid: number
  copyright: number
  source: string
  no_reprint: number
  hires: number
  tags: string[]
  desc: string
  dynamic: string
  cover_rel_path: string
  selected_videos: string[]
  part_titles: Record<string, string>
  dtime: number
  last_published?: BilibiliPublishRecord | null
}

export interface BilibiliDraftResponse {
  draft: BilibiliDraft
  available_videos: BilibiliAvailableVideo[]
  partitions: BilibiliPartition[]
}
