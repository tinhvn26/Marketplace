export const LOGIN_ATTEMPT_LIMITER = Symbol('LOGIN_ATTEMPT_LIMITER');

export interface LoginAttemptLimiter {
  /** Counts one attempt on the account. Returns the seconds to wait once it passes the limit, 0 before that. */
  hit(emailNormalized: string, limit: number, windowMs: number): Promise<number>;
  clear(emailNormalized: string): Promise<void>;
}
