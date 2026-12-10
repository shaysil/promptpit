/**
 * The `dir` of a text field (SPEC §9). `dir="auto"` of an empty field is left to right, which turns a Hebrew
 * placeholder around, so with nothing typed the field takes the page's direction. Controlled fields only.
 */
export const fieldDir = (dir: string | undefined, value: unknown, placeholder: string | undefined) =>
  dir === 'auto' && value === '' && placeholder ? undefined : dir
