import { escapeHtml, registerViewCleanup, setupDropdown } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { toast } from '../services/toast.service.js';

type TicketOrderStatus = 'approved' | 'attention' | 'expired' | 'in_review' | 'unpaid';

interface VerifiedTicketItem {
  created_at: string;
  currency: string;
  expires_at: string;
  first_name: string;
  last_name: string;
  matched_ticket: number | null;
  order_total: number;
  order_uuid: string;
  phone: string;
  raffle_cutoff_date: string;
  raffle_end_date: string;
  raffle_name: string;
  raffle_ticket_count: number;
  raffle_uuid: string;
  receipt_url: string | null;
  review_note: string | null;
  state_mx: string;
  status: TicketOrderStatus;
  ticket_count: number;
  tickets_in_order: number[];
}

interface PublicRaffleOption {
  name: string;
  uuid: string;
}

interface VerifyResponse {
  error?: string;
  ok?: boolean;
  results?: VerifiedTicketItem[];
}

interface PublicRafflesListResponse {
  ok?: boolean;
  raffles?: PublicRaffleOption[];
}

const ICON_CHECK = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M382-240 154-468l57-57 171 171 367-367 57 57-424 424Z"/></svg>';
const ICON_DOWNLOAD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-320 280-520l56-58 104 104v-326h80v326l104-104 56 58-200 200ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></svg>';
const ICON_FILTER = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M400-240v-80h160v80H400ZM240-440v-80h480v80H240ZM120-640v-80h720v80H120Z"/></svg>';
const ICON_SEARCH = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';
const ICON_UPLOAD = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M440-320v-326L336-542l-56-58 200-200 200 200-56 58-104-104v326h-80ZM240-160q-33 0-56.5-23.5T160-240v-120h80v120h480v-120h80v120q0 33-23.5 56.5T720-160H240Z"/></svg>';
const MAX_VERIFY_DIGITS = 12;

function sanitizeVerifyInput(raw: string): string {
  const hasLeadingPlus = raw.trimStart().startsWith('+');
  const digits = raw.replace(/\D/g, '').slice(0, MAX_VERIFY_DIGITS);
  return hasLeadingPlus ? `+${digits}` : digits;
}

function formatDateTime(raw: string): string {
  if (!raw) return '—';
  const trimmed = raw.trim();
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T');
  const parsed = new Date(hasZone ? normalized : `${normalized}Z`);
  if (Number.isNaN(parsed.getTime())) return raw;
  try {
    return parsed.toLocaleString(i18n.getLanguage(), {
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return raw;
  }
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

function getStatusMeta(status: TicketOrderStatus): { badgeClass: string; label: string } {
  if (status === 'approved') {
    return { badgeClass: 'component-badge--success', label: i18n.t('verifier.status_approved') };
  }
  if (status === 'in_review') {
    return { badgeClass: 'component-badge--info', label: i18n.t('verifier.status_in_review') };
  }
  if (status === 'attention') {
    return { badgeClass: 'component-badge--danger', label: i18n.t('verifier.status_attention') };
  }
  return { badgeClass: 'component-badge--warning', label: i18n.t('verifier.status_unpaid') };
}

function openTicketsPdfPrintView(items: VerifiedTicketItem[]): void {
  if (items.length === 0) return;

  const groupedByOrder = new Map<string, VerifiedTicketItem>();
  for (const item of items) {
    if (!groupedByOrder.has(item.order_uuid)) {
      groupedByOrder.set(item.order_uuid, item);
    }
  }

  const orders = Array.from(groupedByOrder.values());
  const nowStr = new Date().toLocaleString(i18n.getLanguage(), {
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const blocksHtml = orders
    .map((order) => {
      const statusMeta = getStatusMeta(order.status);
      const ticketsBadges = order.tickets_in_order
        .map((num) => `<span class="ticket-pill">#${escapeHtml(formatTicketNumber(num, order.raffle_ticket_count))}</span>`)
        .join('');
      const totalText = formatCurrency(order.order_total, order.currency);
      return `
        <section class="ticket-card">
          <div class="card-head">
            <div>
              <h2>${escapeHtml(order.raffle_name)}</h2>
              <p class="ref">${escapeHtml(i18n.t('verifier.pdf_reference'))}: ${escapeHtml(order.order_uuid)}</p>
            </div>
            <span class="status-badge status-${escapeHtml(order.status)}">${escapeHtml(statusMeta.label)}</span>
          </div>
          <div class="meta-grid">
            <div><span class="lbl">${escapeHtml(i18n.t('verifier.pdf_buyer'))}</span><strong>${escapeHtml(order.first_name)} ${escapeHtml(order.last_name)}</strong></div>
            <div><span class="lbl">${escapeHtml(i18n.t('verifier.pdf_state'))}</span><strong>${escapeHtml(order.state_mx)}</strong></div>
            <div><span class="lbl">${escapeHtml(i18n.t('verifier.col_reserved_at'))}</span><strong>${escapeHtml(formatDateTime(order.created_at))}</strong></div>
            <div><span class="lbl">${escapeHtml(i18n.t('verifier.pdf_end_date'))}</span><strong>${escapeHtml(formatDateTime(order.raffle_end_date))}</strong></div>
            <div><span class="lbl">${escapeHtml(i18n.t('verifier.pdf_total'))}</span><strong>${escapeHtml(totalText)}</strong></div>
          </div>
          <div class="tickets-row">
            <span class="lbl">${escapeHtml(i18n.t('verifier.pdf_tickets'))}</span>
            <div class="tickets-list">${ticketsBadges}</div>
          </div>
        </section>
      `;
    })
    .join('');

  const printWin = window.open('', '_blank', 'width=900,height=720');
  if (!printWin) {
    toast.error(i18n.t('verifier.pdf_popup_blocked'));
    return;
  }

  printWin.document.open();
  printWin.document.write(`<!DOCTYPE html>
<html lang="${escapeHtml(i18n.getLanguage())}">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(i18n.t('verifier.pdf_title'))}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; background: #ffffff; margin: 0; padding: 32px; }
    .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111827; padding-bottom: 16px; margin-bottom: 24px; gap: 16px; }
    .doc-header h1 { margin: 0 0 6px; font-size: 24px; }
    .doc-header p { margin: 0; color: #4b5563; font-size: 13px; }
    .print-btn { height: 38px; padding: 0 16px; border-radius: 10px; border: 1px solid #111827; background: #111827; color: #ffffff; font-weight: 600; cursor: pointer; font-size: 13px; }
    .ticket-card { border: 1px solid #e2e8f0; border-radius: 14px; padding: 20px; margin-bottom: 18px; page-break-inside: avoid; }
    .card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 14px; }
    .card-head h2 { margin: 0 0 4px; font-size: 18px; }
    .ref { margin: 0; font-size: 12px; color: #6b7280; font-family: monospace; }
    .status-badge { display: inline-block; padding: 4px 10px; border-radius: 9999px; font-size: 12px; font-weight: 700; border: 1px solid #e2e8f0; }
    .status-approved { background: #f0fdf4; border-color: #bbf7d0; color: #15803d; }
    .status-in_review { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }
    .status-unpaid { background: #fffbeb; border-color: #fde68a; color: #b45309; }
    .status-attention { background: #fef2f2; border-color: #fecaca; color: #dc2626; }
    .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 14px; }
    .lbl { display: block; font-size: 11px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 3px; }
    .meta-grid strong { font-size: 13px; }
    .tickets-row { border-top: 1px solid #e2e8f0; padding-top: 12px; }
    .tickets-list { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .ticket-pill { display: inline-block; padding: 5px 10px; border-radius: 8px; border: 1px solid #111827; font-family: monospace; font-weight: 700; font-size: 13px; }
    .doc-footer { margin-top: 24px; padding-top: 12px; border-top: 1px solid #e2e8f0; font-size: 12px; color: #6b7280; }
    @media print { .no-print { display: none !important; } body { padding: 16px; } }
  </style>
</head>
<body>
  <header class="doc-header">
    <div>
      <h1>${escapeHtml(i18n.t('verifier.pdf_title'))}</h1>
      <p>${escapeHtml(i18n.t('verifier.pdf_generated_at'))}: ${escapeHtml(nowStr)}</p>
    </div>
    <button type="button" class="print-btn no-print" onclick="window.print()">${escapeHtml(i18n.t('verifier.pdf_print_btn'))}</button>
  </header>
  ${blocksHtml}
  <footer class="doc-footer">${escapeHtml(i18n.t('verifier.pdf_footer_note'))}</footer>
</body>
</html>`);
  printWin.document.close();
}

async function createVerifierView(navigate: (path: string) => void): Promise<HTMLElement> {
  document.title = `${i18n.t('verifier.title')} - Sorteos Capital`;

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'verifier-layout');

  const urlParams = new URLSearchParams(window.location.search);
  const initialQuery = sanitizeVerifyInput(urlParams.get('q') || '');
  const initialRaffle = (urlParams.get('raffle') || '').trim();

  let currentResults: VerifiedTicketItem[] = [];
  let raffleOptions: PublicRaffleOption[] = [];
  let selectedRaffleUuid = initialRaffle;

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="verifier-block">
      <div class="component-block__header" data-ref="verifier-top">
        <div class="component-block__left">
          <div class="component-title-badge">
            <h1 class="component-title-badge__text" data-ref="verifier-title">${escapeHtml(i18n.t('verifier.title'))}</h1>
          </div>
        </div>
        <div class="component-block__actions">
          <button type="button" class="component-button component-button--h36 component-button--secondary is-hidden" data-ref="btn-download-all-pdf">
            ${ICON_DOWNLOAD}
            <span>${escapeHtml(i18n.t('verifier.action_download_all_pdf'))}</span>
          </button>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="verifier-bottom">
        <div class="component-verifier-center" data-ref="verifier-center">
          <div class="component-verifier-search-box" data-ref="verifier-search-box">
            <div class="component-verifier-card__heading">
              <h2 class="component-verifier-card__title">${escapeHtml(i18n.t('verifier.hero_heading'))}</h2>
              <p class="component-verifier-subtitle" data-ref="verifier-subtitle">${escapeHtml(i18n.t('verifier.subtitle'))}</p>
            </div>
            <form class="component-verifier-form" data-ref="verifier-form">
              <div class="component-dropdown component-dropdown--w-full" data-ref="verifier-filter-dropdown-wrap">
                <label class="component-field" data-ref="verifier-field">
                  <input type="tel" inputmode="tel" class="component-field__input component-field__input--has-actions" data-ref="verifier-search-input" maxlength="13" placeholder=" " value="${escapeHtml(initialQuery)}" />
                  <span class="component-field__label">${escapeHtml(i18n.t('verifier.search_placeholder'))}</span>
                  <div class="component-field__actions">
                    <button type="button" class="component-verifier-field__btn" data-ref="btn-filter-trigger" aria-label="${escapeHtml(i18n.t('verifier.filter_raffle_aria'))}" data-tooltip="${escapeHtml(i18n.t('verifier.filter_raffle_aria'))}">
                      ${ICON_FILTER}
                    </button>
                    <button type="submit" class="component-verifier-field__btn component-verifier-field__btn--submit" data-ref="btn-verifier-search" aria-label="${escapeHtml(i18n.t('verifier.action_search'))}" data-tooltip="${escapeHtml(i18n.t('verifier.action_search'))}">
                      ${ICON_SEARCH}
                    </button>
                  </div>
                </label>
                <div class="component-menu-backdrop" data-ref="verifier-filter-backdrop">
                  <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="verifier-raffle-menu">
                    <div class="component-menu__list component-menu__list--scrollable" data-ref="verifier-raffle-dropdown"></div>
                  </div>
                </div>
              </div>
            </form>
            <div class="component-verifier-active-filter is-hidden" data-ref="verifier-active-filter"></div>
          </div>

          <div class="component-verifier-results-card is-hidden" data-ref="verifier-results-card">
            <div class="component-verifier-table-wrap" data-ref="verifier-table-wrap">
              <table class="component-verifier-table" data-ref="verifier-table">
                <thead>
                  <tr>
                    <th>${escapeHtml(i18n.t('verifier.col_ticket'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_first_name'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_last_name'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_state'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_reserved_at'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_total'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_status'))}</th>
                    <th>${escapeHtml(i18n.t('verifier.col_actions'))}</th>
                  </tr>
                </thead>
                <tbody data-ref="verifier-tbody"></tbody>
              </table>
            </div>
          </div>

          <div class="component-detail__state is-hidden" data-ref="verifier-empty-state">
            <h2 class="component-detail__state-title" data-ref="verifier-empty-title">${escapeHtml(i18n.t('verifier.empty_results_title'))}</h2>
            <p class="component-detail__state-desc" data-ref="verifier-empty-desc">${escapeHtml(i18n.t('verifier.empty_results_desc'))}</p>
          </div>
        </div>
      </div>
    </div>
  `;

  const form = container.querySelector<HTMLFormElement>('[data-ref="verifier-form"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="verifier-search-input"]');
  const filterDropdownWrap = container.querySelector<HTMLElement>('[data-ref="verifier-filter-dropdown-wrap"]');
  const filterTriggerBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-filter-trigger"]');
  const dropdownEl = container.querySelector<HTMLElement>('[data-ref="verifier-raffle-dropdown"]');
  const activeFilterWrap = container.querySelector<HTMLElement>('[data-ref="verifier-active-filter"]');
  const downloadAllBtn = container.querySelector<HTMLButtonElement>('[data-ref="btn-download-all-pdf"]');
  const resultsCard = container.querySelector<HTMLElement>('[data-ref="verifier-results-card"]');
  const tbody = container.querySelector<HTMLElement>('[data-ref="verifier-tbody"]');
  const emptyState = container.querySelector<HTMLElement>('[data-ref="verifier-empty-state"]');

  downloadAllBtn?.addEventListener('click', () => {
    openTicketsPdfPrintView(currentResults);
  });

  const syncFilterIndicator = (): void => {
    const matched = raffleOptions.find((r) => r.uuid === selectedRaffleUuid);
    filterTriggerBtn?.classList.toggle('is-active', Boolean(matched));
    if (!activeFilterWrap) return;
    if (matched) {
      activeFilterWrap.classList.remove('is-hidden');
      activeFilterWrap.innerHTML = `<span class="component-badge component-badge--sm">${escapeHtml(matched.name)}</span>`;
    } else {
      activeFilterWrap.classList.add('is-hidden');
      activeFilterWrap.innerHTML = '';
    }
  };

  const renderDropdown = (): void => {
    if (!dropdownEl) return;
    const allItems: Array<{ label: string; uuid: string }> = [
      { label: i18n.t('verifier.all_raffles'), uuid: '' },
      ...raffleOptions.map((r) => ({ label: r.name, uuid: r.uuid })),
    ];

    dropdownEl.innerHTML = allItems
      .map((item) => {
        const isSel = item.uuid === selectedRaffleUuid;
        return `
          <button type="button" class="component-menu__item${isSel ? ' is-active' : ''}" data-value="${escapeHtml(item.uuid)}">
            <span class="component-menu__item-text">${escapeHtml(item.label)}</span>
            ${isSel ? ICON_CHECK : ''}
          </button>
        `;
      })
      .join('');
  };

  const filterDropdownCtrl = setupDropdown(filterDropdownWrap, {
    onSelect: (val) => {
      selectedRaffleUuid = val || '';
      renderDropdown();
      syncFilterIndicator();
      if ((searchInput?.value || '').trim()) {
        void runSearch(true);
      }
    },
  });

  registerViewCleanup(container, () => {
    filterDropdownCtrl.destroy();
  });

  try {
    const rafflesRes = await getApi<PublicRafflesListResponse>('/api/raffles/public');
    if (rafflesRes.ok && Array.isArray(rafflesRes.raffles)) {
      raffleOptions = rafflesRes.raffles;
    }
  } catch {}

  renderDropdown();
  syncFilterIndicator();

  const renderResults = (items: VerifiedTicketItem[]): void => {
    currentResults = items;
    if (!tbody || !resultsCard || !emptyState) return;

    if (items.length === 0) {
      tbody.innerHTML = '';
      resultsCard.classList.add('is-hidden');
      downloadAllBtn?.classList.add('is-hidden');
      emptyState.classList.remove('is-hidden');
      return;
    }

    emptyState.classList.add('is-hidden');
    resultsCard.classList.remove('is-hidden');
    downloadAllBtn?.classList.remove('is-hidden');

    tbody.innerHTML = items
      .map((item) => {
        const statusMeta = getStatusMeta(item.status);
        const canUpload = item.status === 'unpaid' || item.status === 'attention';
        const ticketPillsHtml = item.tickets_in_order
          .map((num) => {
            const isMatched = item.matched_ticket === num;
            const formatted = formatTicketNumber(num, item.raffle_ticket_count);
            return `<span class="component-verifier-ticket-pill${isMatched ? ' is-matched' : ''}">#${escapeHtml(formatted)}</span>`;
          })
          .join('');
        const batchCountText = item.tickets_in_order.length === 1
          ? i18n.t('verifier.batch_count_one')
          : i18n.t('verifier.batch_count', { count: item.tickets_in_order.length });
        const totalText = formatCurrency(item.order_total, item.currency);
        const attentionHtml = item.status === 'attention' && item.review_note
          ? `<div class="component-verifier-note" data-ref="attention-note"><strong>${escapeHtml(i18n.t('verifier.attention_label'))}</strong> ${escapeHtml(item.review_note)}</div>`
          : '';
        const expiryHtml = item.status === 'unpaid' && item.expires_at
          ? `<span class="component-verifier-sub">${escapeHtml(i18n.t('verifier.expires_note', { date: formatDateTime(item.expires_at) }))}</span>`
          : '';

        return `
          <tr data-order-uuid="${escapeHtml(item.order_uuid)}">
            <td>
              <div class="component-verifier-cell-stack">
                <div class="component-verifier-tickets">${ticketPillsHtml}</div>
                <span class="component-verifier-sub">${escapeHtml(batchCountText)} · ${escapeHtml(item.raffle_name)}</span>
              </div>
            </td>
            <td>${escapeHtml(item.first_name)}</td>
            <td>${escapeHtml(item.last_name)}</td>
            <td>${escapeHtml(item.state_mx)}</td>
            <td>
              <div class="component-verifier-cell-stack">
                <span>${escapeHtml(formatDateTime(item.created_at))}</span>
                ${expiryHtml}
              </div>
            </td>
            <td><strong>${escapeHtml(totalText)}</strong></td>
            <td>
              <div class="component-verifier-cell-stack">
                <span class="component-badge component-badge--sm ${statusMeta.badgeClass}">${escapeHtml(statusMeta.label)}</span>
                ${attentionHtml}
              </div>
            </td>
            <td>
              <div class="component-verifier-actions">
                ${canUpload ? `
                  <button type="button" class="component-button component-button--h34 component-button--black" data-action="upload-receipt" data-order-uuid="${escapeHtml(item.order_uuid)}">
                    ${ICON_UPLOAD}
                    <span>${escapeHtml(i18n.t('verifier.action_upload_receipt'))}</span>
                  </button>
                ` : ''}
                <button type="button" class="component-button component-button--h34 component-button--secondary" data-action="download-pdf" data-order-uuid="${escapeHtml(item.order_uuid)}">
                  ${ICON_DOWNLOAD}
                  <span>${escapeHtml(i18n.t('verifier.action_download_pdf'))}</span>
                </button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll<HTMLButtonElement>('[data-action="upload-receipt"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const orderUuid = btn.getAttribute('data-order-uuid');
        if (orderUuid) {
          navigate(`/pago/${orderUuid}`);
        }
      });
    });

    tbody.querySelectorAll<HTMLButtonElement>('[data-action="download-pdf"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const orderUuid = btn.getAttribute('data-order-uuid');
        if (!orderUuid) return;
        const orderItems = currentResults.filter((r) => r.order_uuid === orderUuid);
        openTicketsPdfPrintView(orderItems);
      });
    });
  };

  searchInput?.addEventListener('input', () => {
    const sanitized = sanitizeVerifyInput(searchInput.value);
    if (searchInput.value !== sanitized) {
      searchInput.value = sanitized;
    }
  });

  const runSearch = async (syncHistory = true): Promise<void> => {
    const q = sanitizeVerifyInput(searchInput?.value || '');
    if (searchInput && searchInput.value !== q) {
      searchInput.value = q;
    }
    const raffle = selectedRaffleUuid.trim();

    if (!q || q === '+') {
      toast.error(i18n.t('verifier.error_query_required'));
      return;
    }
    if (!/^\+?\d{1,12}$/.test(q)) {
      toast.error(i18n.t('verifier.error_invalid_query'));
      return;
    }

    dropdownEl?.classList.add('is-hidden');

    if (syncHistory) {
      const params = new URLSearchParams();
      params.set('q', q);
      if (raffle) params.set('raffle', raffle);
      const nextUrl = `${i18n.localizePath('/verificar')}?${params.toString()}`;
      window.history.replaceState({}, '', nextUrl);
    }

    try {
      const params = new URLSearchParams({ q });
      if (raffle) params.set('raffle', raffle);
      const res = await getApi<VerifyResponse>(`/api/tickets/verify?${params.toString()}`);
      if (!res.ok) {
        toast.error(res.error || i18n.t('verifier.error_search'));
        return;
      }
      renderResults(Array.isArray(res.results) ? res.results : []);
    } catch {
      toast.error(i18n.t('verifier.error_search'));
    }
  };

  form?.addEventListener('submit', (e) => {
    e.preventDefault();
    void runSearch(true);
  });

  if (initialQuery) {
    await runSearch(false);
  }

  return container;
}

export {
  createVerifierView
};
