import { Catch, HttpStatus } from '@nestjs/common';
import type { ArgumentsHost, ExceptionFilter } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import {
  EmailAlreadyExistsError,
  InvalidCredentialsError,
  InvalidFullNameError,
  InvalidRefreshTokenError,
  InvalidRegistrationInputError,
  TooManyLoginAttemptsError,
} from '../../../domain/errors/auth.errors.js';

type AuthApplicationError =
  | InvalidCredentialsError
  | InvalidRefreshTokenError
  | InvalidFullNameError
  | InvalidRegistrationInputError
  | TooManyLoginAttemptsError
  | EmailAlreadyExistsError;

@Catch(
  InvalidCredentialsError,
  InvalidRefreshTokenError,
  InvalidFullNameError,
  InvalidRegistrationInputError,
  TooManyLoginAttemptsError,
  EmailAlreadyExistsError,
)
export class AuthExceptionFilter implements ExceptionFilter<AuthApplicationError> {
  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: AuthApplicationError, host: ArgumentsHost): void {
    const { httpAdapter } = this.httpAdapterHost;
    const response = host.switchToHttp().getResponse();
    let statusCode = HttpStatus.UNAUTHORIZED;
    let error = 'Unauthorized';

    if (exception instanceof EmailAlreadyExistsError) {
      statusCode = HttpStatus.CONFLICT;
      error = 'Conflict';
    } else if (exception instanceof TooManyLoginAttemptsError) {
      statusCode = HttpStatus.TOO_MANY_REQUESTS;
      error = 'Too Many Requests';
      httpAdapter.setHeader(
        response,
        'Retry-After',
        String(exception.retryAfterSeconds),
      );
    } else if (
      exception instanceof InvalidFullNameError ||
      exception instanceof InvalidRegistrationInputError
    ) {
      statusCode = HttpStatus.BAD_REQUEST;
      error = 'Bad Request';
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
