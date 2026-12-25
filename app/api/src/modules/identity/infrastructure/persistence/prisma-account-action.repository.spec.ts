import 'reflect-metadata';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  createTestDatabase,
  type TestDatabase,
} from '../../../../../test/support/database.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { InvalidAccountActionError } from '../../domain/errors/account-actions.errors.js';
import type { QueueAccountActionInput } from '../../application/ports/account-action.repository.js';
import { PrismaAccountActionRepository } from './prisma-account-action.repository.js';

describe('PrismaAccountActionRepository reset attempts', () => {
  let prisma: PrismaService;
  let repository: PrismaAccountActionRepository;
  let database: TestDatabase;
  const now = new Date('2026-10-08T10:00:00.000Z');
  const email = 'owner@example.com';

  function resetAction(
    overrides: Partial<QueueAccountActionInput> = {},
  ): QueueAccountActionInput {
    return {
      id: 'reset-one',
      userId: 'user-one',
      purpose: 'RESET_PASSWORD',
      tokenHash: 'reset-code-hmac',
      emailNormalized: email,
      expectedEmailNormalized: email,
      authVersion: 3,
      expiresAt: new Date(now.getTime() + 15 * 60_000),
      now,
      mail: {
        subject: 'Đặt lại mật khẩu Marketplace',
        text: 'Code: 123456',
      },
      ...overrides,
    };
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    vi.stubEnv('DATABASE_URL', database.url);
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaAccountActionRepository(prisma);
  });

  beforeEach(async () => {
    await prisma.user.deleteMany();
    await prisma.identityMail.deleteMany();
    await prisma.user.create({
      data: {
        id: 'user-one',
        fullName: 'Account Owner',
        emailNormalized: email,
        passwordHash: 'original-password-hash',
        authVersion: 3,
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
    await database?.drop();
  });

  it('commits the outbox message with its exact account-action issuance', async () => {
    await repository.queue(resetAction());
    const message = await prisma.identityMail.findFirstOrThrow();
    expect(message).toMatchObject({
      actionId: 'reset-one',
      to: email,
      text: resetAction().mail.text,
      expiresAt: resetAction().expiresAt,
    });
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: message.actionId! },
      }),
    ).toMatchObject({ tokenHash: 'reset-code-hmac', userId: 'user-one' });
  });

  it('commits at most five reservations even when requests arrive concurrently', async () => {
    await repository.queue(resetAction());
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        repository.claimPasswordResetAttempt(email, now),
      ),
    );
    expect(results.filter((result) => result !== null)).toHaveLength(5);
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'reset-one' },
      }),
    ).toMatchObject({ attempts: 5, consumedAt: null });
    expect(await repository.claimPasswordResetAttempt(email, now)).toBeNull();
  });

  it('allows a correct fifth attempt and consumes it once while revoking sessions', async () => {
    await repository.queue(resetAction());
    await prisma.authSession.create({
      data: {
        id: 'active-session',
        userId: 'user-one',
        authVersion: 3,
        refreshTokenHash: 'refresh-hash',
        expiresAt: new Date(now.getTime() + 60_000),
      },
    });
    for (let index = 0; index < 5; index++) {
      expect(await repository.claimPasswordResetAttempt(email, now)).toEqual({
        id: 'reset-one',
        tokenHash: 'reset-code-hmac',
      });
    }
    await repository.resetPassword('reset-code-hmac', 'replacement-hash', now);
    expect(
      await prisma.identityMail.findFirstOrThrow({
        where: { actionId: 'reset-one' },
      }),
    ).toMatchObject({
      text: '',
      sentAt: null,
      lockedUntil: null,
      expiresAt: now,
      lastError: 'ACCOUNT_ACTION_UNAVAILABLE',
    });
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: 'user-one' } }),
    ).toMatchObject({
      passwordHash: 'replacement-hash',
      authVersion: 4,
      updatedAt: now,
    });
    expect(
      await prisma.authSession.findUniqueOrThrow({
        where: { id: 'active-session' },
      }),
    ).toMatchObject({ revokedAt: now });
    expect(await repository.claimPasswordResetAttempt(email, now)).toBeNull();
    await expect(
      repository.resetPassword('reset-code-hmac', 'replayed', now),
    ).rejects.toBeInstanceOf(InvalidAccountActionError);
  });

  it('replaces the old code after cooldown and starts a fresh attempt budget', async () => {
    await repository.queue(resetAction());
    const reserved = await repository.claimPasswordResetAttempt(email, now);
    const resentAt = new Date(now.getTime() + 60_000);
    expect(
      await repository.queue(
        resetAction({
          id: 'reset-two',
          tokenHash: 'replacement-code-hmac',
          now: resentAt,
        }),
      ),
    ).toBe(true);
    expect(await repository.claimPasswordResetAttempt(email, resentAt)).toEqual(
      {
        id: 'reset-two',
        tokenHash: 'replacement-code-hmac',
      },
    );
    await expect(
      repository.resetPassword(
        reserved!.tokenHash,
        'old-code-password',
        resentAt,
      ),
    ).rejects.toBeInstanceOf(InvalidAccountActionError);
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'reset-two' },
      }),
    ).toMatchObject({ attempts: 1 });
    expect(
      await prisma.identityMail.findFirstOrThrow({
        where: { actionId: 'reset-one' },
      }),
    ).toMatchObject({
      text: '',
      sentAt: null,
      lockedUntil: null,
      expiresAt: resentAt,
    });
    expect(
      await prisma.identityMail.findFirstOrThrow({
        where: { actionId: 'reset-two' },
      }),
    ).toMatchObject({
      text: resetAction().mail.text,
      sentAt: null,
      actionId: 'reset-two',
    });
  });

  it('rolls back old-mail cancellation when a replacement issuance fails to commit', async () => {
    await repository.queue(resetAction());
    const before = await prisma.identityMail.findFirstOrThrow();
    await expect(
      repository.queue(
        resetAction({
          id: 'replacement-collision',
          tokenHash: 'reset-code-hmac',
          now: new Date(now.getTime() + 60_000),
        }),
      ),
    ).rejects.toThrow();
    expect(
      await prisma.identityMail.findUniqueOrThrow({ where: { id: before.id } }),
    ).toEqual(before);
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'reset-one' },
      }),
    ).toMatchObject({ consumedAt: null });
    expect(await prisma.accountAction.count()).toBe(1);
  });

  it('retires the unsent verification message when its action is consumed', async () => {
    await repository.queue(
      resetAction({
        id: 'verify-one',
        purpose: 'VERIFY_EMAIL',
        tokenHash: 'verify-token-hash',
      }),
    );
    await repository.verifyEmail('verify-token-hash', now);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: 'user-one' } }),
    ).toMatchObject({ emailVerifiedAt: now, authVersion: 3, updatedAt: now });
    expect(
      await prisma.identityMail.findFirstOrThrow({
        where: { actionId: 'verify-one' },
      }),
    ).toMatchObject({
      text: '',
      sentAt: null,
      lockedUntil: null,
      expiresAt: now,
    });
  });

  it('changes and verifies the confirmed email once while preserving profile data and revoking credentials', async () => {
    await prisma.user.update({
      where: { id: 'user-one' },
      data: {
        phoneNumber: '+84901234567',
        emailVerifiedAt: new Date('2020-01-01T00:00:00.000Z'),
      },
    });
    const profile = await prisma.userProfile.create({
      data: { userId: 'user-one', avatarUrl: 'https://example.com/avatar.png' },
    });
    await prisma.authSession.create({
      data: {
        id: 'active-email-session',
        userId: 'user-one',
        authVersion: 3,
        refreshTokenHash: 'refresh-hash',
        expiresAt: new Date('2100-01-01T00:00:00.000Z'),
      },
    });
    await repository.queue(
      resetAction({
        id: 'change-email',
        purpose: 'CHANGE_EMAIL',
        tokenHash: 'change-email-token',
        emailNormalized: 'confirmed@example.com',
      }),
    );
    await repository.queue(resetAction());
    await repository.changeEmail('change-email-token', now);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: 'user-one' } }),
    ).toMatchObject({
      emailNormalized: 'confirmed@example.com',
      emailVerifiedAt: now,
      phoneNumber: '+84901234567',
      authVersion: 4,
      updatedAt: now,
    });
    expect(
      await prisma.userProfile.findUniqueOrThrow({
        where: { userId: 'user-one' },
      }),
    ).toEqual(profile);
    expect(
      await prisma.authSession.findUniqueOrThrow({
        where: { id: 'active-email-session' },
      }),
    ).toMatchObject({ revokedAt: now });
    expect(
      await prisma.accountAction.count({ where: { consumedAt: null } }),
    ).toBe(0);
    expect(
      await prisma.identityMail.count({ where: { text: { not: '' } } }),
    ).toBe(0);
    await expect(
      repository.changeEmail('change-email-token', now),
    ).rejects.toBeInstanceOf(InvalidAccountActionError);
  });

  it('does not cancel another action purpose when issuing a replacement reset code', async () => {
    await repository.queue(
      resetAction({
        id: 'verify-one',
        purpose: 'VERIFY_EMAIL',
        tokenHash: 'verify-token-hash',
        mail: { subject: 'Verification', text: 'Verification token' },
      }),
    );
    await repository.queue(resetAction());
    await repository.queue(
      resetAction({
        id: 'reset-two',
        tokenHash: 'new-reset-hash',
        now: new Date(now.getTime() + 60_000),
      }),
    );
    expect(
      await prisma.identityMail.findFirstOrThrow({
        where: { actionId: 'verify-one' },
      }),
    ).toMatchObject({ text: 'Verification token', sentAt: null });
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'verify-one' },
      }),
    ).toMatchObject({ consumedAt: null });
  });

  it('does not replace the current action or its budget inside the cooldown', async () => {
    await repository.queue(resetAction());
    await repository.claimPasswordResetAttempt(email, now);
    expect(
      await repository.queue(
        resetAction({
          id: 'reset-two',
          tokenHash: 'too-soon',
          now: new Date(now.getTime() + 59_999),
        }),
      ),
    ).toBe(false);
    expect(await prisma.accountAction.count()).toBe(1);
    expect(await prisma.identityMail.count()).toBe(1);
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'reset-one' },
      }),
    ).toMatchObject({ attempts: 1, consumedAt: null });
  });

  it.each([
    { status: 'LOCKED' },
    { deletedAt: now },
    { authVersion: 4 },
    { emailNormalized: 'changed@example.com' },
  ])(
    'does not reserve attempts for unavailable or changed credentials %j',
    async (change) => {
      await repository.queue(resetAction());
      await prisma.user.update({ where: { id: 'user-one' }, data: change });
      expect(await repository.claimPasswordResetAttempt(email, now)).toBeNull();
      expect(
        await prisma.accountAction.findUniqueOrThrow({
          where: { id: 'reset-one' },
        }),
      ).toMatchObject({ attempts: 0 });
    },
  );

  it.each([
    { expiresAt: now },
    { consumedAt: now },
    { purpose: 'VERIFY_EMAIL' },
  ])(
    'rejects expired, consumed, and other-purpose actions %j',
    async (change) => {
      await repository.queue(resetAction());
      await prisma.accountAction.update({
        where: { id: 'reset-one' },
        data: change,
      });
      expect(await repository.claimPasswordResetAttempt(email, now)).toBeNull();
    },
  );

  it('does not charge another account or change profile metadata during a check', async () => {
    await repository.queue(resetAction());
    const updatedAt = new Date('2020-01-02T03:04:05.000Z');
    await prisma.user.update({
      where: { id: 'user-one' },
      data: { updatedAt },
    });
    expect(
      await repository.claimPasswordResetAttempt('other@example.com', now),
    ).toBeNull();
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: 'reset-one' },
      }),
    ).toMatchObject({ attempts: 0 });
    await repository.claimPasswordResetAttempt(email, now);
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: 'user-one' } }),
    ).toMatchObject({ updatedAt, authVersion: 3 });
  });
});
