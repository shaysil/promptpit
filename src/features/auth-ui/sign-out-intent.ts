// A sign-out the person asked for goes to plain /welcome. A session that ends on its own carries ?next= instead, so
// they come back to where they were (SPEC §6.2).
let intent = false

export const markSigningOut = () => void (intent = true)
export const clearSigningOut = () => void (intent = false)
export const isSigningOut = () => intent
