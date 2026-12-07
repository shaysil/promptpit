import type { ComponentProps, ElementType } from "react"
import { cn } from "@/lib/utils"

// The Community look card (SPEC §7.3, §7.4): `--bg` fill, 16px radius, 1px `--line`, `--card-shadow`, 16px padding.
// The right rail uses it now; the post card, the composer card and the repo's frame use it from M3. Pass `p-*` to
// change the padding, `as` to render a landmark-friendly element (`section`, `article`, `aside`).
type CardProps = ComponentProps<"div"> & { as?: ElementType }

function Card({ as: Tag = "div", className, ...props }: CardProps) {
  return (
    <Tag
      data-slot="card"
      className={cn("rounded-card border border-line bg-bg p-4 text-ink shadow-card", className)}
      {...props}
    />
  )
}

export { Card }
