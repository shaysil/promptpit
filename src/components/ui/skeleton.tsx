import { cn } from "@/lib/utils"

// Static on purpose: the page has no ambient animation (SPEC §7.3).
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("rounded-input bg-line", className)}
      {...props}
    />
  )
}

export { Skeleton }
