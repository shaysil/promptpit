# infra/s3

`iam-lambda-policy.json` is the inline policy of the thumbnail Lambda role (`promptpit-thumbnails-role`). The design is in `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md` (IAM, Thumbnail Lambda).

- The Lambda may read `media/*` (`GetObject`, `GetObjectTagging`) and write `thumbs/*` (`PutObject`, `PutObjectTagging`). It has no other S3 access.
- `<bucket>` is a placeholder. `renderLambdaPolicy` in `scripts/infra-s3-lib.mjs` fills it with the production bucket and the `-dev` bucket (the same Lambda serves both).
- Logs come from the AWS managed policy `AWSLambdaBasicExecutionRole`, which IM.23 attaches to the role. The file has no logs actions.
- `npm run aws:setup` applies the file (IM.23, the Lambda step). Nobody runs it by hand. Both runs (`--dev` and production) write the same role policy, filled for the production bucket and the `-dev` bucket, because one role and one function serve both. The `-test` bucket never has a trigger.
- The bucket lifecycle, CORS and the app and dev user policies are not here. They are in `scripts/aws-setup-lib.mjs` (AWS.1).
- The bucket notification stays `s3:ObjectCreated:*` on prefix `media/`: an upload reaches `media/<id>` by the server's `CopyObject` from the staging key `uploads/<id>`, which fires `ObjectCreated:Copy`. Do not narrow it to `Put` or `Post`.

## Deploy the thumbnail Lambda (owner)

`npm run aws:setup` deploys the Lambda after the buckets, the IAM user and the budget. It needs the built zip, so build first (needs the network). The dry run is the default and changes nothing. Pass the same `--profile` and `--region` every time (the Lambda lives in `--region`, next to the bucket).

```
npm run lambda:build
npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <profile> --region <region>
npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <profile> --region <region> --apply
npm run aws:setup -- --dev --bucket promptpit-<suffix> --email <address> --profile <profile> --region <region> --verify
```

What the Lambda step does (each part reads the current state first, so a second `--apply` repeats no create):

- Role `promptpit-thumbnails-role`: trust `lambda.amazonaws.com`, the inline policy `promptpit-thumbnails-s3` (this folder's file) and the managed `AWSLambdaBasicExecutionRole`.
- Function `promptpit-thumbnails`: Node.js 24 (`nodejs24.x`, the current LTS on Lambda), `arm64`, 512 MB, 15 s, handler `index.handler`, code from `lambda/thumbnails/dist/thumbnails.zip`. A second run updates the code and settings. A missing zip stops the run before any change: "Run npm run lambda:build".
- Log group `/aws/lambda/promptpit-thumbnails`: retention 3 days. No other CloudWatch feature.
- `lambda add-permission` for `s3.amazonaws.com`, limited to the bucket ARN and `--source-account` (statement id `s3-invoke-<bucket>`).
- The bucket notification on `<bucket>-dev` (`--dev`) or `<bucket>` (production): `s3:ObjectCreated:*` on prefix `media/` only. Other notification entries of the bucket stay.
- A newly made role can need a few seconds before Lambda accepts it: the script retries `create-function` up to 8 times, 5 seconds apart.

`--verify` checks the role trust and policies, the function settings, the log retention, the S3 permission, the trigger (events and prefix) on the trigger bucket and no trigger on `-test`.
