// The sign-in providers beside email + password (SPEC §6.2). A provider is on only when the server has its credentials.
export const SOCIAL_PROVIDERS = ['github', 'google'] as const

export type SocialProvider = (typeof SOCIAL_PROVIDERS)[number]
