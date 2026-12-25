import { createHash } from 'node:crypto';
import { createUser, isUserActive } from '../../domain/entities/user.js';
import { isUserRole } from '../../domain/types/user-role.type.js';
import {
  isValidEmail,
  isValidFullName,
  isValidPassword,
  isValidPhoneNumber,
} from '../../domain/policies/user-input.policy.js';
import { isValidAvatarUrl } from '../../domain/policies/profile-input.policy.js';
import {
  EmailAlreadyExistsError,
  InvalidCredentialsError,
  InvalidFullNameError,
  InvalidRefreshTokenError,
  InvalidRegistrationInputError,
  TooManyLoginAttemptsError,
} from '../../domain/errors/auth.errors.js';
import type { PasswordHasher } from '../ports/password-hasher.js';
import type { TokenIssuer } from '../ports/token-issuer.js';
import type { SessionRepository } from '../ports/session.repository.js';
import type { AuthUserRepository } from '../ports/user.repository.js';
import type { EmailVerificationRequester } from '../ports/email-verification-requester.js';
import type { IdentityLogger } from '../ports/identity-logger.js';
import type { LoginAttemptLimiter } from '../ports/login-attempt-limiter.js';
import {
  toUserProfileResult,
  type UserProfileResult,
} from '../users/user-profile.result.js';
import type { AuthTokens } from './auth-tokens.js';
import type { LoginInput } from './login.input.js';
import type { RegisterInput } from './register.input.js';

const LOGIN_ATTEMPTS = 20;
const LOGIN_WINDOW_MS = 15 * 60_000;

export class AuthService {
  constructor(
    private readonly userRepository: AuthUserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokenIssuer: TokenIssuer,
    private readonly sessionRepository: SessionRepository,
    private readonly verification: EmailVerificationRequester,
    private readonly logger: IdentityLogger,
    private readonly loginAttempts: LoginAttemptLimiter,
    private readonly ids: { next(): string },
    private readonly clock: { now(): Date },
  ) {}

  async login(input: LoginInput): Promise<AuthTokens> {
    const email = input.email.trim().toLowerCase();
    const waitSeconds = await this.loginAttempts.hit(
      email,
      LOGIN_ATTEMPTS,
      LOGIN_WINDOW_MS,
    );
    if (waitSeconds > 0) throw new TooManyLoginAttemptsError(waitSeconds);
    const user = await this.userRepository.findByEmail(email);

    if (!user || !isUserActive(user) || !isUserRole(user.role)) {
      throw new InvalidCredentialsError();
    }

    const isValid = await this.passwordHasher.verify(
      input.password,
      user.passwordHash,
    );

    if (!isValid) {
      throw new InvalidCredentialsError();
    }

    const now = this.clock.now();
    const sessionId = this.ids.next();
    const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const tokens = await this.tokenIssuer.issue(user.id, sessionId, expiresAt);
    const created = await this.sessionRepository.createIfActive({
      id: sessionId,
      userId: user.id,
      authVersion: user.authVersion,
      refreshTokenHash: this.hashToken(tokens.refreshToken),
      expiresAt,
      createdAt: now,
      lastUsedAt: now,
      revokedAt: null,
    });

    if (!created) {
      throw new InvalidCredentialsError();
    }
    await this.loginAttempts.clear(email);

    return tokens;
  }

  async register(input: RegisterInput): Promise<UserProfileResult> {
    if (!isValidFullName(input.fullName)) {
      throw new InvalidFullNameError();
    }
    const emailNormalized =
      typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';

    if (!isValidEmail(emailNormalized)) {
      throw new InvalidRegistrationInputError(
        'Email phải là địa chỉ email hợp lệ',
      );
    }
    if (!isValidPassword(input.password)) {
      throw new InvalidRegistrationInputError(
        'Mật khẩu phải có từ 8 đến 128 ký tự',
      );
    }
    if (input.avatarUrl !== undefined && !isValidAvatarUrl(input.avatarUrl)) {
      throw new InvalidRegistrationInputError(
        'URL ảnh đại diện phải là URL HTTP hoặc HTTPS',
      );
    }
    if (
      input.phoneNumber !== undefined &&
      !isValidPhoneNumber(input.phoneNumber)
    ) {
      throw new InvalidRegistrationInputError(
        'Số điện thoại phải có từ 7 đến 15 chữ số, có thể bắt đầu bằng +',
      );
    }

    const existingUser = await this.userRepository.findByEmail(emailNormalized);

    if (existingUser) {
      throw new EmailAlreadyExistsError();
    }

    const passwordHash = await this.passwordHasher.hash(input.password);
    const user = createUser({
      id: this.ids.next(),
      fullName: input.fullName,
      email: input.email,
      passwordHash,
      phoneNumber: input.phoneNumber,
      now: this.clock.now(),
    });

    const savedUser = await this.userRepository.create(user, {
      avatarUrl: input.avatarUrl ?? null,
    });

    try {
      await this.verification.requestVerification(
        savedUser.user.emailNormalized,
      );
    } catch {
      this.logger.error('Could not queue the registration verification email');
    }

    return toUserProfileResult(savedUser);
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const subject = await this.tokenIssuer.verifyRefreshToken(refreshToken);

    if (!subject) {
      throw new InvalidRefreshTokenError();
    }

    const active = await this.sessionRepository.findActive(
      subject.sessionId,
      subject.userId,
      this.clock.now(),
    );

    if (!active || !isUserRole(active.role)) {
      throw new InvalidRefreshTokenError();
    }

    const tokens = await this.tokenIssuer.issue(
      subject.userId,
      subject.sessionId,
      active.session.expiresAt,
    );
    const rotated = await this.sessionRepository.rotateRefreshToken(
      subject.sessionId,
      subject.userId,
      this.hashToken(refreshToken),
      this.hashToken(tokens.refreshToken),
      this.clock.now(),
    );

    if (!rotated) {
      throw new InvalidRefreshTokenError();
    }

    return tokens;
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.sessionRepository.revoke(sessionId, userId, this.clock.now());
  }

  async logoutAll(userId: string): Promise<void> {
    await this.sessionRepository.revokeAll(userId, this.clock.now());
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.sessionRepository.listActive(
      userId,
      this.clock.now(),
    );
    return sessions.map((session) => ({
      id: session.id,
      createdAt: session.createdAt,
      lastUsedAt: session.lastUsedAt,
      expiresAt: session.expiresAt,
      current: session.id === currentSessionId,
    }));
  }

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
