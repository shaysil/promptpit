// What the Lambda zip must and must not hold (checked by build.mjs, tested in thumbnail.test.ts). Not shipped in the zip.

/** Must be in the zip, or sharp cannot run on the Lambda. */
export const REQUIRED = ['node_modules/@img/sharp-linux-arm64/', 'node_modules/@img/sharp-libvips-linux-arm64/', 'node_modules/sharp/']

/**
 * Must not be in the zip: every `@img/sharp-*` and `@img/sharp-libvips-*` folder except the two linux-arm64 ones
 * (x64, arm, wasm32, darwin, win32, musl and any later variant).
 */
export const FORBIDDEN = [/node_modules\/@img\/sharp-(?!(libvips-)?linux-arm64(\/|$))/]
