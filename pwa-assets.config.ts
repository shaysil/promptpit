// PWA icons (SPEC §6.13, docs/design/icons/README.md): every manifest icon and the Apple touch icon come from the one
// Ring P source, public/pwa-icon.svg (docs/design/icons/app-icon.svg without its export metadata).
// Regenerate with `npm run pwa:assets` after the source changes; the PNGs are committed in public/.
// The favicon set stays the owner-supplied dot-less drawing (public/favicon.svg, favicon.ico), so none is generated.
import { defineConfig, type Preset } from '@vite-pwa/assets-generator/config'

/** The icon square's violet (`--brand`, #7C3AED): the maskable and Apple icons are full-bleed squares of it. */
const ICON_BACKGROUND = '#7C3AED'

export const pwaIconsPreset: Preset = {
  // The rounded square as drawn: the mark is already inside the maskable safe zone (README, Geometry).
  transparent: { sizes: [64, 192, 512], padding: 0, favicons: [] },
  maskable: { sizes: [512], padding: 0, resizeOptions: { background: ICON_BACKGROUND, fit: 'contain' } },
  apple: { sizes: [180], padding: 0, resizeOptions: { background: ICON_BACKGROUND, fit: 'contain' } },
  // iOS asks for /apple-touch-icon.png by itself, so the Apple icon keeps that name (index.html links it too).
  assetName: (type, size) =>
    type === 'apple' ? 'apple-touch-icon.png' : `${type === 'maskable' ? 'maskable-icon' : 'pwa'}-${size.width}x${size.height}.png`,
}

export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: pwaIconsPreset,
  images: ['public/pwa-icon.svg'],
})
