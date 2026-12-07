/** Wraps a name in Unicode isolates (FSI, PDI), so a Latin name in a Hebrew sentence (or the reverse) keeps its order. */
export const isolate = (text: string): string => `\u2068${text}\u2069`
