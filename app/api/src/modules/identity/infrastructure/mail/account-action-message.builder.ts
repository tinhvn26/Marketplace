import type {
  AccountActionMessage,
  AccountActionMessageBuilder,
  AccountActionMessageInput,
} from '../../application/ports/account-action-message-builder.js';

export class PlainTextAccountActionMessageBuilder implements AccountActionMessageBuilder {
  constructor(private readonly publicAppUrl?: string) {}

  build({purpose, token, expiresInMinutes}: AccountActionMessageInput): AccountActionMessage {
    const details = {
      VERIFY_EMAIL: {
        subject: 'Xác minh email Marketplace',
        path: 'verify-email',
        instruction: 'Xác minh địa chỉ email của bạn',
      },
      RESET_PASSWORD: {
        subject: 'Đặt lại mật khẩu Marketplace',
        path: 'reset-password',
        instruction: 'Đặt lại mật khẩu của bạn',
      },
      CHANGE_EMAIL: {
        subject: 'Xác nhận email mới cho Marketplace',
        path: 'change-email',
        instruction: 'Xác nhận địa chỉ email mới của bạn',
      },
    }[purpose];
    const destination =
      purpose === 'RESET_PASSWORD'
        ? `OTP: ${token}\nNhập mã gồm 6 chữ số này trong Marketplace để đặt mật khẩu mới.`
        : this.publicAppUrl
          ? `${this.publicAppUrl.replace(/\/+$/, '')}/${details.path}?token=${encodeURIComponent(token)}`
          : `Mã xác nhận: ${token}`;
    const lifetime =
      expiresInMinutes === 24 * 60 ? '24 giờ' : `${expiresInMinutes} phút`;

    return {
      subject: details.subject,
      text: `${details.instruction}:\n${destination}\n\nYêu cầu này hết hạn sau ${lifetime}. Nếu bạn không gửi yêu cầu này, hãy bỏ qua email.`,
    };
  }

  emailChangeNotice(): AccountActionMessage {
    return {
      subject: 'Có yêu cầu đổi email tài khoản Marketplace',
      text: 'Có người vừa yêu cầu đổi email của tài khoản Marketplace này sang một địa chỉ khác. Email chỉ đổi sau khi địa chỉ mới xác nhận.\n\nNếu đó là bạn, bạn không cần làm gì với email này.\n\nNếu không phải bạn, hãy đăng nhập và đổi mật khẩu ngay: việc đó huỷ luôn yêu cầu này. Nếu bạn không đăng nhập được nữa, hãy báo cho quản trị viên Marketplace.',
    };
  }
}
