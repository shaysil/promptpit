import { useState, type ReactNode } from 'react'
import { DirectionProvider } from '@base-ui/react/direction-provider'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToasterHost } from '@/components/ToasterHost'
import { DataProvider } from '@/data'
import { ThemeProvider } from '@/design/theme'
import { UpdateToast } from '@/features/pwa/UpdateToast'
import { useUiDir } from '@/lib/useUiDir'

/** Tells the Base UI primitives the page's direction, so arrow keys in tabs and menus follow what is on screen (ArrowLeft is "next" in Hebrew). */
function UiDirection({ children }: { children: ReactNode }) {
  return <DirectionProvider direction={useUiDir()}>{children}</DirectionProvider>
}

/** App-wide providers. i18n is initialized before the first render (main.tsx), not here. */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={queryClient}>
      <DataProvider>
        <ThemeProvider>
          <UiDirection>{children}</UiDirection>
          <ToasterHost />
          <UpdateToast />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>
  )
}
