import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

// Community look buttons (SPEC §7.4): pills with 1px borders. `default`, `lg` and `icon` are 44px or more; the compact
// `sm` and `icon-sm` pills are 34px tall inside a 44px target through the `hit-area` utility (src/index.css, §10.1).
// `primary` is the violet fill (every action, Post and New post included: Show and Tell's `accent` merged into it),
// `secondary` is neutral (`--bg`, 1px `--line-strong`, `--ink`), so one view never shows two violet buttons; `destructive` is `--danger` text on an outline, never filled.
const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 rounded-pill border border-transparent text-label whitespace-nowrap transition-colors select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-brand text-brand-foreground hover:bg-brand/90",
        secondary: "border-line-strong bg-bg text-ink hover:bg-surface",
        text: "text-brand-text hover:bg-brand-soft",
        destructive: "border-danger text-danger hover:bg-danger/10",
        ghost: "text-ink hover:bg-surface aria-expanded:bg-surface",
      },
      size: {
        default: "h-11 px-5",
        sm: "h-[34px] px-4 hit-area",
        lg: "h-12 px-6",
        icon: "size-11",
        "icon-sm": "size-[34px] hit-area",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "primary",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
