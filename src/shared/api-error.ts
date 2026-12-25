export type ApiErrorKind = 'risk' | 'network' | 'not_logged_in';

export class ApiError extends Error {
  constructor(readonly kind: ApiErrorKind, message: string) {
    super(message);
    this.name = 'ApiError';
  }
}
