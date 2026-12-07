import type { DeviceRepo } from '../repos'

export function createDevice(): DeviceRepo {
  return {
    async storageEstimate() {
      try {
        const estimate = await navigator.storage?.estimate()
        if (estimate?.usage === undefined || estimate.quota === undefined) return null
        return { usage: estimate.usage, quota: estimate.quota }
      } catch {
        return null
      }
    },
  }
}
