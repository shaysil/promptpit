# infra/s3

`iam-lambda-policy.json` is the inline policy of the thumbnail Lambda role (`promptpit-thumbnails-role`). The design is in `docs/superpowers/specs/2026-12-11-images-and-mentions-design.md` (IAM, Thumbnail Lambda).

- The Lambda may read `media/*` (`GetObject`, `GetObjectTagging`) and write `thumbs/*` (`PutObject`, `PutObjectTagging`). It has no other S3 access.
- `<bucket>` is a placeholder. `renderLambdaPolicy` in `scripts/infra-s3-lib.mjs` fills it with the production bucket and the `-dev` bucket (the same Lambda serves both).
- Logs come from the AWS managed policy `AWSLambdaBasicExecutionRole`, which IM.23 attaches to the role. The file has no logs actions.
- IM.23 applies the file in step 6 of `npm run aws:setup`. Nobody runs it by hand.
- The bucket lifecycle, CORS and the app and dev user policies are not here. They are in `scripts/aws-setup-lib.mjs` (AWS.1).
