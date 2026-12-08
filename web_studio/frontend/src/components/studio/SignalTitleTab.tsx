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
import {
  ColorField,
  SectionHeading,
  SliderField,
  SwitchRow,
} from "@/components/studio/StudioControls"
import type {
  StudioMetaConfig,
  StudioSignalConfig,
  StudioTitleOverlayConfig,
} from "@/types/studio"

interface SignalTitleTabProps {
  meta: StudioMetaConfig | null
  signal: StudioSignalConfig | null
  titleOverlay: StudioTitleOverlayConfig | null
  onUpdateMeta: (patch: Partial<StudioMetaConfig>) => void
  onUpdateSignal: (patch: Partial<StudioSignalConfig>) => void
  onUpdateTitleOverlay: (patch: Partial<StudioTitleOverlayConfig>) => void
}

export function SignalTitleTab({
  meta,
  signal,
  titleOverlay,
  onUpdateMeta,
  onUpdateSignal,
  onUpdateTitleOverlay,
}: SignalTitleTabProps) {
  if (!meta || !signal || !titleOverlay) {
    return (
      <p className="text-xs text-muted-foreground p-2">请先加载歌曲工程。</p>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>开头 / 间奏导唱圆点</SectionHeading>

      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5 items-center">
          <SwitchRow
            id="sig_lit_enabled"
            label="启用导唱圆点"
            checked={Boolean(signal.lit_enabled)}
            onCheckedChange={(v) => onUpdateSignal({ lit_enabled: v })}
          />
          <Select
            value={signal.lit_position || "left"}
            onValueChange={(v) => onUpdateSignal({ lit_position: v })}
          >
            <SelectTrigger className="w-full text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper">
              <SelectGroup>
                <SelectItem value="left">歌词正左侧（自动避假名）</SelectItem>
                <SelectItem value="top">歌词上方</SelectItem>
                <SelectItem value="custom">自定义 X / Y 偏移</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <SliderField
            id="sig_lit_number"
            label="圆点个数"
            value={Number(signal.lit_number)}
            min={2}
            max={6}
            step={1}
            onChange={(v) => onUpdateSignal({ lit_number: v })}
          />
          <SliderField
            id="sig_lit_size"
            label="圆点直径"
            value={Number(signal.lit_size)}
            min={14}
            max={48}
            step={1}
            onChange={(v) => onUpdateSignal({ lit_size: v })}
          />
          <SliderField
            id="sig_lit_tracking"
            label="圆点间距"
            value={Number(signal.lit_tracking)}
            min={0}
            max={20}
            step={1}
            onChange={(v) => onUpdateSignal({ lit_tracking: v })}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SliderField
            id="sig_lit_offset_x"
            label="自定义偏移 X"
            value={Number(signal.lit_offset_x)}
            min={-360}
            max={200}
            step={2}
            onChange={(v) => onUpdateSignal({ lit_offset_x: v })}
          />
          <SliderField
            id="sig_lit_offset_y"
            label="自定义偏移 Y"
            value={Number(signal.lit_offset_y)}
            min={-120}
            max={140}
            step={2}
            onChange={(v) => onUpdateSignal({ lit_offset_y: v })}
          />
          <ColorField
            id="sig_lit_fill_color"
            label="圆点填充色"
            value={signal.lit_fill_color}
            onChange={(v) => onUpdateSignal({ lit_fill_color: v })}
          />
          <ColorField
            id="sig_lit_stroke_color"
            label="圆点描边色"
            value={signal.lit_stroke_color}
            onChange={(v) => onUpdateSignal({ lit_stroke_color: v })}
          />
        </div>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">标题、歌手与词曲编叠层</SectionHeading>

      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel htmlFor="meta_title" className="text-xs text-muted-foreground">
              曲名
            </FieldLabel>
            <Input
              id="meta_title"
              value={meta.title || ""}
              onChange={(e) => onUpdateMeta({ title: e.target.value })}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="meta_artist" className="text-xs text-muted-foreground">
              歌手
            </FieldLabel>
            <Input
              id="meta_artist"
              value={meta.artist || ""}
              onChange={(e) => onUpdateMeta({ artist: e.target.value })}
            />
          </Field>
        </div>

        <Field>
          <FieldLabel htmlFor="meta_credits" className="text-xs text-muted-foreground">
            词曲编信息（不填则不显示）
          </FieldLabel>
          <Input
            id="meta_credits"
            value={meta.credits || ""}
            onChange={(e) => onUpdateMeta({ credits: e.target.value })}
          />
        </Field>

        <div className="grid grid-cols-2 gap-2">
          <SwitchRow
            id="tit_enabled"
            label="显示标题信息"
            checked={Boolean(titleOverlay.enabled)}
            onCheckedChange={(v) => onUpdateTitleOverlay({ enabled: v })}
          />
          <SwitchRow
            id="tit_show_credits"
            label="显示词曲编行"
            checked={Boolean(titleOverlay.show_credits)}
            onCheckedChange={(v) => onUpdateTitleOverlay({ show_credits: v })}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              显示时段
            </FieldLabel>
            <Select
              value={titleOverlay.show_mode || "whole"}
              onValueChange={(v) => onUpdateTitleOverlay({ show_mode: v })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="whole">全曲常驻显示</SelectItem>
                  <SelectItem value="head">仅片头 20 秒显示</SelectItem>
                  <SelectItem value="head_tail">片头 + 片尾显示</SelectItem>
                  <SelectItem value="none">不显示</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              屏幕锚点位置
            </FieldLabel>
            <Select
              value={titleOverlay.anchor || "top_left"}
              onValueChange={(v) => onUpdateTitleOverlay({ anchor: v })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="top_left">左上角（推荐）</SelectItem>
                  <SelectItem value="top_right">右上角</SelectItem>
                  <SelectItem value="bottom_left">左下角</SelectItem>
                  <SelectItem value="bottom_right">右下角</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SliderField
            id="tit_main_font_size"
            label="曲名/歌手字号"
            value={Number(titleOverlay.main_font_size)}
            min={20}
            max={64}
            step={1}
            suffix="px"
            onChange={(v) => onUpdateTitleOverlay({ main_font_size: v })}
          />
          <SliderField
            id="tit_credits_font_size"
            label="词曲编字号"
            value={Number(titleOverlay.credits_font_size)}
            min={14}
            max={42}
            step={1}
            suffix="px"
            onChange={(v) => onUpdateTitleOverlay({ credits_font_size: v })}
          />
          <SliderField
            id="tit_offset_x"
            label="边距 X"
            value={Number(titleOverlay.offset_x)}
            min={16}
            max={240}
            step={4}
            suffix="px"
            onChange={(v) => onUpdateTitleOverlay({ offset_x: v })}
          />
          <SliderField
            id="tit_offset_y"
            label="边距 Y"
            value={Number(titleOverlay.offset_y)}
            min={16}
            max={240}
            step={4}
            suffix="px"
            onChange={(v) => onUpdateTitleOverlay({ offset_y: v })}
          />
          <ColorField
            id="tit_title_color"
            label="标题文字颜色"
            value={titleOverlay.title_color}
            onChange={(v) => onUpdateTitleOverlay({ title_color: v })}
          />
          <ColorField
            id="tit_credits_color"
            label="词曲编颜色"
            value={titleOverlay.credits_color}
            onChange={(v) => onUpdateTitleOverlay({ credits_color: v })}
          />
        </div>
      </FieldGroup>
    </div>
  )
}
