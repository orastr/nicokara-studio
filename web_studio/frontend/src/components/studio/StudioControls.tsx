import * as React from "react"
import { cn } from "cn"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"

export function SectionHeading({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <h3
      className={cn(
        "text-[11px] font-semibold tracking-wider uppercase text-primary/90 mt-4 mb-2 first:mt-0",
        className
      )}
    >
      {children}
    </h3>
  )
}

interface SliderFieldProps {
  id?: string
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  decimals?: number
  onChange: (value: number) => void
}

export function SliderField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  suffix = "",
  decimals,
  onChange,
}: SliderFieldProps) {
  const safeVal = Number.isFinite(value) ? value : min
  const formatted =
    decimals != null ? safeVal.toFixed(decimals) : String(safeVal)

  return (
    <Field className="gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <FieldLabel htmlFor={id} className="text-xs text-muted-foreground font-normal">
          {label}
        </FieldLabel>
        <span className="text-xs font-medium tabular-nums text-foreground">
          {formatted}
          {suffix}
        </span>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={[safeVal]}
        onValueChange={(vals) => {
          if (vals.length > 0) onChange(vals[0])
        }}
      />
    </Field>
  )
}

interface ColorFieldProps {
  id?: string
  label: string
  value: string
  onChange: (hex: string) => void
}

export function ColorField({ id, label, value, onChange }: ColorFieldProps) {
  const [draft, setDraft] = React.useState(value || "#FFFFFF")

  React.useEffect(() => {
    setDraft(value || "#FFFFFF")
  }, [value])

  const pickerVal = /^#[0-9a-fA-F]{6}$/.test(value || "") ? value : "#FFFFFF"

  const commit = (raw: string) => {
    const trimmed = raw.trim()
    if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
      const upper = trimmed.toUpperCase()
      setDraft(upper)
      onChange(upper)
    } else {
      setDraft(value || "#FFFFFF")
    }
  }

  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id} className="text-xs text-muted-foreground font-normal">
        {label}
      </FieldLabel>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          aria-label={label}
          value={pickerVal}
          onChange={(e) => {
            const upper = e.target.value.toUpperCase()
            setDraft(upper)
            onChange(upper)
          }}
          className="studio-color-swatch h-8 w-9 shrink-0 rounded-md"
        />
        <Input
          id={id}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            if (/^#[0-9a-fA-F]{6}$/.test(e.target.value.trim())) {
              onChange(e.target.value.trim().toUpperCase())
            }
          }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(draft)
          }}
          className="font-mono text-xs uppercase h-8"
        />
      </div>
    </Field>
  )
}

interface SwitchRowProps {
  id: string
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  className?: string
}

export function SwitchRow({
  id,
  label,
  checked,
  onCheckedChange,
  className,
}: SwitchRowProps) {
  return (
    <div
      className={cn(
        "flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 px-2.5 py-2",
        className
      )}
    >
      <label
        htmlFor={id}
        className="text-xs text-foreground/90 cursor-pointer select-none leading-tight"
      >
        {label}
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  )
}
