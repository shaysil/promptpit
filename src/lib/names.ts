/** "Maya Rosen" -> "Maya": the first word of a display name. */
export const firstNameOf = (name: string): string => name.trim().split(/\s+/)[0] ?? ''
