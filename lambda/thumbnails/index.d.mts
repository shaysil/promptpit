export type S3Event = { Records?: { s3: { bucket: { name: string }; object: { key: string } } }[] }
export type HandlerDeps = {
  s3?: { send(command: { constructor: { name: string }; input: Record<string, unknown> }): Promise<unknown> }
}
export function handler(event: S3Event, deps?: HandlerDeps): Promise<{ made: string[]; skipped: string[] }>
