"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Filter chips / type switcher (SPEC §7.3): pills, pressed state is ink with panel text.
const toggleVariants = cva(
  "group/toggle relative inline-flex items-center justify-center gap-1.5 rounded-pill text-sm font-semibold wdth-108 whitespace-nowrap text-ink transition-colors select-none after:absolute after:-inset-1 hover:bg-line/50 disabled:pointer-events-none disabled:opacity-50 aria-pressed:bg-ink aria-pressed:text-panel [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-line bg-transparent aria-pressed:border-ink",
      },
      size: {
        default: "h-9 min-w-9 px-4",
        sm: "h-8 min-w-8 px-3 text-xs after:-inset-1.5",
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
