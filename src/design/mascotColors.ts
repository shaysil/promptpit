/**
 * The colours of Pit (docs/design/SIGN-IN.md §5) that do not come from tokens, on purpose: they sit on Pit's own white
 * shapes (the face and the card), so they must look the same in light and dark. Everything else in Pit is a token.
 */
export const PIT_FIXED_COLORS = {
  /** The white face, the white prompt card, the eye highlights and the heart glyph on the violet badge (Pit's own white shapes). */
  white: '#FFFFFF',
  /** The eyes and the smile. */
  feature: '#212121',
  /** The cheeks. */
  cheek: '#FADFD8',
  /** The text lines on the prompt card. */
  cardLine: '#D9DEE3',
} as const
