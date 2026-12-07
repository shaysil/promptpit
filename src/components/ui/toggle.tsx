"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// Filter chips / type switcher (SPEC §7.4): pills, inactive on `--surface` at weight 500, pressed is violet (`--brand`) with white text at weight 600.
const toggleVariants = cva(
  "group/toggle relative inline-flex items-center justify-center gap-1.5 rounded-pill text-button font-medium whitespace-nowrap text-ink transition-colors select-none hit-area disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-brand aria-pressed:ring-1 aria-pressed:ring-brand-mark aria-pressed:font-semibold aria-pressed:text-brand-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-surface hover:bg-line",
        outline: "border border-line-strong bg-bg hover:bg-surface aria-pressed:border-brand",
      },
      size: {
        default: "h-[34px] min-w-[34px] px-4",
        sm: "h-8 min-w-8 px-3 text-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Toggle, toggleVariants }
