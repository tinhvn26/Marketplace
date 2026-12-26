import { Catch, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { EmailAlreadyExistsError } from '../../../domain/errors/auth.errors.js';
import { UserUnavailableError } from '../../../domain/errors/users.errors.js';
import {
  EmailChangeTooSoonError,
  IncorrectAccountPasswordError,
  InvalidAccountActionError,
  InvalidAccountPasswordError,
  InvalidEmailChangeError,
} from '../../../domain/errors/account-actions.errors.js';

type AccountActionsError =
  | InvalidAccountActionError
  | IncorrectAccountPasswordError
  | InvalidEmailChangeError
  | EmailChangeTooSoonError
  | InvalidAccountPasswordError
  | UserUnavailableError
  | EmailAlreadyExistsError;

@Catch(
  InvalidAccountActionError,
  IncorrectAccountPasswordError,
  InvalidEmailChangeError,
  EmailChangeTooSoonError,
  InvalidAccountPasswordError,
  UserUnavailableError,
  EmailAlreadyExistsError,
)
export class AccountActionsExceptionFilter implements ExceptionFilter<AccountActionsError> {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: AccountActionsError, host: ArgumentsHost): void {
    const { httpAdapter } = this.adapterHost;
    const response = host.switchToHttp().getResponse();
    let statusCode = HttpStatus.BAD_REQUEST;
    let error = 'Bad Request';
    if (exception instanceof EmailAlreadyExistsError) {
      statusCode = HttpStatus.CONFLICT;
      error = 'Conflict';
    } else if (exception instanceof EmailChangeTooSoonError) {
      statusCode = HttpStatus.TOO_MANY_REQUESTS;
      error = 'Too Many Requests';
      httpAdapter.setHeader(response, 'Retry-After', '60');
    } else if (
      exception instanceof IncorrectAccountPasswordError ||
      exception instanceof UserUnavailableError
    ) {
      statusCode = HttpStatus.UNAUTHORIZED;
      error = 'Unauthorized';
    }
    httpAdapter.reply(
      response,
      {
        statusCode,
        message: exception.message,
        error,
        code: (exception as { code: string }).code,
      },
      statusCode,
    );
  }
}
