import { InvalidFullNameError } from '../../domain/errors/auth.errors.js';
import {
  EmptyProfileUpdateError,
  IncorrectPasswordError,
  InvalidAccountInputError,
  UserUnavailableError,
} from '../../domain/errors/users.errors.js';
import type { PasswordHasher } from '../ports/password-hasher.js';
import type { UserProfileRepository } from '../ports/user.repository.js';
import { isUserActive } from '../../domain/entities/user.js';
import {
  isValidCurrentPassword,
  isValidFullName,
  isValidPassword,
  isValidPhoneNumber,
} from '../../domain/policies/user-input.policy.js';
import { isValidAvatarUrl } from '../../domain/policies/profile-input.policy.js';
import type { UpdateProfileInput } from './update-profile.input.js';
import {
  toUserProfileResult,
  type UserProfileResult,
} from './user-profile.result.js';

export class UsersService {
  constructor(
    private readonly userRepository: UserProfileRepository,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  async getProfile(userId: string): Promise<UserProfileResult> {
    const profile = await this.userRepository.findProfileById(userId);

    if (!profile || !isUserActive(profile.user)) {
      throw new UserUnavailableError();
    }

    return toUserProfileResult(profile);
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserProfileResult> {
    if (
      input.fullName === undefined &&
      input.phoneNumber === undefined &&
      input.avatarUrl === undefined
    ) {
      throw new EmptyProfileUpdateError();
    }

    const changes: UpdateProfileInput = {};

    if (input.fullName !== undefined) {
      if (!isValidFullName(input.fullName)) {
        throw new InvalidFullNameError();
      }
      changes.fullName = input.fullName.trim();
    }

    if (input.avatarUrl !== undefined) {
      if (!isValidAvatarUrl(input.avatarUrl)) {
        throw new InvalidAccountInputError('URL ảnh đại diện phải là URL HTTP hoặc HTTPS');
      }
      changes.avatarUrl = input.avatarUrl;
    }
    if (input.phoneNumber !== undefined) {
      if (!isValidPhoneNumber(input.phoneNumber)) {
        throw new InvalidAccountInputError('Số điện thoại phải có từ 7 đến 15 chữ số, có thể bắt đầu bằng +');
      }
      changes.phoneNumber = input.phoneNumber?.trim() ?? null;
    }

    const user = await this.userRepository.updateProfile(userId, changes);

    if (!user) {
      throw new UserUnavailableError();
    }

    return toUserProfileResult(user);
  }

  async changePassword(userId: string, input: { currentPassword: string; newPassword: string }): Promise<void> {
    if (!isValidPassword(input.newPassword)) {
      throw new InvalidAccountInputError('Mật khẩu mới phải có từ 8 đến 128 ký tự');
    }
    const user = await this.verifyCurrentPassword(userId, input.currentPassword);
    if (input.currentPassword === input.newPassword) {
      throw new InvalidAccountInputError('Mật khẩu mới phải khác mật khẩu hiện tại');
    }
    const passwordHash = await this.passwordHasher.hash(input.newPassword);
    await this.userRepository.changePassword(userId, {
      expectedPasswordHash: user.passwordHash,
      expectedAuthVersion: user.authVersion,
      passwordHash,
    });
  }

  async deleteAccount(userId: string, currentPassword: string): Promise<void> {
    const user = await this.verifyCurrentPassword(userId, currentPassword);
    await this.userRepository.deleteOwnAccount(userId, {
      expectedPasswordHash: user.passwordHash,
      expectedAuthVersion: user.authVersion,
    });
  }

  private async verifyCurrentPassword(userId: string, currentPassword: string) {
    if (!isValidCurrentPassword(currentPassword)) {
      throw new IncorrectPasswordError();
    }
    const user = await this.userRepository.findById(userId);
    if (!user || !isUserActive(user)) {
      throw new UserUnavailableError();
    }
    if (
      !(await this.passwordHasher.verify(currentPassword, user.passwordHash))
    ) {
      throw new IncorrectPasswordError();
    }
    return user;
  }
}
