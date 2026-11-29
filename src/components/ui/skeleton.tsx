import { cn } from "cn"

// Static on purpose: Pit Board has no ambient animation (SPEC §7.3).
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("rounded-control bg-line", className)}
      {...props}
    />
  )
}

export { Skeleton }
