import { config } from '../config/env.config.js';
import { escapeHtml } from '../utils/html.util.js';
import {
  getBcp47Locale,
  getMailTemplate,
  interpolateTemplate,
  isRtlLanguage,
  normalizeSupportedLanguage,
} from '../utils/i18n.util.js';
import { transporter } from '../config/mail.config.js';

interface CanvasPurchaseReceiptEmailParams {
  amountFormatted: string;
  canvasName: string;
  canvasType?: 'logo' | 'place' | 'secret';
  canvasUrl: string;
  currency: string;
  designsUrl: string;
  height: number;
  language?: string;
  paymentReference: string;
  pixelCount: number;
  placementTitle: string | null;
  toEmail: string;
  username: string;
  width: number;
  x: number;
  y: number;
}

interface SubscriptionConfirmationEmailParams {
  amountFormatted: string;
  billingPeriod: string;
  billingType: 'one_time' | 'recurring';
  billingUrl: string;
  currency: string;
  isRenewal?: boolean;
  language?: string;
  paymentReference: string;
  periodEnd: Date | string | null;
  planName: string;
  toEmail: string;
  username: string;
}

interface SubscriptionPaymentFailedEmailParams {
  billingUrl: string;
  language?: string;
  toEmail: string;
  username: string;
}

function renderMailPlainText(
  lang: string,
  key: string,
  params?: Record<string, string | number>
): string {
  return interpolateTemplate(getMailTemplate(lang, key), params);
}

function renderMailHtmlText(
  lang: string,
  key: string,
  htmlParams?: Record<string, string | number>
): string {
  return interpolateTemplate(escapeHtml(getMailTemplate(lang, key)), htmlParams);
}

function sanitizeMailHttpUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

function formatEmailBillingPeriodLabel(
  billingType: 'one_time' | 'recurring',
  billingPeriod: string,
  lang: string
): string {
  if (billingType === 'recurring') {
    return renderMailPlainText(
      lang,
      billingPeriod === 'yearly' ? 'billing_yearly_recurring' : 'billing_monthly_recurring'
    );
  }
  if (billingPeriod === '12_months') return renderMailPlainText(lang, 'billing_12_months_pass');
  if (billingPeriod === '6_months') return renderMailPlainText(lang, 'billing_6_months_pass');
  return renderMailPlainText(lang, 'billing_1_month_pass');
}

function formatEmailDate(value: Date | string | null, lang: string): string {
  const naLabel = renderMailPlainText(lang, 'date_na');
  if (!value) return naLabel;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return naLabel;
  return date.toLocaleDateString(getBcp47Locale(lang), {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

async function sendVerificationCodeEmail(
  toEmail: string,
  username: string,
  code: string,
  language?: string
): Promise<void> {
  const safeLang = normalizeSupportedLanguage(language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const safeUsername = escapeHtml(username);
  const safeCode = escapeHtml(code);
  const subject = renderMailPlainText(safeLang, 'verify_subject', { code });
  const titleHtml = renderMailHtmlText(safeLang, 'verify_title', { username: safeUsername });
  const bodyHtml = renderMailHtmlText(safeLang, 'verify_body');
  const ignoreHtml = renderMailHtmlText(safeLang, 'verify_ignore');
  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .code-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #111827; font-family: monospace; margin: 24px 0; direction: ltr; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${titleHtml}</h1>
    <p class="subtitle">${bodyHtml}</p>
    <div class="code-box">${safeCode}</div>
    <p class="subtitle">${ignoreHtml}</p>
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text: renderMailPlainText(safeLang, 'verify_text', { code, username }),
    to: toEmail,
  });
}

async function sendPasswordResetEmail(
  toEmail: string,
  resetUrl: string,
  language?: string
): Promise<void> {
  const safeLang = normalizeSupportedLanguage(language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const safeResetUrl = escapeHtml(resetUrl);
  const subject = renderMailPlainText(safeLang, 'reset_subject');
  const titleHtml = renderMailHtmlText(safeLang, 'reset_title');
  const bodyHtml = renderMailHtmlText(safeLang, 'reset_body');
  const ctaHtml = renderMailHtmlText(safeLang, 'reset_cta');
  const footerNoteHtml = renderMailHtmlText(safeLang, 'reset_footer_note');
  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .btn { display: inline-block; background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-weight: 600; font-size: 14px; text-align: center; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${titleHtml}</h1>
    <p class="subtitle">${bodyHtml}</p>
    <div style="text-align: center; margin: 28px 0;">
      <a href="${safeResetUrl}" class="btn">${ctaHtml}</a>
    </div>
    <p class="subtitle">${footerNoteHtml}</p>
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text: renderMailPlainText(safeLang, 'reset_text', { url: resetUrl }),
    to: toEmail,
  });
}

async function sendEmailChangeCodeEmail(
  toEmail: string,
  code: string,
  language?: string
): Promise<void> {
  const safeLang = normalizeSupportedLanguage(language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const safeCode = escapeHtml(code);
  const subject = renderMailPlainText(safeLang, 'email_change_subject', { code });
  const titleHtml = renderMailHtmlText(safeLang, 'email_change_title');
  const bodyHtml = renderMailHtmlText(safeLang, 'email_change_body');
  const warningHtml = renderMailHtmlText(safeLang, 'email_change_warning');
  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .code-box { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 6px; color: #111827; font-family: monospace; margin: 24px 0; direction: ltr; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${titleHtml}</h1>
    <p class="subtitle">${bodyHtml}</p>
    <div class="code-box">${safeCode}</div>
    <p class="subtitle">${warningHtml}</p>
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text: renderMailPlainText(safeLang, 'email_change_text', { code }),
    to: toEmail,
  });
}

async function sendCanvasPurchaseReceiptEmail(
  params: CanvasPurchaseReceiptEmailParams
): Promise<void> {
  if (!config.smtp.host || !config.smtp.user || !params.toEmail) {
    return;
  }

  const safeLang = normalizeSupportedLanguage(params.language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const bcp47 = getBcp47Locale(safeLang);
  const isSecret = params.canvasType === 'secret';
  const rawUsername = params.username || renderMailPlainText(safeLang, 'default_customer');
  const rawCanvasName = params.canvasName || renderMailPlainText(safeLang, 'default_canvas');
  const safeUsername = escapeHtml(rawUsername);
  const safeCanvasName = escapeHtml(rawCanvasName);
  const displayTitle = params.placementTitle
    ? params.placementTitle
    : renderMailPlainText(safeLang, isSecret ? 'secret_message_title' : 'untitled_design');
  const safeTitle = escapeHtml(displayTitle);
  const safeCurrency = escapeHtml((params.currency || 'USD').toUpperCase());
  const safeAmount = escapeHtml(params.amountFormatted || '0.00');
  const safeReference = escapeHtml(params.paymentReference || '');
  const safeCanvasUrl = escapeHtml(sanitizeMailHttpUrl(params.canvasUrl));
  const safeDesignsUrl = escapeHtml(sanitizeMailHttpUrl(params.designsUrl));
  const dimensionsText = `${params.width} x ${params.height} px`;
  const positionText = `(${params.x}, ${params.y})`;
  const pixelsText = Number(params.pixelCount || 0).toLocaleString(bcp47);

  const introHtml = renderMailHtmlText(
    safeLang,
    isSecret ? 'purchase_intro_secret' : 'purchase_intro_logo',
    { canvasName: `<strong>${safeCanvasName}</strong>` }
  );
  const titleHtml = renderMailHtmlText(safeLang, 'purchase_title', { username: safeUsername });
  const itemLabelHtml = renderMailHtmlText(
    safeLang,
    isSecret ? 'purchase_label_secret' : 'purchase_label_design'
  );
  const canvasLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_canvas');
  const positionLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_position');
  const dimensionsLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_dimensions');
  const pixelsLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_pixels');
  const totalLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_total');
  const referenceLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_reference');
  const ctaCanvasHtml = renderMailHtmlText(safeLang, 'purchase_cta_canvas');
  const ctaPublicationsHtml = renderMailHtmlText(safeLang, 'purchase_cta_publications');

  const subject = renderMailPlainText(safeLang, 'purchase_subject', {
    canvasName: rawCanvasName,
    item: isSecret ? renderMailPlainText(safeLang, 'purchase_label_secret') : displayTitle,
  });

  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 10px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 20px; }
    .summary { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0; }
    .row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; border-bottom: 1px solid #e5e7eb; }
    .row:last-child { border-bottom: none; }
    .label { color: #6b7280; }
    .value { color: #111827; font-weight: 600; text-align: end; }
    .actions { text-align: center; margin: 24px 0 8px; }
    .btn { display: inline-block; background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 14px; margin: 4px; }
    .btn-secondary { display: inline-block; background-color: #ffffff; color: #111827 !important; border: 1px solid #d1d5db; text-decoration: none; padding: 11px 22px; border-radius: 10px; font-weight: 600; font-size: 14px; margin: 4px; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${titleHtml}</h1>
    <p class="subtitle">${introHtml}</p>
    <div class="summary">
      <div class="row"><span class="label">${canvasLabelHtml}</span><span class="value">${safeCanvasName}</span></div>
      <div class="row"><span class="label">${itemLabelHtml}</span><span class="value">${safeTitle}</span></div>
      <div class="row"><span class="label">${positionLabelHtml}</span><span class="value">${escapeHtml(positionText)}</span></div>
      ${isSecret ? '' : `<div class="row"><span class="label">${dimensionsLabelHtml}</span><span class="value">${escapeHtml(dimensionsText)}</span></div>`}
      <div class="row"><span class="label">${pixelsLabelHtml}</span><span class="value">${escapeHtml(pixelsText)}</span></div>
      <div class="row"><span class="label">${totalLabelHtml}</span><span class="value">$${safeAmount} ${safeCurrency}</span></div>
      <div class="row"><span class="label">${referenceLabelHtml}</span><span class="value">${safeReference}</span></div>
    </div>
    ${safeCanvasUrl || safeDesignsUrl ? `
    <div class="actions">
      ${safeCanvasUrl ? `<a href="${safeCanvasUrl}" class="btn">${ctaCanvasHtml}</a>` : ''}
      ${safeDesignsUrl ? `<a href="${safeDesignsUrl}" class="btn-secondary">${ctaPublicationsHtml}</a>` : ''}
    </div>` : ''}
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  const text = isSecret
    ? renderMailPlainText(safeLang, 'purchase_text_secret', {
        amount: params.amountFormatted || '0.00',
        canvasName: rawCanvasName,
        currency: (params.currency || 'USD').toUpperCase(),
        pixels: pixelsText,
        position: positionText,
        reference: params.paymentReference || '',
        username: rawUsername,
      })
    : renderMailPlainText(safeLang, 'purchase_text', {
        amount: params.amountFormatted || '0.00',
        canvasName: rawCanvasName,
        currency: (params.currency || 'USD').toUpperCase(),
        dimensions: dimensionsText,
        pixels: pixelsText,
        position: positionText,
        reference: params.paymentReference || '',
        title: displayTitle,
        username: rawUsername,
      });

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text,
    to: params.toEmail,
  });
}

async function sendSubscriptionConfirmationEmail(
  params: SubscriptionConfirmationEmailParams
): Promise<void> {
  if (!config.smtp.host || !config.smtp.user || !params.toEmail) {
    return;
  }

  const safeLang = normalizeSupportedLanguage(params.language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const rawUsername = params.username || renderMailPlainText(safeLang, 'default_customer');
  const rawPlanName = params.planName || 'SpriteBoard Pro';
  const safeUsername = escapeHtml(rawUsername);
  const safePlanName = escapeHtml(rawPlanName);
  const safeCurrency = escapeHtml((params.currency || 'USD').toUpperCase());
  const safeAmount = escapeHtml(params.amountFormatted || '0.00');
  const safeReference = escapeHtml(params.paymentReference || '');
  const safeBillingUrl = escapeHtml(sanitizeMailHttpUrl(params.billingUrl));
  const billingLabel = formatEmailBillingPeriodLabel(params.billingType, params.billingPeriod, safeLang);
  const validUntil = formatEmailDate(params.periodEnd, safeLang);

  const headingPlain = renderMailPlainText(
    safeLang,
    params.isRenewal ? 'sub_renewal_title' : 'sub_active_title'
  );
  const headingHtml = renderMailHtmlText(
    safeLang,
    params.isRenewal ? 'sub_renewal_title' : 'sub_active_title'
  );
  const subtitleHtml = renderMailHtmlText(
    safeLang,
    params.isRenewal ? 'sub_renewal_subtitle' : 'sub_active_subtitle',
    { planName: safePlanName, username: safeUsername }
  );
  const subject = renderMailPlainText(
    safeLang,
    params.isRenewal ? 'sub_renewal_subject' : 'sub_active_subject',
    { planName: rawPlanName }
  );

  const planLabelHtml = renderMailHtmlText(safeLang, 'sub_label_plan');
  const billingLabelHtml = renderMailHtmlText(safeLang, 'sub_label_billing');
  const activeUntilLabelHtml = renderMailHtmlText(safeLang, 'sub_label_active_until');
  const totalLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_total');
  const referenceLabelHtml = renderMailHtmlText(safeLang, 'purchase_label_reference');
  const ctaManageHtml = renderMailHtmlText(safeLang, 'sub_cta_manage');

  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 520px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 10px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 20px; }
    .summary { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 20px 0; }
    .row { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; font-size: 13px; border-bottom: 1px solid #e5e7eb; }
    .row:last-child { border-bottom: none; }
    .label { color: #6b7280; }
    .value { color: #111827; font-weight: 600; text-align: end; }
    .actions { text-align: center; margin: 24px 0 8px; }
    .btn { display: inline-block; background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: 600; font-size: 14px; margin: 4px; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${headingHtml}</h1>
    <p class="subtitle">${subtitleHtml}</p>
    <div class="summary">
      <div class="row"><span class="label">${planLabelHtml}</span><span class="value">${safePlanName}</span></div>
      <div class="row"><span class="label">${billingLabelHtml}</span><span class="value">${escapeHtml(billingLabel)}</span></div>
      <div class="row"><span class="label">${activeUntilLabelHtml}</span><span class="value">${escapeHtml(validUntil)}</span></div>
      <div class="row"><span class="label">${totalLabelHtml}</span><span class="value">$${safeAmount} ${safeCurrency}</span></div>
      ${safeReference ? `<div class="row"><span class="label">${referenceLabelHtml}</span><span class="value">${safeReference}</span></div>` : ''}
    </div>
    ${safeBillingUrl ? `
    <div class="actions">
      <a href="${safeBillingUrl}" class="btn">${ctaManageHtml}</a>
    </div>` : ''}
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text: renderMailPlainText(safeLang, 'sub_text', {
      amount: params.amountFormatted || '0.00',
      billing: billingLabel,
      currency: (params.currency || 'USD').toUpperCase(),
      heading: headingPlain,
      planName: rawPlanName,
      reference: params.paymentReference || '',
      validUntil,
    }),
    to: params.toEmail,
  });
}

async function sendSubscriptionPaymentFailedEmail(
  params: SubscriptionPaymentFailedEmailParams
): Promise<void> {
  if (!config.smtp.host || !config.smtp.user || !params.toEmail) {
    return;
  }

  const safeLang = normalizeSupportedLanguage(params.language, 'es');
  const dir = isRtlLanguage(safeLang) ? 'rtl' : 'ltr';
  const rawUsername = params.username || renderMailPlainText(safeLang, 'default_customer');
  const safeUsername = escapeHtml(rawUsername);
  const cleanBillingUrl = sanitizeMailHttpUrl(params.billingUrl);
  const safeBillingUrl = escapeHtml(cleanBillingUrl);
  const subject = renderMailPlainText(safeLang, 'sub_failed_subject');
  const titleHtml = renderMailHtmlText(safeLang, 'sub_failed_title');
  const bodyHtml = renderMailHtmlText(safeLang, 'sub_failed_body', { username: safeUsername });
  const ctaHtml = renderMailHtmlText(safeLang, 'sub_failed_cta');
  const billingSuffix = cleanBillingUrl ? `: ${cleanBillingUrl}` : '.';

  const html = `
<!DOCTYPE html>
<html lang="${escapeHtml(safeLang)}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background-color: #f4f4f5; margin: 0; padding: 24px; color: #111827; }
    .card { background: #ffffff; max-width: 480px; margin: 0 auto; border-radius: 16px; border: 1px solid #e2e8f0; padding: 32px; box-sizing: border-box; }
    .title { font-size: 22px; font-weight: 700; margin: 0 0 12px; color: #111827; }
    .subtitle { font-size: 14px; color: #4b5563; line-height: 1.5; margin: 0 0 24px; }
    .btn { display: inline-block; background-color: #000000; color: #ffffff !important; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-weight: 600; font-size: 14px; text-align: center; }
    .footer { font-size: 12px; color: #9ca3af; line-height: 1.4; margin-top: 24px; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <h1 class="title">${titleHtml}</h1>
    <p class="subtitle">${bodyHtml}</p>
    ${safeBillingUrl ? `
    <div style="text-align: center; margin: 28px 0;">
      <a href="${safeBillingUrl}" class="btn">${ctaHtml}</a>
    </div>` : ''}
    <div class="footer">SpriteBoard &copy; ${new Date().getFullYear()}</div>
  </div>
</body>
</html>
  `.trim();

  await transporter.sendMail({
    from: config.smtp.from,
    html,
    subject,
    text: renderMailPlainText(safeLang, 'sub_failed_text', {
      billingSuffix,
      username: rawUsername,
    }),
    to: toEmailOrEmpty(params.toEmail),
  });
}

function toEmailOrEmpty(email: string): string {
  return String(email || '').trim();
}

export {
  sendCanvasPurchaseReceiptEmail,
  sendEmailChangeCodeEmail,
  sendPasswordResetEmail,
  sendSubscriptionConfirmationEmail,
  sendSubscriptionPaymentFailedEmail,
  sendVerificationCodeEmail,
};

export type {
  CanvasPurchaseReceiptEmailParams,
  SubscriptionConfirmationEmailParams,
  SubscriptionPaymentFailedEmailParams,
};
