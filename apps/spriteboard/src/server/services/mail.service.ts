import {
  buildEmailChangeCodeContent,
  buildPasswordResetEmailContent,
  buildVerificationEmailContent,
} from '../utils/mail-i18n.util.js';
import { config } from '../config/env.config.js';
import { transporter } from '../config/mail.config.js';

async function sendVerificationCodeEmail(
  toEmail: string,
  username: string,
  code: string,
  lang = 'es',
  expiresMinutes = 10
): Promise<void> {
  const { html, subject, text } = buildVerificationEmailContent(lang, {
    code,
    expiresMinutes,
    username,
  });

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text,
    to: toEmail,
  });
}

async function sendPasswordResetEmail(
  toEmail: string,
  resetUrl: string,
  lang = 'es',
  expiresMinutes = 10
): Promise<void> {
  const { html, subject, text } = buildPasswordResetEmailContent(lang, {
    expiresMinutes,
    resetUrl,
  });

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text,
    to: toEmail,
  });
}

async function sendEmailChangeCodeEmail(
  toEmail: string,
  code: string,
  lang = 'es',
  expiresMinutes = 10
): Promise<void> {
  const { html, subject, text } = buildEmailChangeCodeContent(lang, {
    code,
    expiresMinutes,
  });

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text,
    to: toEmail,
  });
}

export {
  sendEmailChangeCodeEmail,
  sendPasswordResetEmail,
  sendVerificationCodeEmail
};
