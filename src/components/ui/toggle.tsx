"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// Filter chips / type switcher (SPEC §7.4): pills, inactive on `--surface` at weight 500, the current one is filled `--ink` with `--bg` text at weight 600 (violet is only for the primary action).
const toggleVariants = cva(
  "group/toggle relative inline-flex items-center justify-center gap-1.5 rounded-pill text-label font-medium whitespace-nowrap text-ink transition-colors select-none hit-area disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-ink aria-pressed:font-semibold aria-pressed:text-bg [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-surface hover:bg-line",
        outline: "border border-line-strong bg-bg hover:bg-surface aria-pressed:border-ink",
      },
      size: {
        default: "h-[34px] min-w-[34px] px-4",
        sm: "h-8 min-w-8 px-3",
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
