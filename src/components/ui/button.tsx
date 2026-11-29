import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

// Pit Board buttons (SPEC §7.1, §7.3): radius 4, no shadows, labels at Archivo wdth 108.
// Every size reaches a 44x44 hit area (§10.1); the small sizes grow it with an invisible ::after.
const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center gap-2 rounded-control border-[1.5px] border-transparent text-sm font-semibold wdth-108 whitespace-nowrap transition-colors select-none disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-danger [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: "bg-brand text-primary-foreground hover:bg-brand/90",
        secondary: "border-ink bg-transparent text-ink hover:bg-line/50",
        ghost: "text-ink hover:bg-line/50 aria-expanded:bg-line/50",
        danger: "bg-danger text-white hover:bg-danger/90 dark:text-bg",
      },
      size: {
        default: "h-11 px-4",
        sm: "h-9 px-3 after:absolute after:-inset-1 after:content-['']",
        lg: "h-12 px-5",
        icon: "size-11",
        "icon-sm": "size-9 after:absolute after:-inset-1 after:content-['']",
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
