import * as React from "react"
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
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
import type { StudioSubtitleConfig } from "@/types/studio"

interface FontSubtitleTabProps {
  subtitle: StudioSubtitleConfig | null
  fonts: { preferred: string[]; all: string[] }
  onUpdateSubtitle: (patch: Partial<StudioSubtitleConfig>) => void
}

export function FontSubtitleTab({
  subtitle,
  fonts,
  onUpdateSubtitle,
}: FontSubtitleTabProps) {
  const otherFonts = React.useMemo(() => {
    const prefSet = new Set(fonts.preferred)
    return fonts.all.filter((f) => !prefSet.has(f))
  }, [fonts])

  if (!subtitle) {
    return (
      <p className="text-xs text-muted-foreground p-2">请先加载歌曲工程。</p>
    )
  }

  const renderFontSelect = (
    label: string,
    value: string,
    onChange: (val: string) => void
  ) => (
    <Field>
      <FieldLabel className="text-xs text-muted-foreground">{label}</FieldLabel>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger className="w-full text-xs">
          <SelectValue placeholder="选择字体..." />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          {fonts.preferred.length > 0 && (
            <SelectGroup>
              <SelectLabel>推荐日语 / CJK 字体</SelectLabel>
              {fonts.preferred.map((f) => (
                <SelectItem key={`pref-${f}`} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
          {fonts.preferred.length > 0 && otherFonts.length > 0 && (
            <SelectSeparator />
          )}
          {otherFonts.length > 0 && (
            <SelectGroup>
              <SelectLabel>全部本机字体</SelectLabel>
              {otherFonts.map((f) => (
                <SelectItem key={`all-${f}`} value={f}>
                  {f}
                </SelectItem>
              ))}
            </SelectGroup>
          )}
        </SelectContent>
      </Select>
    </Field>
  )

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>字体与字形属性</SectionHeading>

      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          {renderFontSelect("主歌词字体（日/中）", subtitle.font_family, (v) =>
            onUpdateSubtitle({ font_family: v })
          )}
          {renderFontSelect("拉丁 / 英文字体", subtitle.font_family_latin, (v) =>
            onUpdateSubtitle({ font_family_latin: v })
          )}
        </div>

        <div className="grid grid-cols-3 gap-2.5 items-end">
          <SliderField
            id="sub_font_size_px"
            label="主字号"
            value={Number(subtitle.font_size_px)}
            min={40}
            max={120}
            step={2}
            onChange={(v) => onUpdateSubtitle({ font_size_px: v })}
          />
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">字重</FieldLabel>
            <Select
              value={String(subtitle.font_weight || 700)}
              onValueChange={(v) => onUpdateSubtitle({ font_weight: Number(v) })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="400">Regular 400</SelectItem>
                  <SelectItem value="500">Medium 500</SelectItem>
                  <SelectItem value="700">Bold 700</SelectItem>
                  <SelectItem value="900">Black 900</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <SliderField
            id="sub_letter_spacing_px"
            label="字间距"
            value={Number(subtitle.letter_spacing_px)}
            min={-4}
            max={20}
            step={1}
            onChange={(v) => onUpdateSubtitle({ letter_spacing_px: v })}
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5 items-end">
          <SliderField
            id="sub_ruby_font_size_px"
            label="假名字号"
            value={Number(subtitle.ruby_font_size_px)}
            min={16}
            max={56}
            step={1}
            onChange={(v) => onUpdateSubtitle({ ruby_font_size_px: v })}
          />
          <SliderField
            id="sub_ruby_gap_px"
            label="假名间距"
            value={Number(subtitle.ruby_gap_px)}
            min={-4}
            max={24}
            step={1}
            onChange={(v) => onUpdateSubtitle({ ruby_gap_px: v })}
          />
          <SwitchRow
            id="sub_italic"
            label="斜体"
            checked={Boolean(subtitle.italic)}
            onCheckedChange={(v) => onUpdateSubtitle({ italic: v })}
          />
        </div>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">排版、行间距与左右分离</SectionHeading>
      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              水平排版模式
            </FieldLabel>
            <Select
              value={subtitle.line_horizontal_layout || "per_row"}
              onValueChange={(v) =>
                onUpdateSubtitle({ line_horizontal_layout: v })
              }
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="per_row">上下行左右分离（推荐）</SelectItem>
                  <SelectItem value="asymmetric">经典非对称</SelectItem>
                  <SelectItem value="center">双行居中</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              走字动效
            </FieldLabel>
            <Select
              value={subtitle.karaoke_anim || "utopia"}
              onValueChange={(v) => onUpdateSubtitle({ karaoke_anim: v })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="utopia">Utopia 流畅过渡</SelectItem>
                  <SelectItem value="wipe">标准线性擦除 Wipe</SelectItem>
                  <SelectItem value="fade">柔和淡入渐变 Fade</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <SliderField
            id="sub_line_gap_px"
            label="上下行间距"
            value={Number(subtitle.line_gap_px)}
            min={16}
            max={140}
            step={2}
            suffix="px"
            onChange={(v) => onUpdateSubtitle({ line_gap_px: v })}
          />
          <SliderField
            id="sub_line_y_margin_px"
            label="底部留白边距"
            value={Number(subtitle.line_y_margin_px)}
            min={10}
            max={200}
            step={2}
            suffix="px"
            onChange={(v) => onUpdateSubtitle({ line_y_margin_px: v })}
          />
          <SliderField
            id="sub_row1_offset_x"
            label="上排左偏移 X"
            value={Number(subtitle.row1_offset_x)}
            min={20}
            max={500}
            step={5}
            suffix="px"
            onChange={(v) => onUpdateSubtitle({ row1_offset_x: v })}
          />
          <SliderField
            id="sub_row2_offset_x"
            label="下排右偏移 X"
            value={Number(subtitle.row2_offset_x)}
            min={-450}
            max={-20}
            step={5}
            suffix="px"
            onChange={(v) => onUpdateSubtitle({ row2_offset_x: v })}
          />
        </div>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">走字配色、双描边与发光</SectionHeading>
      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <ColorField
            id="sub_before_text"
            label="未唱填充色"
            value={subtitle.before_text}
            onChange={(v) => onUpdateSubtitle({ before_text: v })}
          />
          <ColorField
            id="sub_after_text"
            label="已唱主色（纯色模式）"
            value={subtitle.after_text}
            onChange={(v) => onUpdateSubtitle({ after_text: v })}
          />
        </div>

        <SwitchRow
          id="sub_after_grad_enabled"
          label="已唱使用双色垂直渐变"
          checked={Boolean(subtitle.after_grad_enabled)}
          onCheckedChange={(v) => onUpdateSubtitle({ after_grad_enabled: v })}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <ColorField
            id="sub_after_grad_start"
            label="渐变起始色（上）"
            value={subtitle.after_grad_start}
            onChange={(v) => onUpdateSubtitle({ after_grad_start: v })}
          />
          <ColorField
            id="sub_after_grad_end"
            label="渐变结束色（下）"
            value={subtitle.after_grad_end}
            onChange={(v) => onUpdateSubtitle({ after_grad_end: v })}
          />
          <ColorField
            id="sub_before_stroke"
            label="未唱内描边色"
            value={subtitle.before_stroke}
            onChange={(v) => onUpdateSubtitle({ before_stroke: v })}
          />
          <ColorField
            id="sub_before_stroke2"
            label="未唱外描边色"
            value={subtitle.before_stroke2}
            onChange={(v) => onUpdateSubtitle({ before_stroke2: v })}
          />
          <ColorField
            id="sub_after_stroke"
            label="已唱内描边色"
            value={subtitle.after_stroke}
            onChange={(v) => onUpdateSubtitle({ after_stroke: v })}
          />
          <ColorField
            id="sub_after_stroke2"
            label="已唱外描边色"
            value={subtitle.after_stroke2}
            onChange={(v) => onUpdateSubtitle({ after_stroke2: v })}
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <SliderField
            id="sub_stroke_width_px"
            label="内描边宽"
            value={Number(subtitle.stroke_width_px)}
            min={0}
            max={24}
            step={1}
            onChange={(v) => onUpdateSubtitle({ stroke_width_px: v })}
          />
          <SliderField
            id="sub_stroke2_width_px"
            label="外描边宽"
            value={Number(subtitle.stroke2_width_px)}
            min={0}
            max={14}
            step={1}
            onChange={(v) => onUpdateSubtitle({ stroke2_width_px: v })}
          />
          <SliderField
            id="sub_glow_radius_px"
            label="已唱发光半径"
            value={Number(subtitle.glow_radius_px)}
            min={0}
            max={24}
            step={1}
            onChange={(v) => onUpdateSubtitle({ glow_radius_px: v })}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 items-end">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              已唱装饰效果
            </FieldLabel>
            <Select
              value={subtitle.decoration_after || "glow"}
              onValueChange={(v) => onUpdateSubtitle({ decoration_after: v })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="glow">霓虹发光 Glow</SelectItem>
                  <SelectItem value="shadow">立体投影 Shadow</SelectItem>
                  <SelectItem value="none">无</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <ColorField
            id="sub_after_glow"
            label="已唱发光颜色"
            value={subtitle.after_glow}
            onChange={(v) => onUpdateSubtitle({ after_glow: v })}
          />
        </div>
      </FieldGroup>
    </div>
  )
}
