export type DataErrorCode = 'not_found' | 'forbidden' | 'invalid' | 'quota' | 'conflict'

/** The one error type the data layer throws. The UI maps `code` to an i18n message. */
export class DataError extends Error {
  code: DataErrorCode

  constructor(code: DataErrorCode, message?: string) {
    super(message ?? code)
    // Keep `instanceof DataError` working when transpiled to older targets.
    Object.setPrototypeOf(this, new.target.prototype)
    this.name = 'DataError'
    this.code = code
  }
}
