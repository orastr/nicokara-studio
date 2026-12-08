import { UploadIcon } from "lucide-react"
import { toast } from "sonner"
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
import { studioApi } from "@/lib/api"
import type { StudioCoverConfig } from "@/types/studio"

interface CoverTabProps {
  currentId: string | null
  cover: StudioCoverConfig | null
  onUpdateCover: (patch: Partial<StudioCoverConfig>) => void
  onCoverUploaded: () => void
}

export function CoverTab({
  currentId,
  cover,
  onUpdateCover,
  onCoverUploaded,
}: CoverTabProps) {
  if (!cover) {
    return (
      <p className="text-xs text-muted-foreground p-2">请先加载歌曲工程。</p>
    )
  }

  const handleUpload = async (file: File | undefined) => {
    if (!file || !currentId) return
    try {
      await studioApi.uploadCover(currentId, file)
      toast.success("已更换封面图片")
      onCoverUploaded()
    } catch (e) {
      toast.error(`上传封面失败: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionHeading>封面布局与背景模式</SectionHeading>

      <FieldGroup className="gap-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Field>
            <FieldLabel className="text-xs text-muted-foreground">
              画面背景样式
            </FieldLabel>
            <Select
              value={cover.mode}
              onValueChange={(v) => onUpdateCover({ mode: v })}
            >
              <SelectTrigger className="w-full text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectGroup>
                  <SelectItem value="centered_card">
                    居中圆角封面卡片 + 模糊底图
                  </SelectItem>
                  <SelectItem value="left_card">
                    左侧封面卡片 + 模糊底图
                  </SelectItem>
                  <SelectItem value="full_blur">全屏柔和模糊暗化封面</SelectItem>
                  <SelectItem value="full_clean">全屏高清封面（微压暗）</SelectItem>
                  <SelectItem value="solid">极简纯色背景</SelectItem>
                  <SelectItem value="video">使用原下载视频 MV 动态背景</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          <Field>
            <FieldLabel
              htmlFor="uploadCoverInput2"
              className="text-xs text-muted-foreground"
            >
              <UploadIcon className="size-3.5" />
              更换封面图片
            </FieldLabel>
            <Input
              id="uploadCoverInput2"
              type="file"
              accept="image/*"
              disabled={!currentId}
              onChange={(e) => {
                handleUpload(e.target.files?.[0])
                e.target.value = ""
              }}
              className="text-xs file:text-xs file:text-foreground"
            />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <SwitchRow
            id="cov_crop_square"
            label="自动裁切为正方形封面"
            checked={Boolean(cover.crop_square)}
            onCheckedChange={(v) => onUpdateCover({ crop_square: v })}
          />
          <SwitchRow
            id="cov_shadow_enabled"
            label="封面投影"
            checked={Boolean(cover.shadow_enabled)}
            onCheckedChange={(v) => onUpdateCover({ shadow_enabled: v })}
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5 items-end">
          <SwitchRow
            id="cov_border_enabled"
            label="细边框描边"
            checked={Boolean(cover.border_enabled)}
            onCheckedChange={(v) => onUpdateCover({ border_enabled: v })}
          />
          <ColorField
            id="cov_border_color"
            label="边框颜色"
            value={cover.border_color}
            onChange={(v) => onUpdateCover({ border_color: v })}
          />
        </div>
      </FieldGroup>

      <Separator />

      <SectionHeading className="mt-0">封面位置与圆角</SectionHeading>
      <div className="grid grid-cols-2 gap-3">
        <SliderField
          id="cov_card_size"
          label="封面卡片尺寸"
          value={Number(cover.card_size)}
          min={280}
          max={860}
          step={10}
          suffix="px"
          onChange={(v) => onUpdateCover({ card_size: v })}
        />
        <SliderField
          id="cov_card_y"
          label="封面纵向位置 Y"
          value={Number(cover.card_y)}
          min={10}
          max={320}
          step={2}
          suffix="px"
          onChange={(v) => onUpdateCover({ card_y: v })}
        />
        <SliderField
          id="cov_card_x"
          label="左侧卡片 X（左卡模式）"
          value={Number(cover.card_x)}
          min={20}
          max={600}
          step={10}
          suffix="px"
          onChange={(v) => onUpdateCover({ card_x: v })}
        />
        <SliderField
          id="cov_border_radius"
          label="圆角半径"
          value={Number(cover.border_radius)}
          min={0}
          max={80}
          step={2}
          suffix="px"
          onChange={(v) => onUpdateCover({ border_radius: v })}
        />
      </div>

      <Separator />

      <SectionHeading className="mt-0">底图氛围调色</SectionHeading>
      <div className="grid grid-cols-2 gap-3">
        <SliderField
          id="cov_bg_blur"
          label="背景模糊半径"
          value={Number(cover.bg_blur)}
          min={0}
          max={100}
          step={2}
          onChange={(v) => onUpdateCover({ bg_blur: v })}
        />
        <SliderField
          id="cov_bg_brightness"
          label="背景亮度"
          value={Number(cover.bg_brightness)}
          min={0.08}
          max={1.0}
          step={0.02}
          decimals={2}
          onChange={(v) => onUpdateCover({ bg_brightness: v })}
        />
        <SliderField
          id="cov_bg_saturation"
          label="背景饱和度"
          value={Number(cover.bg_saturation)}
          min={0.0}
          max={1.6}
          step={0.05}
          decimals={2}
          onChange={(v) => onUpdateCover({ bg_saturation: v })}
        />
        <SliderField
          id="cov_vignette_strength"
          label="底部护眼暗角强度"
          value={Number(cover.vignette_strength)}
          min={0.0}
          max={1.6}
          step={0.05}
          decimals={2}
          onChange={(v) => onUpdateCover({ vignette_strength: v })}
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <ColorField
          id="cov_bg_tint"
          label="暗角氛围色调"
          value={cover.bg_tint}
          onChange={(v) => onUpdateCover({ bg_tint: v })}
        />
        <ColorField
          id="cov_solid_color"
          label="纯色模式背景色"
          value={cover.solid_color}
          onChange={(v) => onUpdateCover({ solid_color: v })}
        />
      </div>
    </div>
  )
}
