import { escapeHtml, registerViewCleanup, setupSliderPill } from '../utils/dom.util.js';
import { getApi, postFormApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { mountTurnstileWidget, type TurnstileWidgetHandle } from '../services/turnstile.service.js';
import { toast } from '../services/toast.service.js';

type BankAccountChannel = 'cash_deposit' | 'transfer';
type TicketOrderStatus = 'approved' | 'attention' | 'expired' | 'in_review' | 'unpaid';

interface PublicBankAccount {
  account_number: string | null;
  bank_name: string;
  card_number: string | null;
  channel: BankAccountChannel;
  clabe: string | null;
  holder_name: string | null;
  is_saturated: boolean;
  uuid: string;
}

interface PublicOrderDetail {
  bank_accounts: PublicBankAccount[];
  created_at: string;
  currency: string;
  expires_at: string;
  first_name: string;
  last_name: string;
  payment_channel: BankAccountChannel | null;
  phone: string;
  raffle_cutoff_date: string;
  raffle_end_date: string;
  raffle_name: string;
  raffle_ticket_count: number;
  raffle_uuid: string;
  receipt_mime: string | null;
  receipt_uploaded_at: string | null;
  receipt_url: string | null;
  review_note: string | null;
  selected_bank_account_uuid: string | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_count: number;
  tickets: number[];
  total_amount: number;
  uuid: string;
}

interface OrderApiResponse {
  code?: string;
  error?: string;
  ok?: boolean;
  order?: PublicOrderDetail;
}

const ALLOWED_EXTENSIONS = ['.heic', '.heif', '.jpeg', '.jpg', '.pdf', '.png'];
const ALLOWED_MIME_SET = new Set([
  'application/pdf',
  'image/heic',
  'image/heif',
  'image/jpeg',
  'image/png',
]);
const ICON_ARROW_BACK = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="m313-440 224 224-57 56-320-320 320-320 57 56-224 224h487v80H313Z"/></svg>';
const ICON_CHECK = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>';
const ICON_COPY = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M360-240q-33 0-56.5-23.5T280-320v-480q0-33 23.5-56.5T360-880h360q33 0 56.5 23.5T800-800v480q0 33-23.5 56.5T720-240H360Zm0-80h360v-480H360v480ZM200-80q-33 0-56.5-23.5T120-160v-560h80v560h440v80H200Zm160-240v-480 480Z"/></svg>';
const ICON_DOC = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M320-240h320v-80H320v80Zm0-160h320v-80H320v80ZM240-80q-33 0-56.5-23.5T160-160v-640q0-33 23.5-56.5T240-880h320l240 240v480q0 33-23.5 56.5T720-80H240Zm280-520v-200H240v640h480v-440H520Z"/></svg>';
const ICON_UPLOAD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M440-320v-326L336-542l-56-58 200-200 200 200-56 58-104-104v326h-80ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></svg>';
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

function parseUtcTimestamp(raw: string): number {
  if (!raw) return Number.NaN;
  const trimmed = raw.trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  return new Date(hasZone ? normalized : `${normalized}Z`).getTime();
}

function formatDateTime(raw: string): string {
  if (!raw) return '—';
  const ts = parseUtcTimestamp(raw);
  if (Number.isNaN(ts)) return raw;
  const parsed = new Date(ts);
  try {
    return parsed.toLocaleString(i18n.getLanguage(), {
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return raw;
  }
}

function formatCountdown(msRemaining: number): string {
  const totalSec = Math.max(0, Math.floor(msRemaining / 1000));
  const hours = Math.floor(totalSec / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat(i18n.getLanguage(), {
      currency: currency || 'MXN',
      style: 'currency',
    }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency || 'MXN'}`;
  }
}

function formatTicketNumber(num: number, total: number): string {
  const digits = Math.max(3, String(total || 100).length);
  return String(num).padStart(digits, '0');
}

function formatCardGroups(digits: string): string {
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isAllowedReceiptFile(file: File): boolean {
  const lowerName = (file.name || '').toLowerCase();
  const hasAllowedExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
  if (file.type && ALLOWED_MIME_SET.has(file.type.toLowerCase())) {
    return true;
  }
  return hasAllowedExt;
}

function renderStatusCard(
  container: HTMLElement,
  title: string,
  desc: string,
  backPath: string,
  navigate: (path: string) => void
): void {
  container.innerHTML = `
    <div class="component-detail__state" data-ref="checkout-status-state">
      <h1 class="component-detail__state-title">${escapeHtml(title)}</h1>
      <p class="component-detail__state-desc">${escapeHtml(desc)}</p>
      <button type="button" class="component-button component-button--h40 component-button--black" data-ref="btn-status-back">
        ${escapeHtml(i18n.t('payment_checkout.back_to_verifier'))}
      </button>
    </div>
  `;
  container.querySelector<HTMLButtonElement>('[data-ref="btn-status-back"]')?.addEventListener('click', () => {
    navigate(backPath);
  });
}

async function createPaymentCheckoutView(orderUuid: string, navigate: (path: string) => void): Promise<HTMLElement> {
  document.title = `${i18n.t('payment_checkout.step_title')} - Sorteos Capital`;

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'payment-checkout-container');

  let order: PublicOrderDetail | null = null;
  try {
    const res = await getApi<OrderApiResponse>(`/api/orders/${encodeURIComponent(orderUuid)}`);
    if (res.ok && res.order) {
      order = res.order;
    }
  } catch {
    renderStatusCard(
      container,
      i18n.t('payment_checkout.error_load'),
      i18n.t('payment_checkout.not_found_desc'),
      '/verificar',
      navigate
    );
    return container;
  }

  if (!order) {
    renderStatusCard(
      container,
      i18n.t('payment_checkout.not_found_title'),
      i18n.t('payment_checkout.not_found_desc'),
      '/verificar',
      navigate
    );
    return container;
  }

  const backVerifierPath = `/verificar?q=${encodeURIComponent(order.phone)}`;

  if (order.status === 'expired') {
    renderStatusCard(
      container,
      i18n.t('payment_checkout.expired_title'),
      i18n.t('payment_checkout.expired_desc'),
      backVerifierPath,
      navigate
    );
    return container;
  }

  if (order.status === 'approved') {
    renderStatusCard(
      container,
      i18n.t('payment_checkout.already_approved_title'),
      i18n.t('payment_checkout.already_approved_desc'),
      backVerifierPath,
      navigate
    );
    return container;
  }

  if (order.status === 'in_review') {
    renderStatusCard(
      container,
      i18n.t('payment_checkout.already_in_review_title'),
      i18n.t('payment_checkout.already_in_review_desc'),
      backVerifierPath,
      navigate
    );
    return container;
  }

  const transferAccounts = order.bank_accounts.filter((acc) => acc.channel === 'transfer');
  const cashAccounts = order.bank_accounts.filter((acc) => acc.channel === 'cash_deposit');
  let activeChannel: BankAccountChannel =
    order.payment_channel === 'cash_deposit' || (transferAccounts.length === 0 && cashAccounts.length > 0)
      ? 'cash_deposit'
      : 'transfer';
  let selectedAccountUuid: string | null = order.selected_bank_account_uuid;
  let selectedFile: File | null = null;
  let previewObjectUrl: string | null = null;
  let isSubmitting = false;

  const totalFormatted = formatCurrency(order.total_amount, order.currency);
  const ticketBadgesHtml = order.tickets
    .map((num) => `<span class="component-badge component-badge--sm">#${escapeHtml(formatTicketNumber(num, order.raffle_ticket_count))}</span>`)
    .join('');

  const attentionBannerHtml = order.status === 'attention' && order.review_note
    ? `
      <div class="component-banner component-banner--danger" data-ref="checkout-attention-banner">
        <strong>${escapeHtml(i18n.t('payment_checkout.attention_banner_title'))}</strong>
        <span> ${escapeHtml(order.review_note)}</span>
      </div>
    `
    : '';

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="payment-checkout-block">
      <div class="component-block__header" data-ref="payment-checkout-top">
        <div class="component-block__left">
          <button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-back-verifier">
            ${ICON_ARROW_BACK}
            <span>${escapeHtml(i18n.t('payment_checkout.back_to_verifier'))}</span>
          </button>
          <div class="component-title-badge">
            <h1 class="component-title-badge__text" data-ref="checkout-step-title">${escapeHtml(i18n.t('payment_checkout.step_title'))}</h1>
          </div>
        </div>
        <div class="component-block__actions"></div>
      </div>

      <div class="component-block__scrollable" data-ref="payment-checkout-bottom">
        <div class="component-checkout-wrap">
          <div class="component-grid component-grid--2-col" data-ref="payment-checkout-grid">
            <div class="component-main" data-ref="payment-checkout-main">
              <div class="component-step" data-ref="payment-checkout-step">
                ${attentionBannerHtml}

                <div class="component-toggle-pill component-toggle-pill--slider" data-ref="channel-toggle" data-tabs="2" data-active-index="${activeChannel === 'cash_deposit' ? '1' : '0'}" style="--slider-tab-count: 2; --slider-active-index: ${activeChannel === 'cash_deposit' ? '1' : '0'};">
                  <div class="component-toggle-indicator" data-ref="channel-toggle-indicator"></div>
                  <button type="button" class="component-tab ${activeChannel === 'transfer' ? 'is-active' : ''}" data-ref="tab-transfer" data-channel="transfer">
                    ${escapeHtml(i18n.t('payment_checkout.channel_transfer_tab'))}
                  </button>
                  <button type="button" class="component-tab ${activeChannel === 'cash_deposit' ? 'is-active' : ''}" data-ref="tab-cash" data-channel="cash_deposit">
                    ${escapeHtml(i18n.t('payment_checkout.channel_cash_tab'))}
                  </button>
                </div>

                <div class="component-list component-list--benefits" data-ref="channel-benefit-box">
                  <div class="component-list-item">
                    <span class="component-list-item__icon">${ICON_CHECK}</span>
                    <span data-ref="channel-benefit-text">${escapeHtml(activeChannel === 'transfer' ? i18n.t('payment_checkout.channel_transfer_benefit') : i18n.t('payment_checkout.channel_cash_benefit'))}</span>
                  </div>
                </div>

                <div class="component-section" data-ref="bank-accounts-section">
                  <h2 class="component-section__title">${escapeHtml(i18n.t('payment_checkout.bank_accounts_title'))}</h2>
                  <div class="component-group component-group--options" data-ref="bank-accounts-list"></div>
                </div>

                <div class="component-checkout-notice" data-ref="payment-requirements-box">
                  <h3 class="component-checkout-notice__title">${escapeHtml(i18n.t('payment_checkout.requirements_title'))}</h3>
                  <p class="component-checkout-notice__text">${escapeHtml(i18n.t('payment_checkout.requirements_text'))}</p>
                  <p class="component-checkout-notice__alert">${escapeHtml(i18n.t('payment_checkout.important_warning'))}</p>
                </div>

                <div class="component-section" data-ref="receipt-upload-section">
                  <h2 class="component-section__title">${escapeHtml(i18n.t('payment_checkout.upload_section_title'))}</h2>
                  <div class="component-upload-zone" data-ref="receipt-upload-zone">
                    <input type="file" class="is-hidden" data-ref="input-receipt-file" accept=".jpg,.jpeg,.png,.heic,.heif,.pdf,image/jpeg,image/png,image/heic,image/heif,application/pdf" />
                    <div class="component-upload-zone__prompt" data-ref="upload-prompt">
                      <button type="button" class="component-button component-button--h40 component-button--secondary" data-ref="btn-select-receipt">
                        ${ICON_UPLOAD}
                        <span>${escapeHtml(i18n.t('payment_checkout.select_file_btn'))}</span>
                      </button>
                      <p class="component-upload-zone__hint">${escapeHtml(i18n.t('payment_checkout.select_file_hint'))}</p>
                    </div>
                    <div class="component-upload-preview is-hidden" data-ref="upload-preview">
                      <img class="component-upload-preview__img is-hidden" data-ref="upload-preview-img" alt="${escapeHtml(i18n.t('payment_checkout.preview_alt'))}" />
                      <div class="component-upload-preview__doc is-hidden" data-ref="upload-preview-doc">
                        ${ICON_DOC}
                        <span data-ref="upload-preview-name"></span>
                      </div>
                      <div class="component-upload-preview__bar">
                        <span class="component-upload-preview__meta" data-ref="upload-preview-meta"></span>
                        <button type="button" class="component-button component-button--h34 component-button--secondary" data-ref="btn-remove-receipt">
                          ${escapeHtml(i18n.t('payment_checkout.remove_file'))}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div class="component-sidebar" data-ref="payment-checkout-sidebar">
              <div class="component-card component-card--summary" data-ref="order-summary-card">
                <h3 class="component-card__title">${escapeHtml(i18n.t('payment_checkout.order_info_title'))}</h3>
                <div class="component-list component-list--summary">
                  <div class="component-summary-row">
                    <span class="component-summary-row__title">${escapeHtml(order.raffle_name)}</span>
                  </div>
                  <div class="component-summary-row__meta">${escapeHtml(order.first_name)} ${escapeHtml(order.last_name)} · ${escapeHtml(order.state_mx)}</div>
                  <div class="component-summary-row__meta">${escapeHtml(i18n.t('payment_checkout.expires_label'))}: ${escapeHtml(formatDateTime(order.expires_at))}</div>
                  <div class="component-summary-row__meta">
                    <span class="component-badge component-badge--sm component-badge--warning" data-ref="checkout-countdown-val"></span>
                  </div>
                  <div class="component-summary-row__meta">${escapeHtml(i18n.t('payment_checkout.tickets_label'))}:</div>
                  <div class="component-modal-summary__chips">${ticketBadgesHtml}</div>
                  <div class="component-summary-row__meta">${escapeHtml(i18n.t('payment_checkout.batch_note'))}</div>
                </div>
              </div>

              <div class="component-card component-card--summary" data-ref="order-price-card">
                <div class="component-price-row">
                  <span class="component-price-row__label">${escapeHtml(i18n.t('payment_checkout.total_due'))}</span>
                  <span class="component-price-row__val" data-ref="checkout-total-val">${escapeHtml(totalFormatted)}</span>
                </div>

                <div class="is-hidden" data-ref="checkout-turnstile-box"></div>

                <button type="button" class="component-button component-button--h55 component-button--black component-button--w-full" data-ref="btn-submit-receipt" disabled>
                  <span data-ref="btn-submit-receipt-label">${escapeHtml(i18n.t('payment_checkout.submit_btn'))}</span>
                </button>

                <div class="component-banner component-banner--danger is-hidden component-block--w-full" data-ref="checkout-error-banner"></div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const backBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-back-verifier"]');
  const toggleEl = container.querySelector<HTMLElement>('[data-ref="channel-toggle"]');
  const benefitText = container.querySelector<HTMLElement>('[data-ref="channel-benefit-text"]');
  const accountsList = container.querySelector<HTMLElement>('[data-ref="bank-accounts-list"]');
  const fileInput = container.querySelector<HTMLInputElement>('[data-ref="input-receipt-file"]');
  const selectFileBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-select-receipt"]');
  const uploadPrompt = container.querySelector<HTMLElement>('[data-ref="upload-prompt"]');
  const uploadPreview = container.querySelector<HTMLElement>('[data-ref="upload-preview"]');
  const previewImg = container.querySelector<HTMLImageElement>('[data-ref="upload-preview-img"]');
  const previewDoc = container.querySelector<HTMLElement>('[data-ref="upload-preview-doc"]');
  const previewName = container.querySelector<HTMLElement>('[data-ref="upload-preview-name"]');
  const previewMeta = container.querySelector<HTMLElement>('[data-ref="upload-preview-meta"]');
  const removeFileBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-remove-receipt"]');
  const submitBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-submit-receipt"]');
  const submitLabel = container.querySelector<HTMLElement>('[data-ref="btn-submit-receipt-label"]');
  const errorBanner = container.querySelector<HTMLElement>('[data-ref="checkout-error-banner"]');

  backBtn?.addEventListener('click', () => navigate(backVerifierPath));

  const getCurrentChannelAccounts = (): PublicBankAccount[] => {
    return activeChannel === 'transfer' ? transferAccounts : cashAccounts;
  };

  const syncSubmitState = (): void => {
    if (!submitBtn) return;
    const channelAccounts = getCurrentChannelAccounts();
    const hasRequiredAccount = channelAccounts.length === 0 || Boolean(selectedAccountUuid);
    submitBtn.disabled = isSubmitting || !selectedFile || !hasRequiredAccount;
  };

  const buildCopyRow = (label: string, rawValue: string, formattedValue: string): string => {
    return `
      <div class="component-bank-row">
        <div class="component-bank-row__info">
          <span class="component-bank-row__label">${escapeHtml(label)}</span>
          <span class="component-bank-row__value">${escapeHtml(formattedValue)}</span>
        </div>
        <button type="button" class="component-button component-button--h34 component-button--secondary" data-copy-value="${escapeHtml(rawValue)}">
          ${ICON_COPY}
          <span>${escapeHtml(i18n.t('payment_checkout.copy_value'))}</span>
        </button>
      </div>
    `;
  };

  const renderBankAccounts = (): void => {
    if (!accountsList) return;
    const list = getCurrentChannelAccounts();

    if (list.length === 0) {
      selectedAccountUuid = null;
      accountsList.innerHTML = `<p class="component-media-grid__empty">${escapeHtml(i18n.t('payment_checkout.no_accounts_channel'))}</p>`;
      syncSubmitState();
      return;
    }

    if (!selectedAccountUuid || !list.some((acc) => acc.uuid === selectedAccountUuid)) {
      const firstAvailable = list.find((acc) => !acc.is_saturated) || list[0];
      selectedAccountUuid = firstAvailable.uuid;
    }

    accountsList.innerHTML = list
      .map((acc) => {
        const isSelected = acc.uuid === selectedAccountUuid;
        const rows: string[] = [];
        if (acc.holder_name) {
          rows.push(`
            <div class="component-bank-row">
              <div class="component-bank-row__info">
                <span class="component-bank-row__label">${escapeHtml(i18n.t('payment_checkout.account_holder'))}</span>
                <span class="component-bank-row__value">${escapeHtml(acc.holder_name)}</span>
              </div>
            </div>
          `);
        }
        if (acc.card_number) {
          rows.push(
            buildCopyRow(
              i18n.t('payment_checkout.card_number'),
              acc.card_number,
              formatCardGroups(acc.card_number)
            )
          );
        }
        if (activeChannel === 'transfer' && acc.clabe) {
          rows.push(buildCopyRow(i18n.t('payment_checkout.clabe'), acc.clabe, acc.clabe));
        }
        if (activeChannel === 'transfer' && acc.account_number) {
          rows.push(buildCopyRow(i18n.t('payment_checkout.account_number'), acc.account_number, acc.account_number));
        }

        const saturatedBadge = acc.is_saturated
          ? `<span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('payment_checkout.saturated_badge'))}</span>`
          : '';

        return `
          <div class="component-card component-card--selectable component-card--bank${isSelected ? ' is-selected' : ''}" data-ref="bank-card" data-bank-uuid="${escapeHtml(acc.uuid)}">
            <div class="component-bank-card__head">
              <div class="component-card__left">
                <div class="component-radio"></div>
                <h3 class="component-card__title">${escapeHtml(acc.bank_name)}</h3>
              </div>
              ${saturatedBadge}
            </div>
            <div class="component-bank-card__rows">${rows.join('')}</div>
          </div>
        `;
      })
      .join('');

    accountsList.querySelectorAll<HTMLElement>('[data-bank-uuid]').forEach((card) => {
      card.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('[data-copy-value]')) return;
        const uuid = card.getAttribute('data-bank-uuid');
        if (uuid && uuid !== selectedAccountUuid) {
          selectedAccountUuid = uuid;
          renderBankAccounts();
        }
      });
    });

    accountsList.querySelectorAll<HTMLButtonElement>('[data-copy-value]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const val = btn.getAttribute('data-copy-value') || '';
        if (!val) return;
        try {
          await navigator.clipboard.writeText(val);
          toast.success(i18n.t('common.copied'));
        } catch {}
      });
    });

    syncSubmitState();
  };

  setupSliderPill(toggleEl, (_index, tab) => {
    const nextChannel = tab.getAttribute('data-channel') === 'cash_deposit' ? 'cash_deposit' : 'transfer';
    if (nextChannel === activeChannel) return;
    activeChannel = nextChannel;
    if (benefitText) {
      benefitText.textContent = activeChannel === 'transfer'
        ? i18n.t('payment_checkout.channel_transfer_benefit')
        : i18n.t('payment_checkout.channel_cash_benefit');
    }
    renderBankAccounts();
  });

  const clearSelectedFile = (): void => {
    selectedFile = null;
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    if (fileInput) fileInput.value = '';
    uploadPrompt?.classList.remove('is-hidden');
    uploadPreview?.classList.add('is-hidden');
    previewImg?.classList.add('is-hidden');
    previewDoc?.classList.add('is-hidden');
    syncSubmitState();
  };

  selectFileBtn?.addEventListener('click', () => {
    fileInput?.click();
  });

  removeFileBtn?.addEventListener('click', () => {
    clearSelectedFile();
  });

  fileInput?.addEventListener('change', () => {
    errorBanner?.classList.add('is-hidden');
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;

    if (!isAllowedReceiptFile(file)) {
      clearSelectedFile();
      toast.error(i18n.t('payment_checkout.error_file_type'));
      return;
    }

    if (file.size > MAX_RECEIPT_BYTES) {
      clearSelectedFile();
      toast.error(i18n.t('payment_checkout.error_file_too_large'));
      return;
    }

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }

    selectedFile = file;
    uploadPrompt?.classList.add('is-hidden');
    uploadPreview?.classList.remove('is-hidden');

    const lowerName = file.name.toLowerCase();
    const isBrowserPreviewableImage =
      file.type === 'image/jpeg' ||
      file.type === 'image/png' ||
      lowerName.endsWith('.jpg') ||
      lowerName.endsWith('.jpeg') ||
      lowerName.endsWith('.png');

    if (isBrowserPreviewableImage && previewImg) {
      previewObjectUrl = URL.createObjectURL(file);
      previewImg.onerror = () => {
        previewImg.classList.add('is-hidden');
        previewDoc?.classList.remove('is-hidden');
        if (previewName) previewName.textContent = file.name;
      };
      previewImg.src = previewObjectUrl;
      previewImg.classList.remove('is-hidden');
      previewDoc?.classList.add('is-hidden');
    } else {
      previewImg?.classList.add('is-hidden');
      previewDoc?.classList.remove('is-hidden');
      if (previewName) previewName.textContent = file.name;
    }

    if (previewMeta) {
      previewMeta.textContent = `${file.name} · ${formatFileSize(file.size)}`;
    }

    syncSubmitState();
  });

  let turnstileHandle: TurnstileWidgetHandle | null = null;
  const turnstileBox = container.querySelector<HTMLElement>('[data-ref="checkout-turnstile-box"]');
  void mountTurnstileWidget(turnstileBox).then((handle) => {
    turnstileHandle = handle;
  });

  const countdownEl = container.querySelector<HTMLElement>('[data-ref="checkout-countdown-val"]');
  const expiresAtMs = parseUtcTimestamp(order.expires_at);
  let countdownTimer: number | null = null;

  const updateCountdown = (): void => {
    if (!countdownEl || Number.isNaN(expiresAtMs)) return;
    const remaining = expiresAtMs - Date.now();
    if (remaining <= 0) {
      if (countdownTimer !== null) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
      renderStatusCard(
        container,
        i18n.t('payment_checkout.status_expired_title'),
        i18n.t('payment_checkout.status_expired_desc'),
        backVerifierPath,
        navigate
      );
      return;
    }
    countdownEl.textContent = i18n.t('payment_checkout.countdown_label', {
      time: formatCountdown(remaining),
    });
  };

  if (!Number.isNaN(expiresAtMs) && order.status === 'unpaid') {
    updateCountdown();
    countdownTimer = window.setInterval(updateCountdown, 1000);
  } else {
    countdownEl?.classList.add('is-hidden');
  }

  registerViewCleanup(container, () => {
    if (countdownTimer !== null) {
      window.clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
    turnstileHandle?.destroy();
    turnstileHandle = null;
  });

  submitBtn?.addEventListener('click', async () => {
    if (isSubmitting) return;
    errorBanner?.classList.add('is-hidden');

    if (!selectedFile) {
      toast.error(i18n.t('payment_checkout.error_file_required'));
      return;
    }

    const channelAccounts = getCurrentChannelAccounts();
    if (channelAccounts.length > 0 && !selectedAccountUuid) {
      toast.error(i18n.t('payment_checkout.error_select_account'));
      return;
    }

    const turnstileToken = turnstileHandle?.getToken() || '';
    if (turnstileHandle?.isEnabled() && !turnstileToken) {
      toast.error(i18n.t('payment_checkout.error_turnstile'));
      return;
    }

    isSubmitting = true;
    if (submitLabel) submitLabel.textContent = i18n.t('payment_checkout.submitting_btn');
    syncSubmitState();

    try {
      const formData = new FormData();
      formData.append('receipt', selectedFile);
      formData.append('channel', activeChannel);
      if (selectedAccountUuid) {
        formData.append('bank_account_uuid', selectedAccountUuid);
      }
      if (turnstileToken) {
        formData.append('turnstileToken', turnstileToken);
      }

      const res = await postFormApi<OrderApiResponse>(`/api/orders/${encodeURIComponent(order.uuid)}/receipt`, formData);
      if (!res.ok) {
        turnstileHandle?.reset();
        if (errorBanner) {
          errorBanner.textContent = res.error || i18n.t('payment_checkout.error_submit');
          errorBanner.classList.remove('is-hidden');
        }
        isSubmitting = false;
        if (submitLabel) submitLabel.textContent = i18n.t('payment_checkout.submit_btn');
        syncSubmitState();
        return;
      }

      toast.success(i18n.t('payment_checkout.submit_success'));
      navigate(backVerifierPath);
    } catch {
      if (errorBanner) {
        errorBanner.textContent = i18n.t('payment_checkout.error_submit');
        errorBanner.classList.remove('is-hidden');
      }
      isSubmitting = false;
      if (submitLabel) submitLabel.textContent = i18n.t('payment_checkout.submit_btn');
      syncSubmitState();
    }
  });

  renderBankAccounts();
  return container;
}

export {
  createPaymentCheckoutView
};
