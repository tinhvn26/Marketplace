import { describe, expect, it } from 'vitest';
import { PlainTextAccountActionMessageBuilder } from './account-action-message.builder.js';

describe('PlainTextAccountActionMessageBuilder', () => {
  it('preserves leading zeros in an OTP and renders the reset instructions without a frontend link', () => {
    const builder = new PlainTextAccountActionMessageBuilder(
      'https://marketplace.example/',
    );

    const message = builder.build({
      purpose: 'RESET_PASSWORD',
      token: '012345',
      expiresInMinutes: 15,
    });

    expect(message).toEqual({
      subject: 'Đặt lại mật khẩu Marketplace',
      text: 'Đặt lại mật khẩu của bạn:\nOTP: 012345\nNhập mã gồm 6 chữ số này trong Marketplace để đặt mật khẩu mới.\n\nYêu cầu này hết hạn sau 15 phút. Nếu bạn không gửi yêu cầu này, hãy bỏ qua email.',
    });
  });

  it.each([
    {
      purpose: 'VERIFY_EMAIL' as const,
      path: 'verify-email',
      subject: 'Xác minh email Marketplace',
      expiresInMinutes: 1440,
      lifetime: '24 giờ',
    },
    {
      purpose: 'CHANGE_EMAIL' as const,
      path: 'change-email',
      subject: 'Xác nhận email mới cho Marketplace',
      expiresInMinutes: 15,
      lifetime: '15 phút',
    },
  ])('renders the $purpose link at the configured frontend path', (input) => {
    const builder = new PlainTextAccountActionMessageBuilder(
      'https://marketplace.example/app///',
    );
    const message = builder.build({
      purpose: input.purpose,
      token: 'token+/=?',
      expiresInMinutes: input.expiresInMinutes,
    });

    expect(message.subject).toBe(input.subject);
    expect(message.text).toContain(
      `https://marketplace.example/app/${input.path}?token=token%2B%2F%3D%3F`,
    );
    expect(message.text).toContain(`hết hạn sau ${input.lifetime}.`);
    expect(message.text).not.toContain('Mã xác nhận:');
  });

  it.each(['VERIFY_EMAIL', 'CHANGE_EMAIL'] as const)(
    'renders a direct confirmation token for %s when no frontend URL is configured',
    (purpose) => {
      const builder = new PlainTextAccountActionMessageBuilder();
      const token = 'confirmation-token';
      const message = builder.build({ purpose, token, expiresInMinutes: 15 });

      expect(message.text).toContain(`Mã xác nhận: ${token}`);
      expect(message.text).not.toContain('?token=');
    },
  );

  it('tells the old address what to do about an email change it did not ask for', () => {
    const { text } = new PlainTextAccountActionMessageBuilder(
      'https://marketplace.example',
    ).emailChangeNotice();
    expect(text).toContain('đổi mật khẩu ngay');
    // A link here would teach people to trust the ones in phishing mail.
    expect(text).not.toContain('http');
  });
});
