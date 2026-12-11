// Vitest's stand-in for `virtual:pwa-register/react` (vite.config.ts aliases it under Vitest): no service worker, no
// new version. Component tests that need one mock the module (src/features/pwa/UpdateToast.test.tsx).
import { useState } from 'react'

export function useRegisterSW(_options: unknown = {}) {
  return {
    needRefresh: useState(false),
    offlineReady: useState(false),
    updateServiceWorker: async (_reloadPage?: boolean) => {},
  }
}
