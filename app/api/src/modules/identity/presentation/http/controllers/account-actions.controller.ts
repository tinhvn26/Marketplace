import {
  Body,
  Controller,
  HttpCode,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { AccountActionsService } from '../../../application/account-actions/account-actions.service.js';
import {
  AccountActionTokenRequest,
  AccountEmailRequest,
  ChangeEmailRequest,
  ResetPasswordRequest,
} from '../dto/account-actions/account-action.request.js';
import { CurrentUserId } from '../decorators/current-user-id.decorator.js';
import { AccessTokenGuard } from '../guards/access-token.guard.js';
import { AccountActionsExceptionFilter } from '../filters/account-actions-exception.filter.js';
import { Throttle } from '@nestjs/throttler';

const ACCEPTED_MESSAGE =
  'Nếu tài khoản hợp lệ, một email hướng dẫn sẽ được gửi tới bạn';

@Controller()
@Throttle({ default: { limit: 5, ttl: 15 * 60_000 } })
@UseFilters(AccountActionsExceptionFilter)
export class AccountActionsController {
  constructor(private readonly actions: AccountActionsService) {}

  @Post('auth/forgot-password')
  @HttpCode(202)
  async forgotPassword(
    @Body() body: AccountEmailRequest,
  ): Promise<{ message: string }> {
    await this.actions.requestPasswordReset(body.email);
    return { message: ACCEPTED_MESSAGE };
  }

  @Post('auth/reset-password')
  @HttpCode(204)
  async resetPassword(@Body() body: ResetPasswordRequest): Promise<void> {
    await this.actions.resetPassword(body.email, body.otp, body.newPassword);
  }

  @Post('auth/verification/request')
  @HttpCode(202)
  async requestVerification(
    @Body() body: AccountEmailRequest,
  ): Promise<{ message: string }> {
    await this.actions.requestVerification(body.email);
    return { message: ACCEPTED_MESSAGE };
  }

  @Post('auth/verification/confirm')
  @HttpCode(204)
  async verifyEmail(@Body() body: AccountActionTokenRequest): Promise<void> {
    await this.actions.verifyEmail(body.token);
  }

  @Post('user/me/change-email')
  @UseGuards(AccessTokenGuard)
  @HttpCode(202)
  async requestEmailChange(
    @CurrentUserId() userId: string,
    @Body() body: ChangeEmailRequest,
  ): Promise<{ message: string }> {
    await this.actions.requestEmailChange(
      userId,
      body.newEmail,
      body.currentPassword,
    );
    return {
      message:
        'Đã gửi link xác nhận tới email mới. Email chỉ đổi sau khi bạn bấm link đó',
    };
  }

  @Post('auth/email-change/confirm')
  @HttpCode(204)
  async confirmEmailChange(
    @Body() body: AccountActionTokenRequest,
  ): Promise<void> {
    await this.actions.confirmEmailChange(body.token);
  }
}
