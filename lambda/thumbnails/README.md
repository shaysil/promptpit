# Thumbnail Lambda

S3 `ObjectCreated:*` on `media/` makes `thumbs/<mediaId>.webp` (480 px wide, never upscaled, WebP quality 80, the first frame of a GIF). The thumbnail gets the same `Cache-Control` and the same `state` tag as the original. If the app changes the original's `state` while the Lambda works (S3 skips tagging a key that does not exist yet), the handler reads the tag again after the Put and re-tags the thumbnail. An original with no `state` tag gets a warning in the log and a thumbnail with no tag: lifecycle never expires it, and `media:orphans` finds it. Keys outside `media/` (so our own `thumbs/` output) do nothing, so it cannot loop. A retry writes the same key again. Spec: `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md`, "Thumbnail Lambda".

This folder is the only place that decodes images. It has its own `package.json` and `package-lock.json` and imports nothing from the app. `MEDIA_CACHE_CONTROL` in `index.mjs` is a copy of the one in `shared/rules/media.ts`; `thumbnail.test.ts` checks that they are equal.

| File | What it is |
|---|---|
| `thumbnail.mjs` | `makeThumbnail(buf, mime)` returns `{ body, width, height }`. Loads `sharp` on first use. |
| `index.mjs` | `handler(event, deps?)`. `deps.s3` replaces the S3 client in tests. |
| `build.mjs` | Makes `dist/thumbnails.zip`. |
| `zip-rules.mjs` | The packages the zip must hold and the ones it must not (used by `build.mjs`, tested). Not in the zip. |
| `*.d.mts` | Types for the plain-JS files, so the root typecheck needs no installed `sharp`. |
| `fixtures/` | Test images, made by `fixtures/make-fixtures.mjs`. |

## Install and test

```
npm run lambda:install     # npm ci --ignore-scripts --prefix lambda/thumbnails
npx vitest run --project server lambda/thumbnails
```

The tests need the install. Without `lambda/thumbnails/node_modules/sharp` they fail with "run npm run lambda:install"; they never skip.

## Build and deploy (owner)

```
npm run lambda:build
npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <profile> --region <region> --apply
```

`aws:setup` deploys the zip (and skips the upload when the code is unchanged). Production is the same command without `--dev` and with `--origin`. `infra/s3/README.md` has the full section. Do not call `aws lambda update-function-code` by hand.

`lambda:build` copies the sources to a temporary folder, runs `npm ci --omit=dev --os=linux --cpu=arm64 --libc=glibc --ignore-scripts` there (so the zip holds the linux-arm64 `sharp` binary and its libvips, not this machine's), then runs `npm audit signatures` in that folder and stops the build when it fails. This is the only signature check of `@img/sharp-linux-arm64` and `@img/sharp-libvips-linux-arm64`: `npm run deps:check` installs for this machine, so it never sees them. The lockfile lists `@img/sharp-wasm32` with no os or cpu limit, so the build deletes that folder and `@emnapi` (only the wasm build needs it) before it zips (sharp uses the wasm build only when no native binary loads). The build zips with the system tool (`tar -a` on Windows, `zip` elsewhere) and checks the zip against `zip-rules.mjs`: under 30 MB, the arm64 packages present, and no `@img/sharp-*` or `@img/sharp-libvips-*` folder of any other platform (x64, wasm32, darwin, win32, musl). It needs the network.

Lambda settings (set by `npm run aws:setup`, IM.23; `infra/s3/README.md` has the deploy commands): Node.js 26 (`nodejs26.x`, the active LTS), architecture `arm64`, 512 MB, 15 s timeout, in the bucket's region, one function and role per environment (`promptpit-thumbnails` for production, `promptpit-thumbnails-dev` for `--dev`). The role is `infra/s3/iam-lambda-policy.json`: `GetObject` and `GetObjectTagging` on `media/*`, `PutObject` and `PutObjectTagging` on `thumbs/*`, and CloudWatch logs. The handler uses nothing else.

## Dependencies

`sharp` and `@aws-sdk/client-s3` are pinned to exact versions. `npm run deps:check` checks this lockfile as well (registry, sha512, install scripts, reviewed direct dependencies, signatures, audit). To upgrade, change the version in `package.json`, run `npm install --ignore-scripts --prefix lambda/thumbnails`, vet it with the `dependency-check` skill, update `scripts/deps-policy.json`, and run `npm run lambda:build`.
