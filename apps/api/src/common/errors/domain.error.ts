import { ERROR_CODES, type ErrorCode } from '@multtae/shared';

export class DomainError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: Record<string, unknown>,
    readonly retryable = false,
  ) {
    super(message ?? code);
    this.status = ERROR_CODES[code];
  }
}

export const notFound = (what: string) => new DomainError('NOT_FOUND', `${what}을(를) 찾을 수 없어요`);
export const forbidden = (msg = '권한이 없어요') => new DomainError('FORBIDDEN', msg);
