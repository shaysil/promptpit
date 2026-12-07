import type { CSSProperties } from "react"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { useTheme } from "@/design/theme"

// Toasts follow our ThemeProvider (the resolved theme) and the UI direction.
// No drop shadow (§7.1): sonner's built-in box-shadow is cleared in src/index.css.
const Toaster = ({ toastOptions, ...props }: ToasterProps) => {
  const { resolved } = useTheme()
  const { t, i18n } = useTranslation()

  return (
    <Sonner
      theme={resolved}
      dir={i18n.dir()}
      className="toaster group"
      // Above the phone tab bar and the floating New post button (--toast-bottom, src/index.css).
      offset={{ bottom: "var(--toast-bottom)" }}
      mobileOffset={{ bottom: "var(--toast-bottom)" }}
      customAriaLabel={t("toast.region")}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4" />,
      }}
      toastOptions={{ closeButtonAriaLabel: t("common.close"), ...toastOptions }}
      style={
        {
          "--normal-bg": "var(--panel)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius-input)",
        } as CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
