// Worker side of the device image pipeline: runs `render` off the main thread so a 15 MB photo does not freeze the
// composer. One job per worker; process.ts starts it and ends it when the answer arrives.
import { render, type RenderJob, type Rendered } from './render.ts'
import { ImageError, type ImageErrorCode } from './types.ts'

export type WorkerAnswer = ({ ok: true } & Rendered) | { ok: false; code: ImageErrorCode }

self.onmessage = async (event: MessageEvent<RenderJob>) => {
  let answer: WorkerAnswer
  try {
    answer = { ok: true, ...(await render(event.data)) }
  } catch (error) {
    answer = { ok: false, code: error instanceof ImageError ? error.code : 'encode_failed' }
  }
  self.postMessage(answer)
}
