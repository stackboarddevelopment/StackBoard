import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../../utils/dom.util.js';
import { getApi } from '../../services/api.service.js';
import { i18n } from '../../i18n/i18n.service.js';
import { renderIcons } from '../../services/icon.service.js';
import { toast } from '../../services/toast.service.js';

interface InvoiceData {
  amount: string;
  billingPeriod?: string | null;
  billingType?: string | null;
  canvasName?: string | null;
  createdAt: string;
  currency: string;
  customerEmail: string;
  customerName: string;
  id: number | string;
  invoiceNumber: string;
  pixelCount?: number | null;
  placementTitle?: string | null;
  planId: string;
  receiptUrl: string | null;
  reference: string;
  status: string;
}

interface PurchaseRecord {
  amount_total?: number | string;
  billing_period?: string | null;
  billing_type?: string | null;
  canvas_name?: string | null;
  created_at?: string;
  currency?: string;
  id?: number | string;
  pixel_count?: number | null;
  placement_title?: string | null;
  plan_id?: string;
  status?: string;
  stripe_payment_intent_id?: string | null;
  stripe_session_id?: string | null;
  stripe_subscription_id?: string | null;
}

function formatInvoiceDate(isoDate?: string): string {
  if (!isoDate) return '—';
  try {
    const d = new Date(isoDate);
    return d.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return isoDate;
  }
}

function getPeriodLabel(
  period?: string | null,
  planId?: string | null,
  canvasName?: string | null,
  pixelCount?: number | null
): string {
  const bp = String(period || '');
  if ((planId || '').toLowerCase() === 'canvas_space' || bp.startsWith('pixels:')) {
    const parsedPixels = pixelCount || (bp.startsWith('pixels:') ? Number(bp.slice(7)) : 0);
    if (canvasName) {
      return i18n.t('settings.purchases.canvas_space_period', { canvas: canvasName, pixels: parsedPixels });
    }
    return i18n.t('settings.purchases.canvas_space_period_generic', { pixels: parsedPixels });
  }
  if (bp === 'one_time_monthly' || bp === '1_month' || bp === 'monthly') {
    return i18n.t('settings.billing.period_1_month');
  } else if (bp === 'one_time_yearly' || bp === '12_months' || bp === 'yearly') {
    return i18n.t('settings.billing.period_12_months');
  } else if (bp === 'one_time') {
    return i18n.t('settings.billing.renewal_fixed');
  }
  return i18n.t('settings.billing.period_monthly');
}

function getPlanLabel(planId?: string | null): string {
  const raw = (planId || 'pro').toLowerCase();
  if (raw === 'canvas_space') return i18n.t('settings.purchases.canvas_space_plan');
  return raw === 'free' ? i18n.t('settings.billing.free_plan_name') : `${i18n.t('home.brand_name')} ${raw.toUpperCase()}`;
}

function openInvoicePrintWindow(invoice: InvoiceData): void {
  const printWindow = window.open('', '_blank');
  if (!printWindow) {
    toast.error(i18n.t('settings.purchases.invoice_popup_blocked'));
    return;
  }

  const planName = getPlanLabel(invoice.planId);
  const periodName = getPeriodLabel(invoice.billingPeriod, invoice.planId, invoice.canvasName, invoice.pixelCount);
  const dateFormatted = formatInvoiceDate(invoice.createdAt);
  const statusBadgeText = invoice.status === 'refunded'
    ? i18n.t('settings.purchases.invoice_status_refunded')
    : i18n.t('settings.purchases.invoice_status_paid');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>${escapeHtml(invoice.invoiceNumber)} - ${escapeHtml(i18n.t('home.brand_name'))}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: #111827;
      background-color: #f9fafb;
      padding: 40px 20px;
    }
    .component-invoice-toolbar {
      max-width: 760px;
      margin: 0 auto 20px auto;
      display: flex;
      justify-content: flex-end;
      gap: 12px;
    }
    .component-invoice-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 16px;
      font-size: 14px;
      font-weight: 500;
      border-radius: 6px;
      cursor: pointer;
      text-decoration: none;
      transition: all 0.15s;
    }
    .component-invoice-btn--primary { background: #000000; color: #ffffff; border: 1px solid #000000; }
    .component-invoice-btn--primary:hover { background: #262626; }
    .component-invoice-btn--secondary { background: #ffffff; color: #111827; border: 1px solid #d1d5db; }
    .component-invoice-btn--secondary:hover { background: #f3f4f6; }
    .component-invoice-wrapper {
      max-width: 760px;
      margin: 0 auto;
      background: #ffffff;
      padding: 48px;
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.04);
    }
    .component-invoice-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 40px; }
    .component-invoice-brand { font-size: 24px; font-weight: 700; letter-spacing: -0.5px; }
    .component-invoice-sub { font-size: 13px; color: #6b7280; margin-top: 4px; }
    .component-invoice-meta { text-align: right; }
    .component-invoice-num { font-size: 20px; font-weight: 700; color: #111827; }
    .component-invoice-date { font-size: 13px; color: #6b7280; margin-top: 4px; }
    .component-invoice-badge {
      display: inline-block;
      margin-top: 8px;
      padding: 4px 10px;
      font-size: 12px;
      font-weight: 600;
      border-radius: 9999px;
      background: #ecfdf5;
      color: #065f46;
      border: 1px solid #a7f3d0;
    }
    .component-invoice-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-bottom: 36px; padding-bottom: 24px; border-bottom: 1px solid #e5e7eb; }
    .component-invoice-col-title { font-size: 11px; text-transform: uppercase; font-weight: 600; color: #6b7280; letter-spacing: 0.5px; margin-bottom: 8px; }
    .component-invoice-col-text { font-size: 14px; line-height: 1.5; }
    .component-invoice-table { width: 100%; border-collapse: collapse; margin-bottom: 32px; }
    .component-invoice-table th { text-align: left; padding: 12px 0; font-size: 12px; font-weight: 600; text-transform: uppercase; color: #6b7280; border-bottom: 1px solid #e5e7eb; }
    .component-invoice-table th.component-invoice-text-right { text-align: right; }
    .component-invoice-table td { padding: 16px 0; font-size: 14px; border-bottom: 1px solid #f3f4f6; }
    .component-invoice-table td.component-invoice-text-right { text-align: right; font-weight: 600; }
    .component-invoice-table-sub { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .component-invoice-totals { margin-left: auto; width: 280px; }
    .component-invoice-totals-row { display: flex; justify-content: space-between; padding: 8px 0; font-size: 14px; color: #4b5563; }
    .component-invoice-totals-row.component-invoice-grand-total { border-top: 2px solid #111827; margin-top: 8px; padding-top: 12px; font-size: 18px; font-weight: 700; color: #111827; }
    .component-invoice-footer { margin-top: 48px; padding-top: 24px; border-top: 1px solid #e5e7eb; text-align: center; font-size: 12px; color: #9ca3af; }
    @media print {
      body { background: #ffffff; padding: 0; }
      .component-invoice-toolbar { display: none !important; }
      .component-invoice-wrapper { border: none !important; box-shadow: none !important; padding: 0 !important; width: 100% !important; max-width: 100% !important; }
      @page { margin: 15mm; size: auto; }
    }
  </style>
</head>
<body>
  <div class="component-invoice-toolbar">
    ${invoice.receiptUrl && /^https?:\/\//i.test(invoice.receiptUrl) ? `<a href="${escapeHtml(invoice.receiptUrl)}" target="_blank" rel="noopener noreferrer" class="component-invoice-btn component-invoice-btn--secondary">${escapeHtml(i18n.t('settings.purchases.invoice_view_receipt'))}</a>` : ''}
    <button type="button" class="component-invoice-btn component-invoice-btn--primary" onclick="window.print()">${escapeHtml(i18n.t('settings.purchases.invoice_print'))}</button>
    <button type="button" class="component-invoice-btn component-invoice-btn--secondary" onclick="window.close()">${escapeHtml(i18n.t('settings.purchases.invoice_close'))}</button>
  </div>
  <div class="component-invoice-wrapper">
    <div class="component-invoice-header">
      <div>
        <div class="component-invoice-brand">${escapeHtml(i18n.t('settings.purchases.invoice_issuer_name'))}</div>
        <div class="component-invoice-sub">${escapeHtml(window.location.host)}</div>
      </div>
      <div class="component-invoice-meta">
        <div class="component-invoice-num">${escapeHtml(invoice.invoiceNumber)}</div>
        <div class="component-invoice-date">${escapeHtml(i18n.t('settings.purchases.invoice_date'))}: ${escapeHtml(dateFormatted)}</div>
        <div class="component-invoice-badge">${escapeHtml(statusBadgeText)}</div>
      </div>
    </div>
    <div class="component-invoice-grid">
      <div>
        <div class="component-invoice-col-title">${escapeHtml(i18n.t('settings.purchases.invoice_issuer'))}</div>
        <div class="component-invoice-col-text"><strong>${escapeHtml(i18n.t('settings.purchases.invoice_issuer_name'))}</strong><br>${escapeHtml(window.location.host)}</div>
      </div>
      <div>
        <div class="component-invoice-col-title">${escapeHtml(i18n.t('settings.purchases.billed_to'))}</div>
        <div class="component-invoice-col-text"><strong>${escapeHtml(invoice.customerName)}</strong><br>${escapeHtml(invoice.customerEmail)}</div>
      </div>
    </div>
    <table class="component-invoice-table">
      <thead>
        <tr>
          <th>${escapeHtml(i18n.t('settings.purchases.invoice_description'))}</th>
          <th class="component-invoice-text-right">${escapeHtml(i18n.t('settings.purchases.col_amount'))}</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>
            <strong>${escapeHtml(planName)}</strong>
            <div class="component-invoice-table-sub">${escapeHtml(periodName)} &bull; ${escapeHtml(i18n.t('settings.purchases.invoice_payment_method'))}: ${escapeHtml(i18n.t('settings.purchases.invoice_payment_method_stripe'))} (${escapeHtml(invoice.reference)})</div>
          </td>
          <td class="component-invoice-text-right">$${escapeHtml(invoice.amount)} ${escapeHtml(invoice.currency)}</td>
        </tr>
      </tbody>
    </table>
    <div class="component-invoice-totals">
      <div class="component-invoice-totals-row">
        <span>${escapeHtml(i18n.t('settings.purchases.invoice_subtotal'))}</span>
        <span>$${escapeHtml(invoice.amount)} ${escapeHtml(invoice.currency)}</span>
      </div>
      <div class="component-invoice-totals-row">
        <span>${escapeHtml(i18n.t('settings.purchases.invoice_tax'))}</span>
        <span>$0.00 ${escapeHtml(invoice.currency)}</span>
      </div>
      <div class="component-invoice-totals-row component-invoice-grand-total">
        <span>${escapeHtml(i18n.t('settings.purchases.invoice_total'))}</span>
        <span>$${escapeHtml(invoice.amount)} ${escapeHtml(invoice.currency)}</span>
      </div>
    </div>
    <div class="component-invoice-footer">
      ${escapeHtml(i18n.t('settings.purchases.invoice_footer'))}
    </div>
  </div>
</body>
</html>`;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
  printWindow.focus();
}

async function createSettingsPurchasesView(_navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--flush-fill';
  container.setAttribute('data-ref', 'settings-purchases-layout');

  container.innerHTML = `
    <div class="component-block component-block--flush" data-ref="purchases-card">
      <div class="component-block__header" data-ref="purchases-header">
        <div class="component-title-badge" data-ref="purchases-title-badge">
          <h1 class="component-title-badge__text" data-ref="purchases-title">${i18n.t('settings.purchases.title')}</h1>
          <span class="component-badge component-badge--sm is-hidden" data-ref="purchases-selected-badge"></span>
        </div>
        <div class="component-block__actions" data-ref="purchases-header-actions">
          <div class="component-group component-group--actions is-hidden" data-ref="purchases-selection-actions">
            <button type="button" class="component-button component-button--h36 component-button--black" data-ref="btn-download-invoice">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#download"></use></svg>
              <span>${i18n.t('settings.purchases.download_invoice')}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary" data-ref="btn-copy-reference" data-tooltip="${i18n.t('settings.purchases.copy_reference')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#content_copy"></use></svg>
              <span>${i18n.t('settings.purchases.copy_reference')}</span>
            </button>
            <button type="button" class="component-button component-button--h36 component-button--secondary component-button--icon-only" data-ref="btn-clear-selection" data-tooltip="${i18n.t('settings.purchases.deselect')}" aria-label="${i18n.t('settings.purchases.deselect')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
          <button type="button" class="component-button component-button--h40 component-button--icon-only" data-ref="btn-toggle-search" data-tooltip="${i18n.t('common.search')}" aria-label="${i18n.t('common.search')}">
            <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
          </button>
        </div>
      </div>

      <div class="component-floating-search is-hidden" data-ref="purchases-search-toolbar">
        <div class="component-floating-search__inner" data-ref="purchases-search-inner">
          <div class="component-search component-search--floating" data-ref="search-box">
            <div class="component-search__icon" data-ref="search-icon">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#search"></use></svg>
            </div>
            <div class="component-search__input-box" data-ref="search-input-box">
              <input class="component-search__input" data-ref="purchases-search-input" type="text" placeholder="${i18n.t('settings.purchases.search_placeholder')}" maxlength="100" autocomplete="off" />
            </div>
            <button type="button" class="component-button component-button--h34 component-button--icon-only is-hidden" data-ref="btn-clear-search" aria-label="${i18n.t('common.clear_search')}">
              <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#close"></use></svg>
            </button>
          </div>
        </div>
      </div>

      <div class="component-block__scrollable" data-ref="purchases-scrollable">
        <div class="component-table-wrapper component-table-wrapper--flush" data-ref="purchases-table-wrapper">
          <table class="component-table component-table--flush" data-ref="purchases-table">
            <thead class="component-table__head" data-ref="purchases-thead">
              <tr>
                <th class="component-table__cell--pl20" data-ref="th-plan">${i18n.t('settings.purchases.col_plan')}</th>
                <th data-ref="th-period">${i18n.t('settings.purchases.col_period')}</th>
                <th data-ref="th-amount">${i18n.t('settings.purchases.col_amount')}</th>
                <th data-ref="th-status">${i18n.t('settings.purchases.col_status')}</th>
                <th data-ref="th-date">${i18n.t('settings.purchases.col_date')}</th>
                <th class="component-table__cell--pr20" data-ref="th-reference">${i18n.t('settings.purchases.col_reference')}</th>
              </tr>
            </thead>
            <tbody class="component-table__body" data-ref="purchases-tbody">
            </tbody>
          </table>
          <div class="component-infinite-sentinel is-hidden" data-ref="purchases-sentinel"></div>
        </div>
      </div>
    </div>
  `;

  const tbody = container.querySelector<HTMLElement>('[data-ref="purchases-tbody"]');
  const tableEl = container.querySelector<HTMLElement>('[data-ref="purchases-table"]');
  const tableWrapper = container.querySelector<HTMLElement>('[data-ref="purchases-table-wrapper"]');
  const scrollableEl = container.querySelector<HTMLElement>('[data-ref="purchases-scrollable"]');
  const sentinelEl = container.querySelector<HTMLElement>('[data-ref="purchases-sentinel"]');
  const searchInput = container.querySelector<HTMLInputElement>('[data-ref="purchases-search-input"]');
  const btnClearSearch = container.querySelector<HTMLElement>('[data-ref="btn-clear-search"]');
  const btnToggleSearch = container.querySelector<HTMLButtonElement>('[data-ref="btn-toggle-search"]');
  const searchToolbar = container.querySelector<HTMLElement>('[data-ref="purchases-search-toolbar"]');
  const selectedBadge = container.querySelector<HTMLElement>('[data-ref="purchases-selected-badge"]');
  const selectionActions = container.querySelector<HTMLElement>('[data-ref="purchases-selection-actions"]');
  const btnDownloadInvoice = container.querySelector<HTMLButtonElement>('[data-ref="btn-download-invoice"]');
  const btnCopyReference = container.querySelector<HTMLButtonElement>('[data-ref="btn-copy-reference"]');
  const btnClearSelection = container.querySelector<HTMLButtonElement>('[data-ref="btn-clear-selection"]');

  const PURCHASES_PAGE_SIZE = 25;
  let allPurchases: PurchaseRecord[] = [];
  let selectedPurchaseId: number | string | null = null;
  let hasMore = false;
  let activeSearchQuery = '';
  let requestSeq = 0;
  let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  const syncSelectedRowClasses = () => {
    if (!tbody) return;
    tbody.querySelectorAll<HTMLTableRowElement>('tr[data-purchase-id]').forEach((row) => {
      const rowId = row.getAttribute('data-purchase-id');
      row.classList.toggle('is-selected', selectedPurchaseId !== null && String(selectedPurchaseId) === rowId);
    });
  };

  tbody?.addEventListener('click', (e: MouseEvent) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLTableRowElement>('tr[data-purchase-id]');
    if (!row) return;
    const rawId = row.getAttribute('data-purchase-id');
    const matched = allPurchases.find((p) => String(p.id) === rawId);
    if (!matched || matched.id === undefined) return;
    selectedPurchaseId = selectedPurchaseId === matched.id ? null : matched.id;
    updateSelectionUI();
    syncSelectedRowClasses();
  });

  const updateSelectionUI = () => {
    if (selectedPurchaseId !== null) {
      if (selectedBadge) {
        selectedBadge.textContent = i18n.t('settings.purchases.selected_count', { count: 1 });
        selectedBadge.classList.remove('is-hidden');
      }
      selectionActions?.classList.remove('is-hidden');
      btnToggleSearch?.classList.add('is-hidden');
    } else {
      selectedBadge?.classList.add('is-hidden');
      selectionActions?.classList.add('is-hidden');
      btnToggleSearch?.classList.remove('is-hidden');
    }
    renderIcons(container);
  };

  btnToggleSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (!searchToolbar) return;
    const isClosed = searchToolbar.classList.contains('is-hidden');
    searchToolbar.classList.toggle('is-hidden', !isClosed);
    if (isClosed && searchInput) {
      setTimeout(() => searchInput.focus(), 50);
    }
  });

  const hideSearchToolbar = () => {
    if (!searchToolbar) return;
    searchToolbar.classList.add('is-hidden');
    if (searchInput && searchInput.value) {
      searchInput.value = '';
      btnClearSearch?.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadPurchasesPage(true);
    }
  };

  container.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (selectedPurchaseId !== null) {
        selectedPurchaseId = null;
        updateSelectionUI();
        syncSelectedRowClasses();
      } else if (searchToolbar && !searchToolbar.classList.contains('is-hidden')) {
        hideSearchToolbar();
      }
    }
  });

  btnClearSearch?.addEventListener('click', (e) => {
    e.preventDefault();
    if (searchInput) {
      searchInput.value = '';
      btnClearSearch.classList.add('is-hidden');
      activeSearchQuery = '';
      void loadPurchasesPage(true);
      searchInput.focus();
    }
  });

  btnClearSelection?.addEventListener('click', (e) => {
    e.preventDefault();
    selectedPurchaseId = null;
    updateSelectionUI();
    syncSelectedRowClasses();
  });

  btnCopyReference?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (selectedPurchaseId === null) return;
    const purchase = allPurchases.find((p) => p.id === selectedPurchaseId);
    if (!purchase) return;

    const refId = String(
      purchase.stripe_subscription_id ||
      purchase.stripe_payment_intent_id ||
      purchase.stripe_session_id ||
      `#${purchase.id}` ||
      ''
    );

    if (refId) {
      try {
        await navigator.clipboard.writeText(refId);
        toast.success(i18n.t('common.copied'));
      } catch {
        toast.error(i18n.t('common.error'));
      }
    }
  });

  let isDownloadingInvoice = false;

  btnDownloadInvoice?.addEventListener('click', async (e) => {
    e.preventDefault();
    if (selectedPurchaseId === null || isDownloadingInvoice) return;

    isDownloadingInvoice = true;
    btnDownloadInvoice.disabled = true;
    try {
      const res = await getApi(`/api/subscription/invoice/${selectedPurchaseId}`);
      if (!res.ok || !res.invoice) {
        toast.error(i18n.t('settings.purchases.invoice_error'));
        return;
      }

      openInvoicePrintWindow(res.invoice);
      toast.success(i18n.t('settings.purchases.invoice_downloaded'));
    } catch {
      toast.error(i18n.t('settings.purchases.invoice_error'));
    } finally {
      isDownloadingInvoice = false;
      btnDownloadInvoice.disabled = false;
    }
  });

  searchInput?.addEventListener('input', () => {
    const query = searchInput.value.trim();
    if (btnClearSearch) {
      btnClearSearch.classList.toggle('is-hidden', query.length === 0);
    }
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
    }
    searchDebounceTimer = setTimeout(() => {
      activeSearchQuery = query;
      void loadPurchasesPage(true);
    }, 250);
  });

  const buildPurchaseRow = (p: PurchaseRecord): HTMLTableRowElement => {
    const isSelected = selectedPurchaseId === p.id;
    const row = document.createElement('tr');
    row.className = `component-table__row component-cursor-pointer${isSelected ? ' is-selected' : ''}`;
    row.setAttribute('data-ref', `purchase-row-${p.id}`);
    row.setAttribute('data-purchase-id', String(p.id ?? ''));

    const planName = getPlanLabel(p.plan_id);
    const periodName = getPeriodLabel(p.billing_period, p.plan_id, p.canvas_name, p.pixel_count);
    const amount = Number(p.amount_total || 0).toFixed(2);
    const currency = (p.currency || 'USD').toUpperCase();

    let dateFormatted = '—';
    if (p.created_at) {
      try {
        const d = new Date(p.created_at);
        dateFormatted = d.toLocaleDateString(undefined, {
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          month: 'short',
          year: 'numeric',
        });
      } catch (_) {}
    }

    const statusKey = `settings.purchases.status_${p.status || 'active'}`;
    const statusText = i18n.t(statusKey) !== statusKey ? i18n.t(statusKey) : (p.status || i18n.t('settings.purchases.status_active'));

    const refId = String(
      p.stripe_subscription_id ||
      p.stripe_payment_intent_id ||
      p.stripe_session_id ||
      `#${p.id}`
    );
    const shortRef = refId.length > 20 ? `${refId.slice(0, 10)}...${refId.slice(-6)}` : refId;

    row.innerHTML = `
      <td class="component-table__cell component-table__cell--pl20" data-ref="cell-plan-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-plan-${p.id}">${escapeHtml(planName)}</span>
      </td>
      <td class="component-table__cell" data-ref="cell-period-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-period-${p.id}">${escapeHtml(periodName)}</span>
      </td>
      <td class="component-table__cell" data-ref="cell-amount-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-amount-${p.id}">$${escapeHtml(amount)} ${escapeHtml(currency)}</span>
      </td>
      <td class="component-table__cell" data-ref="cell-status-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-status-${p.id}">${escapeHtml(statusText)}</span>
      </td>
      <td class="component-table__cell" data-ref="cell-date-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-date-${p.id}">${escapeHtml(dateFormatted)}</span>
      </td>
      <td class="component-table__cell component-table__cell--pr20" data-ref="cell-ref-${p.id}">
        <span class="component-badge component-badge--sm" data-ref="text-ref-${p.id}" data-tooltip="${escapeHtml(refId)}">${escapeHtml(shortRef)}</span>
      </td>
    `;

    return row;
  };

  const renderRows = (purchases: PurchaseRecord[], append: boolean, isSearchResult = false) => {
    if (!tbody) return;

    if (!append && purchases.length === 0) {
      tbody.innerHTML = '';
      tableEl?.classList.add('is-hidden');
      if (tableWrapper) {
        renderEmptyState({
          container: tableWrapper,
          dataRef: 'purchases-empty-state',
          desc: isSearchResult
            ? i18n.t('settings.purchases.search_no_results')
            : i18n.t('settings.purchases.empty_desc'),
          graphicType: isSearchResult ? 'search' : 'purchases',
          isTable: true,
          title: isSearchResult
            ? i18n.t('common.search')
            : i18n.t('settings.purchases.empty_title'),
        });
      }
      selectedPurchaseId = null;
      updateSelectionUI();
      return;
    }

    tableEl?.classList.remove('is-hidden');
    if (tableWrapper) {
      removeEmptyState(tableWrapper, 'purchases-empty-state');
    }

    if (!append) {
      tbody.innerHTML = '';
    }

    const fragment = document.createDocumentFragment();
    purchases.forEach((p) => {
      fragment.appendChild(buildPurchaseRow(p));
    });
    tbody.appendChild(fragment);
  };

  const scrollController = setupInfiniteScroll({
    hasMore: () => hasMore,
    loadingText: i18n.t('common.loading'),
    onLoadMore: async () => {
      await loadPurchasesPage(false);
    },
    root: scrollableEl,
    sentinel: sentinelEl,
  });

  const loadPurchasesPage = async (reset: boolean) => {
    const currentSeq = reset ? ++requestSeq : requestSeq;
    const reqOffset = reset ? 0 : allPurchases.length;
    if (reset) {
      hasMore = false;
    }
    try {
      const searchParam = activeSearchQuery ? `&search=${encodeURIComponent(activeSearchQuery)}` : '';
      const res = await getApi(`/api/subscription/purchases?limit=${PURCHASES_PAGE_SIZE}&offset=${reqOffset}${searchParam}`);
      if (currentSeq !== requestSeq) return;
      const batch: PurchaseRecord[] = res.purchases || [];
      if (reset) {
        allPurchases = [...batch];
        renderRows(allPurchases, false, Boolean(activeSearchQuery));
        hasMore = Boolean(res.hasMore);
      } else {
        const seenIds = new Set(allPurchases.map((p) => String(p.id)));
        const incoming = batch.filter((p) => !seenIds.has(String(p.id)));
        if (incoming.length > 0) {
          allPurchases.push(...incoming);
          renderRows(incoming, true, Boolean(activeSearchQuery));
        }
        hasMore = Boolean(res.hasMore) && incoming.length > 0;
      }
    } catch (_) {
      if (currentSeq !== requestSeq) return;
      if (reset) {
        allPurchases = [];
        renderRows([], false, Boolean(activeSearchQuery));
      }
      hasMore = false;
    }
    scrollController.refresh();
  };

  const handleDocumentClick = (e: MouseEvent) => {
    if (!container.isConnected) {
      document.removeEventListener('click', handleDocumentClick);
      return;
    }
    if (!searchToolbar || searchToolbar.classList.contains('is-hidden')) return;
    const target = e.target as Node | null;
    if (!target) return;
    if (!searchToolbar.contains(target) && !btnToggleSearch?.contains(target)) {
      searchToolbar.classList.add('is-hidden');
    }
  };
  document.addEventListener('click', handleDocumentClick);

  registerViewCleanup(container, () => {
    scrollController.destroy();
    if (searchDebounceTimer) {
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = null;
    }
    document.removeEventListener('click', handleDocumentClick);
  });

  renderIcons(container);
  await loadPurchasesPage(true);

  return container;
}

export {
  createSettingsPurchasesView
};

export type {
  InvoiceData,
  PurchaseRecord
};
