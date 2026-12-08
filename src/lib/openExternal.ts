/** Opens a stored web address in a new tab that cannot reach back into the app. */
export function openExternal(url: string): void {
  window.open(url, '_blank', 'noopener,noreferrer')
}
