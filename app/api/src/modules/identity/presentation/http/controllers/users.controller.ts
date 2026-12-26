import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { UsersService } from '../../../application/users/users.service.js';
import { CurrentUserId } from '../decorators/current-user-id.decorator.js';
import { UpdateProfileDto } from '../dto/users/update-profile.request.js';
import { ChangePasswordRequest } from '../dto/users/change-password.request.js';
import { DeleteAccountRequest } from '../dto/users/delete-account.request.js';
import {
  toUserProfileResponse,
  type UserProfileResponse,
} from '../dto/users/user-profile.response.js';
import { UsersExceptionFilter } from '../filters/users-exception.filter.js';
import { AccessTokenGuard } from '../guards/access-token.guard.js';
import { Throttle } from '@nestjs/throttler';

@Controller('user')
@Throttle({ default: { limit: 120, ttl: 60_000 } })
@UseGuards(AccessTokenGuard)
@UseFilters(UsersExceptionFilter)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get('me')
  async getProfile(
    @CurrentUserId() userId: string,
  ): Promise<UserProfileResponse> {
    return toUserProfileResponse(await this.usersService.getProfile(userId));
  }

  @Patch('me')
  async updateProfile(
    @CurrentUserId() userId: string,
    @Body() request: UpdateProfileDto,
  ): Promise<UserProfileResponse> {
    const result = await this.usersService.updateProfile(userId, {
      fullName: request.fullName,
      phoneNumber: request.phoneNumber,
      avatarUrl: request.avatarUrl,
    });

    return toUserProfileResponse(result);
  }

  @Post('me/change-password')
  @Throttle({ default: { limit: 10 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  async changePassword(
    @CurrentUserId() userId: string,
    @Body() request: ChangePasswordRequest,
  ): Promise<void> {
    await this.usersService.changePassword(userId, {
      currentPassword: request.currentPassword,
      newPassword: request.newPassword,
    });
  }

  @Delete('me')
  @Throttle({ default: { limit: 10 } })
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteAccount(
    @CurrentUserId() userId: string,
    @Body() request: DeleteAccountRequest,
  ): Promise<void> {
    await this.usersService.deleteAccount(userId, request.currentPassword);
  }
}
