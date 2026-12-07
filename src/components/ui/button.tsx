import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Stop-gap (MR.1): Pit Board button shapes on the Show and Tell tokens; MR.2 restyles every variant (§7.4).
// Every size reaches a 44x44 hit area (§10.1); the small sizes use the `hit-area` utility (src/index.css), an invisible centred ::after.
const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 rounded-control border-[1.5px] border-transparent text-sm font-semibold whitespace-nowrap transition-colors select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-primary text-primary-foreground hover:bg-primary/90",
        secondary: "border-ink bg-transparent text-ink hover:bg-line/50",
        ghost: "text-ink hover:bg-line/50 aria-expanded:bg-line/50",
        danger: "bg-danger text-white hover:bg-danger/90 dark:text-bg",
      },
      size: {
        default: "h-11 px-4",
        sm: "h-9 px-3 hit-area",
        lg: "h-12 px-5",
        icon: "size-11",
        "icon-sm": "size-9 hit-area",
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
