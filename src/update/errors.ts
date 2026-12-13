/** An update failure with a message written for the administrator. Never holds secrets. */
export class UpdateError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'UpdateError';
  }
}
