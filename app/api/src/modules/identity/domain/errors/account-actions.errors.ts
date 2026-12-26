export class InvalidAccountActionError extends Error {
  readonly code = 'INVALID_ACCOUNT_ACTION';
  constructor() {
    super('Mã hoặc token không hợp lệ hoặc đã hết hạn');
    this.name = 'InvalidAccountActionError';
  }
}

export class IncorrectAccountPasswordError extends Error {
  readonly code = 'INCORRECT_ACCOUNT_PASSWORD';
  constructor() {
    super('Mật khẩu hiện tại không đúng');
    this.name = 'IncorrectAccountPasswordError';
  }
}

export class InvalidEmailChangeError extends Error {
  readonly code = 'INVALID_EMAIL_CHANGE';
  constructor() {
    super('Email mới phải khác email hiện tại');
    this.name = 'InvalidEmailChangeError';
  }
}

export class EmailChangeTooSoonError extends Error {
  readonly code = 'EMAIL_CHANGE_TOO_SOON';
  constructor() {
    super('Bạn vừa yêu cầu đổi email. Hãy đợi 1 phút rồi thử lại');
    this.name = 'EmailChangeTooSoonError';
  }
}

export class InvalidAccountPasswordError extends Error {
  readonly code = 'INVALID_ACCOUNT_PASSWORD';
  constructor() {
    super('Mật khẩu phải có từ 8 đến 128 ký tự');
    this.name = 'InvalidAccountPasswordError';
  }
}
