import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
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
import type { User } from '../../domain/entities/user.js';
import {
  AccountChangedError,
  AdminRequiredError,
  LastAdminError,
} from '../../domain/errors/users.errors.js';
import { EmailAlreadyExistsError } from '../../domain/errors/auth.errors.js';
import { PrismaUserRepository } from './prisma-user.repository.js';
import { bootstrapAdmin } from '../../presentation/cli/bootstrap-admin.js';

describe('PrismaUserRepository account security transactions', () => {
  let prisma: PrismaService;
  let repository: PrismaUserRepository;
  let database: TestDatabase;
  let user: User;

  async function createUser(
    role: 'ADMIN' | 'CUSTOMER' = 'CUSTOMER',
  ): Promise<User> {
    const id = randomUUID();
    const now = new Date();
    const account: User = {
      id,
      fullName: role === 'ADMIN' ? 'Administrator' : 'Customer',
      emailNormalized: `${id}@example.com`,
      passwordHash: 'original-hash',
      phoneNumber: null,
      role,
      status: 'ACTIVE',
      emailVerifiedAt: null,
      authVersion: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    return (await repository.create(account, { avatarUrl: null })).user;
  }

  async function createSession(userId: string) {
    return prisma.authSession.create({
      data: {
        id: randomUUID(),
        userId,
        authVersion: 0,
        refreshTokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
  }

  beforeAll(async () => {
    database = await createTestDatabase();
    vi.stubEnv('DATABASE_URL', database.url);
    prisma = new PrismaService();
    await prisma.$connect();
    repository = new PrismaUserRepository(prisma);
  });

  beforeEach(async () => {
    await prisma.shop.deleteMany();
    await prisma.identityMail.deleteMany();
    await prisma.authSession.deleteMany();
    await prisma.user.deleteMany();
    user = await createUser();
    await createSession(user.id);
    await createSession(user.id);
  });

  afterAll(async () => {
    await prisma?.$disconnect();
    vi.unstubAllEnvs();
    await database?.drop();
  });

  it('maps account fields separately from its profile projection', async () => {
    const result = await repository.updateProfile(user.id, {
      phoneNumber: '+84901234567',
      avatarUrl: 'https://example.com/avatar.png',
    });
    expect(result?.user.phoneNumber).toBe('+84901234567');
    expect(result?.avatarUrl).toBe('https://example.com/avatar.png');
    expect(result?.profileUpdatedAt).toBeInstanceOf(Date);
    const credentialUser = await repository.findByEmail(user.emailNormalized);
    expect(credentialUser).toMatchObject({
      id: user.id,
      phoneNumber: '+84901234567',
    });
    expect(credentialUser).not.toHaveProperty('avatarUrl');
    expect((await repository.findProfileById(user.id))?.avatarUrl).toBe(
      result?.avatarUrl,
    );
  });

  it('rolls back account creation if nested profile creation fails', async () => {
    const id = randomUUID();
    const now = new Date();
    const account: User = {
      id,
      fullName: 'New Customer',
      emailNormalized: `${id}@example.com`,
      passwordHash: 'hash',
      phoneNumber: null,
      role: 'CUSTOMER',
      status: 'ACTIVE',
      emailVerifiedAt: null,
      authVersion: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    const restore = await database.failWrites('UserProfile', 'INSERT');
    try {
      await expect(
        repository.create(account, { avatarUrl: null }),
      ).rejects.toThrow();
      expect(await prisma.user.findUnique({ where: { id } })).toBeNull();
    } finally {
      await restore();
    }
  });

  it('changes avatar without mutating account credentials, timestamps or sessions', async () => {
    const before = await repository.findById(user.id);
    await repository.updateProfile(user.id, {
      fullName: user.fullName,
      phoneNumber: user.phoneNumber,
      avatarUrl: 'https://example.com/new-avatar.png',
    });
    expect(await repository.findById(user.id)).toEqual(before);
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(2);
    expect((await repository.findProfileById(user.id))?.avatarUrl).toBe(
      'https://example.com/new-avatar.png',
    );
  });

  it('preserves omitted profile fields and clears explicitly nullable fields without changing authVersion', async () => {
    await repository.updateProfile(user.id, {
      phoneNumber: '+84901234567',
      avatarUrl: 'https://example.com/avatar.png',
    });
    const renamed = await repository.updateProfile(user.id, {
      fullName: 'Renamed Customer',
    });
    expect(renamed?.user).toMatchObject({
      fullName: 'Renamed Customer',
      phoneNumber: '+84901234567',
      authVersion: 0,
    });
    expect(renamed?.avatarUrl).toBe('https://example.com/avatar.png');
    const cleared = await repository.updateProfile(user.id, {
      phoneNumber: null,
      avatarUrl: null,
    });
    expect(cleared?.user).toMatchObject({
      fullName: 'Renamed Customer',
      phoneNumber: null,
      authVersion: 0,
    });
    expect(cleared?.avatarUrl).toBeNull();
  });

  it('rolls back account name and phone when the profile write fails', async () => {
    const before = await repository.findById(user.id);
    const restore = await database.failWrites('UserProfile', 'UPDATE');
    try {
      await expect(
        repository.updateProfile(user.id, {
          fullName: 'Must Roll Back',
          phoneNumber: '+84901234567',
          avatarUrl: 'https://example.com/failed.png',
        }),
      ).rejects.toThrow();
      expect(await repository.findById(user.id)).toEqual(before);
      expect((await repository.findProfileById(user.id))?.avatarUrl).toBeNull();
    } finally {
      await restore();
    }
  });

  it('provides null profile defaults for accounts without a profile row and rejects unavailable profile writes', async () => {
    await prisma.userProfile.delete({ where: { userId: user.id } });
    expect(await repository.findProfileById(user.id)).toMatchObject({
      avatarUrl: null,
      profileUpdatedAt: null,
    });
    await repository.updateProfile(user.id, {
      avatarUrl: 'https://example.com/recreated.png',
    });
    expect((await repository.findProfileById(user.id))?.avatarUrl).toBe(
      'https://example.com/recreated.png',
    );
    await prisma.user.update({
      where: { id: user.id },
      data: { status: 'LOCKED' },
    });
    expect(
      await repository.updateProfile(user.id, {
        fullName: 'Must Not Change',
        avatarUrl: null,
      }),
    ).toBeNull();
    expect((await repository.findProfileById(user.id))?.avatarUrl).toBe(
      'https://example.com/recreated.png',
    );
    await prisma.user.update({
      where: { id: user.id },
      data: { deletedAt: new Date() },
    });
    expect(await repository.findProfileById(user.id)).toBeNull();
  });

  it('changes credentials and revokes every session in the same transaction', async () => {
    const action = await prisma.accountAction.create({
      data: {
        id: randomUUID(),
        userId: user.id,
        purpose: 'VERIFY_EMAIL',
        tokenHash: randomUUID(),
        emailNormalized: user.emailNormalized,
        authVersion: user.authVersion,
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const message = await prisma.identityMail.create({
      data: {
        id: randomUUID(),
        actionId: action.id,
        to: user.emailNormalized,
        subject: 'Verification',
        text: 'Old verification token',
        expiresAt: action.expiresAt,
      },
    });
    await repository.changePassword(user.id, {
      expectedPasswordHash: user.passwordHash,
      expectedAuthVersion: user.authVersion,
      passwordHash: 'replacement-hash',
    });
    expect(await repository.findById(user.id)).toMatchObject({
      passwordHash: 'replacement-hash',
      authVersion: 1,
    });
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
    expect(
      await prisma.accountAction.findUniqueOrThrow({
        where: { id: action.id },
      }),
    ).toMatchObject({ consumedAt: expect.any(Date) });
    expect(
      await prisma.identityMail.findUniqueOrThrow({
        where: { id: message.id },
      }),
    ).toMatchObject({ text: '', lastError: 'ACCOUNT_ACTION_UNAVAILABLE' });
  });

  it.each(['password', 'version', 'locked', 'deleted'])(
    'rejects stale credential proof after the account is %s without a partial mutation',
    async (change) => {
      await prisma.user.update({
        where: { id: user.id },
        data:
          change === 'password'
            ? { passwordHash: 'already-changed' }
            : change === 'version'
              ? { authVersion: 1 }
              : change === 'locked'
                ? { status: 'LOCKED' }
                : { deletedAt: new Date() },
      });
      await expect(
        repository.changePassword(user.id, {
          expectedPasswordHash: user.passwordHash,
          expectedAuthVersion: user.authVersion,
          passwordHash: 'must-not-be-written',
        }),
      ).rejects.toBeInstanceOf(AccountChangedError);
      const persisted = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(persisted.passwordHash).not.toBe('must-not-be-written');
      expect(
        await prisma.authSession.count({
          where: { userId: user.id, revokedAt: null },
        }),
      ).toBe(2);
    },
  );

  it('rolls back a password change if session revocation fails', async () => {
    const restore = await database.failWrites('AuthSession', 'UPDATE');
    try {
      await expect(
        repository.changePassword(user.id, {
          expectedPasswordHash: user.passwordHash,
          expectedAuthVersion: user.authVersion,
          passwordHash: 'must-roll-back',
        }),
      ).rejects.toThrow();
      expect(await repository.findById(user.id)).toMatchObject({
        passwordHash: user.passwordHash,
        authVersion: 0,
      });
    } finally {
      await restore();
    }
  });

  it('soft-deletes an account, revokes its sessions, and excludes it from lookups and lists', async () => {
    await repository.deleteOwnAccount(user.id, {
      expectedPasswordHash: user.passwordHash,
      expectedAuthVersion: user.authVersion,
    });
    expect(await repository.findById(user.id)).toBeNull();
    expect(await repository.findByEmail(user.emailNormalized)).toBeNull();
    expect(await repository.list({ page: 1, limit: 20 })).toEqual({
      users: [],
      total: 0,
    });
    expect(
      await prisma.user.findUniqueOrThrow({ where: { id: user.id } }),
    ).toMatchObject({ deletedAt: expect.any(Date), authVersion: 1 });
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
  });

  it('prevents the last administrator from deleting their own account', async () => {
    const admin = await createUser('ADMIN');
    await expect(
      repository.deleteOwnAccount(admin.id, {
        expectedPasswordHash: admin.passwordHash,
        expectedAuthVersion: admin.authVersion,
      }),
    ).rejects.toBeInstanceOf(LastAdminError);
    expect(await repository.findById(admin.id)).toMatchObject({
      role: 'ADMIN',
      status: 'ACTIVE',
      authVersion: 0,
    });
  });

  it.each([
    { role: 'CUSTOMER' as const },
    { status: 'LOCKED' as const },
    { deleted: true as const },
  ])(
    'rejects removal of the final active administrator: %j',
    async (change) => {
      const admin = await createUser('ADMIN');
      await createSession(admin.id);
      await expect(
        repository.adminUpdate(admin.id, admin.id, change),
      ).rejects.toBeInstanceOf(LastAdminError);
      expect(await repository.findById(admin.id)).toMatchObject({
        role: 'ADMIN',
        status: 'ACTIVE',
        authVersion: 0,
      });
      expect(
        await prisma.authSession.count({
          where: { userId: admin.id, revokedAt: null },
        }),
      ).toBe(1);
    },
  );

  it.each([
    { role: 'CUSTOMER' },
    { status: 'LOCKED' },
    { deletedAt: new Date() },
  ])(
    'rechecks administrator privileges in the mutation transaction: %j',
    async (change) => {
      const actor = await createUser('ADMIN');
      await prisma.user.update({ where: { id: actor.id }, data: change });
      await expect(
        repository.adminUpdate(actor.id, user.id, { role: 'ADMIN' }),
      ).rejects.toBeInstanceOf(AdminRequiredError);
      expect(await repository.findById(user.id)).toMatchObject({
        role: 'CUSTOMER',
        authVersion: 0,
      });
    },
  );

  it('permits administrator changes when another active administrator remains and revokes affected sessions', async () => {
    const actor = await createUser('ADMIN');
    const target = await createUser('ADMIN');
    await createSession(target.id);
    const result = await repository.adminUpdate(actor.id, target.id, {
      role: 'CUSTOMER',
    });
    expect(result.user).toMatchObject({ role: 'CUSTOMER', authVersion: 1 });
    expect(
      await prisma.authSession.count({
        where: { userId: target.id, revokedAt: null },
      }),
    ).toBe(0);
    expect(await repository.findById(actor.id)).toMatchObject({
      role: 'ADMIN',
      status: 'ACTIVE',
      authVersion: 0,
    });
  });

  it('keeps unchanged administrator role and status updates idempotent without revoking sessions', async () => {
    const actor = await createUser('ADMIN');
    const before = await repository.findById(user.id);
    await repository.adminUpdate(actor.id, user.id, { role: 'CUSTOMER' });
    await repository.adminUpdate(actor.id, user.id, { status: 'ACTIVE' });
    expect(await repository.findById(user.id)).toEqual(before);
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(2);
  });

  it('filters and paginates user searches consistently', async () => {
    const admin = await createUser('ADMIN');
    await repository.adminUpdate(admin.id, user.id, { status: 'LOCKED' });
    const result = await repository.list({
      page: 1,
      limit: 1,
      status: 'LOCKED',
      role: 'CUSTOMER',
      q: user.emailNormalized.toUpperCase(),
    });
    expect(result.total).toBe(1);
    expect(result.users.map((item) => item.user.id)).toEqual([user.id]);
    expect(
      await repository.list({ page: 2, limit: 1, status: 'LOCKED' }),
    ).toEqual({ users: [], total: 1 });
  });

  it('bootstraps the first administrator and revokes previous sessions', async () => {
    expect(
      await bootstrapAdmin(prisma, `  ${user.emailNormalized.toUpperCase()}  `),
    ).toEqual({
      id: user.id,
      email: user.emailNormalized,
      alreadyAdmin: false,
    });
    expect(await repository.findById(user.id)).toMatchObject({
      role: 'ADMIN',
      authVersion: 1,
    });
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(0);
  });

  it('keeps repeated bootstrap idempotent without invalidating subsequent sessions', async () => {
    await bootstrapAdmin(prisma, user.emailNormalized);
    const promoted = await repository.findById(user.id);
    await createSession(user.id);
    expect(await bootstrapAdmin(prisma, user.emailNormalized)).toMatchObject({
      alreadyAdmin: true,
    });
    expect(await repository.findById(user.id)).toEqual(promoted);
    expect(
      await prisma.authSession.count({
        where: { userId: user.id, revokedAt: null },
      }),
    ).toBe(1);
  });

  it('refuses bootstrap of an additional administrator', async () => {
    await createUser('ADMIN');
    await expect(bootstrapAdmin(prisma, user.emailNormalized)).rejects.toThrow(
      'Đã có quản trị viên đang hoạt động',
    );
    expect(await repository.findById(user.id)).toMatchObject({
      role: 'CUSTOMER',
      authVersion: 0,
    });
  });

  it.each([{ status: 'LOCKED' }, { deletedAt: new Date() }])(
    'refuses bootstrap for an unavailable account: %j',
    async (change) => {
      await prisma.user.update({ where: { id: user.id }, data: change });
      await expect(
        bootstrapAdmin(prisma, user.emailNormalized),
      ).rejects.toThrow('Cần tài khoản đang hoạt động, chưa bị xoá');
    },
  );

  it('serializes concurrent bootstrap attempts so only one account gains administrator privileges', async () => {
    const other = await createUser();
    const results = await Promise.allSettled([
      bootstrapAdmin(prisma, user.emailNormalized),
      bootstrapAdmin(prisma, other.emailNormalized),
    ]);
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      await prisma.user.count({
        where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
      }),
    ).toBe(1);
  });

  it('preserves an active administrator during concurrent self-demotions', async () => {
    const first = await createUser('ADMIN');
    const second = await createUser('ADMIN');
    const results = await Promise.allSettled([
      repository.adminUpdate(first.id, first.id, { role: 'CUSTOMER' }),
      repository.adminUpdate(second.id, second.id, { role: 'CUSTOMER' }),
    ]);
    expect(results.filter((item) => item.status === 'fulfilled')).toHaveLength(
      1,
    );
    expect(
      await prisma.user.count({
        where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
      }),
    ).toBe(1);
  });

  describe('UserStore', () => {
    const byId = (id: string) => ({ userId: id });

    it('rejects save with a stale authVersion and leaves the row untouched', async () => {
      await expect(
        repository.transaction(byId(user.id), (store) =>
          store.save({ ...user, fullName: 'Changed', authVersion: 6 }, 5),
        ),
      ).rejects.toBeInstanceOf(AccountChangedError);
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(row.fullName).toBe('Customer');
      expect(row.authVersion).toBe(0);
    });

    it('maps a duplicate email on save to EmailAlreadyExistsError', async () => {
      const other = await createUser();
      await expect(
        repository.transaction(byId(user.id), (store) =>
          store.save({ ...user, emailNormalized: other.emailNormalized }, 0),
        ),
      ).rejects.toBeInstanceOf(EmailAlreadyExistsError);
    });

    it('writes the given updatedAt and authVersion', async () => {
      const given = new Date('2030-01-02T03:04:05.000Z');
      await repository.transaction(byId(user.id), (store) =>
        store.save(
          { ...user, fullName: 'Renamed', authVersion: 3, updatedAt: given },
          0,
        ),
      );
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(row.updatedAt).toEqual(given);
      expect(row.authVersion).toBe(3);
      expect(row.fullName).toBe('Renamed');
    });

    it('retainSession only moves a live session', async () => {
      const now = new Date();
      const live = await createSession(user.id);
      const revoked = await createSession(user.id);
      await prisma.authSession.update({
        where: { id: revoked.id },
        data: { revokedAt: now },
      });
      const expired = await createSession(user.id);
      await prisma.authSession.update({
        where: { id: expired.id },
        data: { expiresAt: new Date(now.getTime() - 1000) },
      });
      const move = (sessionId: string) =>
        repository.transaction(byId(user.id), (store) =>
          store.retainSession({
            sessionId,
            userId: user.id,
            expectedAuthVersion: 0,
            nextAuthVersion: 1,
            now,
          }),
        );
      expect(await move(revoked.id)).toBe(false);
      expect(await move(expired.id)).toBe(false);
      expect(await move(live.id)).toBe(true);
      expect(
        (await prisma.authSession.findUniqueOrThrow({ where: { id: live.id } }))
          .authVersion,
      ).toBe(1);
    });

    it('revokeCredentials spares the kept session and retires mail and actions', async () => {
      const keep = await createSession(user.id);
      const action = await prisma.accountAction.create({
        data: {
          id: randomUUID(),
          userId: user.id,
          purpose: 'PASSWORD_RESET',
          emailNormalized: user.emailNormalized,
          authVersion: 0,
          tokenHash: randomUUID(),
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const mail = await prisma.identityMail.create({
        data: {
          id: randomUUID(),
          actionId: action.id,
          to: user.emailNormalized,
          subject: 's',
          text: 'secret',
          expiresAt: new Date(Date.now() + 60_000),
        },
      });
      const now = new Date();
      await repository.transaction(byId(user.id), (store) =>
        store.revokeCredentials(user.id, now, keep.id),
      );
      const sessions = await prisma.authSession.findMany({
        where: { userId: user.id },
      });
      expect(
        sessions.filter((s) => s.revokedAt === null).map((s) => s.id),
      ).toEqual([keep.id]);
      const retired = await prisma.identityMail.findUniqueOrThrow({
        where: { id: mail.id },
      });
      expect(retired.lastError).toBe('ACCOUNT_ACTION_UNAVAILABLE');
      expect(retired.text).toBe('');
      expect(
        (await prisma.accountAction.findUniqueOrThrow({ where: { id: action.id } }))
          .consumedAt,
      ).toEqual(now);
    });

    it('rolls back earlier saves when work throws', async () => {
      await expect(
        repository.transaction(byId(user.id), async (store) => {
          await store.save({ ...user, fullName: 'Temp', authVersion: 1 }, 0);
          throw new Error('boom');
        }),
      ).rejects.toThrow('boom');
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
      });
      expect(row.fullName).toBe('Customer');
      expect(row.authVersion).toBe(0);
    });
  });
});
