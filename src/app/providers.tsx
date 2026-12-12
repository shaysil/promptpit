import { useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ToasterHost } from '@/components/ToasterHost'
import { DataProvider } from '@/data'
import { ThemeProvider } from '@/design/theme'
import { UpdateToast } from '@/features/pwa/UpdateToast'

/** App-wide providers. i18n is initialized before the first render (main.tsx), not here. */
export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient())
  return (
    <QueryClientProvider client={queryClient}>
      <DataProvider>
        <ThemeProvider>
          {children}
          <ToasterHost />
          <UpdateToast />
        </ThemeProvider>
      </DataProvider>
    </QueryClientProvider>
  )
}
