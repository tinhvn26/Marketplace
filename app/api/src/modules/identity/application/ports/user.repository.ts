import type { CredentialSnapshot, User } from '../../domain/entities/user.js';
import type { UserRole } from '../../domain/types/user-role.type.js';
import type { UserStatus } from '../../domain/types/user-status.type.js';
import type { UpdateProfileInput } from '../users/update-profile.input.js';
import type { UserProfileDetails, UserProfileRecord } from '../users/user-profile.record.js';

export const USER_REPOSITORY = Symbol('USER_REPOSITORY');

export interface UserListQuery {
  page: number;
  limit: number;
  q?: string;
  role?: UserRole;
  status?: UserStatus;
}

export type { CredentialSnapshot };

export type AdminUserChange =
  | { status: UserStatus; role?: never; deleted?: never }
  | { role: UserRole; status?: never; deleted?: never }
  | { deleted: true; status?: never; role?: never };

export type UserLock = { userId: string } | { emailNormalized: string };

export interface UserStore {
  findById(id: string): Promise<User | null>;
  findByEmail(emailNormalized: string): Promise<User | null>;
  findProfileById(id: string): Promise<UserProfileRecord | null>;
  countActiveAdministrators(): Promise<number>;
  save(user: User, expectedAuthVersion: number): Promise<void>;
  saveAvatar(userId: string, avatarUrl: string | null): Promise<void>;
  retainSession(input: {sessionId: string; userId: string; expectedAuthVersion: number; nextAuthVersion: number; now: Date;}): Promise<boolean>;
  revokeCredentials(userId: string, now: Date, preserveSessionId?: string): Promise<void>;
}

export interface UserTransactions {
  transaction<T>(lock: UserLock, work: (store: UserStore) => Promise<T>): Promise<T>;
}

export interface UserReader {
  findById(id: string): Promise<User | null>;
  findByEmail(emailNormalized: string): Promise<User | null>;
}

export interface AuthUserRepository extends Pick<UserReader, 'findByEmail'> {
  create(user: User, profile: UserProfileDetails): Promise<UserProfileRecord>;
}

export interface UserProfileReader {
  findProfileById(id: string): Promise<UserProfileRecord | null>;
}

export interface UserProfileRepository extends UserReader, UserProfileReader, UserTransactions {
  updateProfile(id: string, changes: UpdateProfileInput): Promise<UserProfileRecord | null>;
  changePassword(id: string, change: CredentialSnapshot & { passwordHash: string }): Promise<void>;
  deleteOwnAccount(id: string, snapshot: CredentialSnapshot): Promise<void>;
}

export interface AdminUserRepository extends UserProfileReader, UserTransactions {
  list(query: UserListQuery): Promise<{ users: UserProfileRecord[]; total: number }>;
  adminUpdate(actorId: string, id: string, change: AdminUserChange): Promise<UserProfileRecord>;
}

export interface UserRepository extends UserReader, AuthUserRepository, UserProfileRepository, AdminUserRepository {}
