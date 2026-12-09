export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}
export const notFound = (what = 'Not found') => new HttpError(404, 'not_found', what);

// Thrown when a user has used up their daily AI allowance.
export class LimitError extends HttpError {
  constructor() {
    super(429, 'daily_limit', 'You have reached the daily practice limit. It resets at midnight UTC.');
  }
}
// Thrown for failures a retry cannot fix, so the worker gives up at once.
export class NonRetryable extends Error {}
