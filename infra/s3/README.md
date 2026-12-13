# infra/s3

`iam-lambda-policy.json` is the inline policy of the thumbnail Lambda roles: `promptpit-thumbnails-role` (production, filled with the production bucket) and `promptpit-thumbnails-dev-role` (`--dev`, filled with the `-dev` bucket). The design is in `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md` (IAM, Thumbnail Lambda).

- The Lambda may read `media/*` (`GetObject`, `GetObjectTagging`) and write `thumbs/*` (`PutObject`, `PutObjectTagging`). It has no other S3 access.
- `<bucket>` is a placeholder. `renderLambdaPolicy` in `scripts/infra-s3-lib.mjs` fills it with the one bucket of the run. There is one Lambda and one role per environment (owner decision 2026-12-13): production has `promptpit-thumbnails` and `promptpit-thumbnails-role` (the production bucket only), `--dev` has `promptpit-thumbnails-dev` and `promptpit-thumbnails-dev-role` (the `-dev` bucket only). Neither role can reach the other bucket, and a run never touches the other environment's function or role.
- Logs come from the AWS managed policy `AWSLambdaBasicExecutionRole`, which IM.23 attaches to the role. The file has no logs actions.
- `npm run aws:setup` applies the file (IM.23, the Lambda step). Nobody runs it by hand. The `-test` bucket never has a trigger.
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

What the Lambda step does (each part reads the current state first, so a second `--apply` repeats no create). Names per environment: production (no `--dev`) uses `promptpit-thumbnails` and `promptpit-thumbnails-role`; `--dev` uses `promptpit-thumbnails-dev` and `promptpit-thumbnails-dev-role`. A run touches only its own.

- Role: trust `lambda.amazonaws.com`, the inline policy `promptpit-thumbnails-s3` (this folder's file, for the run's one bucket) and the managed `AWSLambdaBasicExecutionRole`.
- Function: Node.js 26 (`nodejs26.x`, the active LTS on Lambda; AWS deprecates it on 2029-04-30), `arm64`, 512 MB, 15 s, handler `index.handler`, code from `lambda/thumbnails/dist/thumbnails.zip`. A second run skips every write that would change nothing: the code update when the zip's SHA-256 equals the deployed `CodeSha256`, the settings update when the settings match, and the role trust, role policy, logs policy and log retention updates when the live values match (the dry run says "code unchanged"). A missing zip stops the run before any write: "Run npm run lambda:build".
- Log group `/aws/lambda/<function>`: retention 3 days. No other CloudWatch feature.
- `lambda add-permission` for `s3.amazonaws.com`, limited to the bucket ARN and `--source-account` (statement id `s3-invoke-<bucket>`). A statement with that id but wrong conditions stops the run: run the `aws lambda remove-permission ...` command it prints, then `--apply` again.
- The bucket notification on `<bucket>-dev` (`--dev`) or `<bucket>` (production): `s3:ObjectCreated:*` on prefix `media/` only. Other notification entries of the bucket stay.
- A role made in this run can need a few seconds before Lambda accepts it: the script retries `create-function` up to 8 times, 5 seconds apart, only for the message "cannot be assumed by Lambda". Any other error stops the run.

`--verify` checks this run's role trust and policy (the role has only the inline policy `promptpit-thumbnails-s3` and only `AWSLambdaBasicExecutionRole` attached, and no resource with a wildcard in the bucket part, so it cannot reach the other environment's bucket), the function settings and package type, the log retention, the S3 permission, the trigger (events and prefix) and no thumbnail entry of either environment on `-test`. It also prints an `info` line saying whether the deployed code matches the local zip. It reads only the run's own function.

Redeploy after a code change: `npm run lambda:build`, then the same `--apply` command. Do not call `aws lambda update-function-code` by hand.
