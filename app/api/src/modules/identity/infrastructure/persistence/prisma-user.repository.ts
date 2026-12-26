import { Injectable } from '@nestjs/common';
import type {
  Prisma,
  User as PrismaUser,
} from '../../../../platform/database/generated/client.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import type { User } from '../../domain/entities/user.js';
import { isUserRole } from '../../domain/types/user-role.type.js';
import {
  canRemoveAdministratorAccess,
  isActiveAdministrator,
  removesAdministratorAccess,
} from '../../domain/policies/user-security.policy.js';
import { EmailAlreadyExistsError } from '../../domain/errors/auth.errors.js';
import {
  AccountChangedError,
  AdminRequiredError,
  LastAdminError,
  UserNotFoundError,
} from '../../domain/errors/users.errors.js';
import type {
  AdminUserChange,
  CredentialSnapshot,
  UserListQuery,
  UserLock,
  UserRepository,
  UserStore,
} from '../../application/ports/user.repository.js';
import type {
  UserProfileDetails,
  UserProfileRecord,
} from '../../application/users/user-profile.record.js';
import { revokeUserCredentials } from './user-credentials.js';
import type { UpdateProfileInput } from '../../application/users/update-profile.input.js';

class PrismaUserStore implements UserStore {
  constructor(private readonly db: Prisma.TransactionClient) {}

  async findById(id: string): Promise<User | null> {
    const user = await this.db.user.findFirst({ where: { id, deletedAt: null } });
    return user ? toDomainUser(user) : null;
  }

  async findByEmail(emailNormalized: string): Promise<User | null> {
    const user = await this.db.user.findFirst({
      where: { emailNormalized, deletedAt: null },
    });
    return user ? toDomainUser(user) : null;
  }

  async findProfileById(id: string): Promise<UserProfileRecord | null> {
    const user = await this.db.user.findFirst({
      where: { id, deletedAt: null },
      include: { profile: true },
    });
    return user ? toProfileRecord(user) : null;
  }

  countActiveAdministrators(): Promise<number> {
    return this.db.user.count({
      where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
    });
  }

  async save(user: User, expectedAuthVersion: number): Promise<void> {
    let count: number;
    try {
      ({ count } = await this.db.user.updateMany({
        where: { id: user.id, authVersion: expectedAuthVersion, deletedAt: null },
        data: {
          fullName: user.fullName,
          emailNormalized: user.emailNormalized,
          passwordHash: user.passwordHash,
          phoneNumber: user.phoneNumber,
          status: user.status,
          role: user.role,
          emailVerifiedAt: user.emailVerifiedAt,
          authVersion: user.authVersion,
          deletedAt: user.deletedAt,
          updatedAt: user.updatedAt,
        },
      }));
    } catch (error) {
      if (isUniqueConstraintError(error)) throw new EmailAlreadyExistsError();
      throw error;
    }
    if (count !== 1) throw new AccountChangedError();
  }

  async saveAvatar(userId: string, avatarUrl: string | null): Promise<void> {
    await this.db.userProfile.upsert({
      where: { userId },
      create: { userId, avatarUrl },
      update: { avatarUrl },
    });
  }

  async retainSession(input: {
    sessionId: string;
    userId: string;
    expectedAuthVersion: number;
    nextAuthVersion: number;
    now: Date;
  }): Promise<boolean> {
    const { count } = await this.db.authSession.updateMany({
      where: {
        id: input.sessionId,
        userId: input.userId,
        authVersion: input.expectedAuthVersion,
        revokedAt: null,
        expiresAt: { gt: input.now },
      },
      data: { authVersion: input.nextAuthVersion },
    });
    return count === 1;
  }

  revokeCredentials(
    userId: string,
    now: Date,
    preserveSessionId?: string,
  ): Promise<void> {
    return revokeUserCredentials(this.db, userId, now, preserveSessionId);
  }
}

type UserWithProfile = Prisma.UserGetPayload<{ include: { profile: true } }>;

@Injectable()
export class PrismaUserRepository implements UserRepository {
  constructor(private readonly prisma: PrismaService) {}

  async transaction<T>(lock: UserLock, work: (store: UserStore) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      if ('userId' in lock) await this.lockUser(tx, lock.userId);
      else
        await tx.$executeRaw`
          UPDATE "User" SET "authVersion" = "authVersion"
          WHERE "emailNormalized" = ${lock.emailNormalized}
            AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
        `;
      return work(new PrismaUserStore(tx));
    });
  }

  async findById(id: string): Promise<User | null> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
    });
    return user ? toDomainUser(user) : null;
  }

  async findByEmail(emailNormalized: string): Promise<User | null> {
    const user = await this.prisma.user.findFirst({
      where: { emailNormalized, deletedAt: null },
    });
    return user ? toDomainUser(user) : null;
  }

  async findProfileById(id: string): Promise<UserProfileRecord | null> {
    const user = await this.prisma.user.findFirst({
      where: { id, deletedAt: null },
      include: { profile: true },
    });
    return user ? toProfileRecord(user) : null;
  }

  async create(user: User, profile: UserProfileDetails): Promise<UserProfileRecord> {
    try {
      const created = await this.prisma.user.create({
        data: {
          id: user.id,
          fullName: user.fullName,
          emailNormalized: user.emailNormalized,
          passwordHash: user.passwordHash,
          phoneNumber: user.phoneNumber,
          status: user.status,
          role: user.role,
          emailVerifiedAt: user.emailVerifiedAt,
          authVersion: user.authVersion,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          deletedAt: user.deletedAt,
          profile: { create: { avatarUrl: profile.avatarUrl } },
        },
        include: { profile: true },
      });
      return toProfileRecord(created);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new EmailAlreadyExistsError();
      }
      throw error;
    }
  }

  async updateProfile(id: string, changes: UpdateProfileInput): Promise<UserProfileRecord | null> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, id);
      const persisted = await tx.user.findFirst({
        where: { id, status: 'ACTIVE', deletedAt: null },
      });
      if (!persisted) return null;
      const fullName =
        changes.fullName === undefined ? persisted.fullName : changes.fullName;
      const phoneNumber =
        changes.phoneNumber === undefined
          ? persisted.phoneNumber
          : changes.phoneNumber;
      if (
        fullName !== persisted.fullName ||
        phoneNumber !== persisted.phoneNumber
      ) {
        await tx.user.update({
          where: { id },
          data: {
            fullName,
            phoneNumber,
          },
        });
      }
      if (changes.avatarUrl !== undefined) {
        await tx.userProfile.upsert({
          where: { userId: id },
          create: { userId: id, avatarUrl: changes.avatarUrl },
          update: { avatarUrl: changes.avatarUrl },
        });
      }
      return toProfileRecord(
        await tx.user.findUniqueOrThrow({
          where: { id },
          include: { profile: true },
        }),
      );
    });
  }

  async list(query: UserListQuery): Promise<{ users: UserProfileRecord[]; total: number }> {
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      role: query.role,
      status: query.status,
      ...(query.q
        ? {
            OR: [
              { fullName: { contains: query.q, mode: 'insensitive' } },
              { emailNormalized: { contains: query.q.toLowerCase() } },
            ],
          }
        : {}),
    };
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        include: { profile: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { users: users.map((user) => toProfileRecord(user)), total };
  }

  async changePassword(id: string, change: CredentialSnapshot & { passwordHash: string }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.credentialUser(tx, id, change);
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: this.credentialCondition(id, change),
        data: {
          passwordHash: change.passwordHash,
          authVersion: { increment: 1 },
          updatedAt: now,
        },
      });
      if (updated.count !== 1) throw new AccountChangedError();
      await revokeUserCredentials(tx, id, now);
    });
  }

  async deleteOwnAccount(id: string, snapshot: CredentialSnapshot): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const user = await this.credentialUser(tx, id, snapshot);
      await this.preserveActiveAdmin(tx, user);
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: this.credentialCondition(id, snapshot),
        data: {
          deletedAt: now,
          authVersion: { increment: 1 },
          updatedAt: now,
        },
      });
      if (updated.count !== 1) throw new AccountChangedError();
      await revokeUserCredentials(tx, id, now);
    });
  }

  async adminUpdate(actorId: string, id: string, change: AdminUserChange): Promise<UserProfileRecord> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, id);
      const actor = await tx.user.findFirst({
        where: {
          id: actorId,
          role: 'ADMIN',
          status: 'ACTIVE',
          deletedAt: null,
        },
      });
      if (!isActiveAdministrator(actor)) throw new AdminRequiredError();
      const persisted = await tx.user.findFirst({
        where: { id, deletedAt: null },
        include: { profile: true },
      });
      if (!persisted) throw new UserNotFoundError();
      if (removesAdministratorAccess(change)) {
        await this.preserveActiveAdmin(tx, persisted);
      }
      const changed =
        change.deleted ||
        (change.role !== undefined && change.role !== persisted.role) ||
        (change.status !== undefined && change.status !== persisted.status);
      if (!changed) {
        return toProfileRecord(persisted);
      }
      const now = new Date();
      const updated = await tx.user.updateMany({
        where: { id, authVersion: persisted.authVersion, deletedAt: null },
        data: {
          status: change.status,
          role: change.role,
          deletedAt: change.deleted ? now : undefined,
          authVersion: { increment: 1 },
          updatedAt: now,
        },
      });
      if (updated.count !== 1) throw new AccountChangedError();
      await revokeUserCredentials(tx, id, now);
      return toProfileRecord(
        await tx.user.findUniqueOrThrow({
          where: { id },
          include: { profile: true },
        }),
      );
    });
  }

  private async lockUser(tx: Prisma.TransactionClient, id: string): Promise<void> {
    await tx.$executeRaw`UPDATE "User" SET "authVersion" = "authVersion" WHERE "id" = ${id}`;
  }

  private credentialCondition(id: string, snapshot: CredentialSnapshot) {
    return {
      id,
      status: 'ACTIVE',
      deletedAt: null,
      passwordHash: snapshot.expectedPasswordHash,
      authVersion: snapshot.expectedAuthVersion,
    };
  }

  private async credentialUser(
    tx: Prisma.TransactionClient,
    id: string,
    snapshot: CredentialSnapshot,
  ): Promise<PrismaUser> {
    await this.lockUser(tx, id);
    const persisted = await tx.user.findFirst({
      where: this.credentialCondition(id, snapshot),
    });
    if (!persisted) throw new AccountChangedError();
    return persisted;
  }

  private async preserveActiveAdmin(
    tx: Prisma.TransactionClient,
    user: Pick<PrismaUser, 'status' | 'role' | 'deletedAt'>,
  ): Promise<void> {
    if (!isActiveAdministrator(user)) return;
    const count = await tx.user.count({
      where: { role: 'ADMIN', status: 'ACTIVE', deletedAt: null },
    });
    if (!canRemoveAdministratorAccess(user, count)) throw new LastAdminError();
  }
}

function toProfileRecord(user: UserWithProfile): UserProfileRecord {
  return {
    user: toDomainUser(user),
    avatarUrl: user.profile?.avatarUrl ?? null,
    profileUpdatedAt: user.profile?.updatedAt ?? null,
  };
}

function toDomainUser(user: PrismaUser): User {
  if (user.status !== 'ACTIVE' && user.status !== 'LOCKED') {
    throw new Error(`Unsupported persisted user status: ${user.status}`);
  }
  if (!isUserRole(user.role)) {
    throw new Error(`Unsupported persisted user role: ${user.role}`);
  }
  return {
    id: user.id,
    fullName: user.fullName,
    emailNormalized: user.emailNormalized,
    passwordHash: user.passwordHash,
    phoneNumber: user.phoneNumber,
    status: user.status,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt,
    authVersion: user.authVersion,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    deletedAt: user.deletedAt,
  };
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'P2002'
  );
}
