import { adminContextService } from '../services/admin-context.service.js';
import { escapeHtml, registerViewCleanup, removeEmptyState, renderEmptyState, setupInfiniteScroll } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';

interface BillingUserRef {
  email: string;
  username: string;
}

interface BillingSubscriptionRow {
  amount: number;
  billingPeriod: string;
  billingType: string;
  cancelAtPeriodEnd: boolean;
  createdAt: string;
  currency: string;
  currentPeriodEnd: string | null;
  id: number;
  planId: string;
  status: string;
  user: BillingUserRef;
  userId: number;
}

interface BillingPurchaseRow {
  amountTotal: number;
  billingPeriod: string;
  billingType: string;
  createdAt: string;
  currency: string;
  id: number;
  planId: string;
  reference: string;
  status: string;
  user: BillingUserRef;
  userId: number;
}

interface BillingSummaryData {
  activeSubscriptions: number;
  proUsers: number;
  totalPurchases: number;
  totalRevenue: number;
}

function formatStatusLabel(status: string): string {
  const key = `admin.statuses.${status}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : status;
}

function formatPeriodLabel(period: string): string {
  const key = `admin.billing.period_${period}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : period;
}

function formatDateValue(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(i18n.getLanguage(), {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

async function createBillingView(): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--dashboard';
  container.setAttribute('data-ref', 'admin-billing-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';

  container.innerHTML = `
    <div class="component-header component-header--row" data-ref="billing-header">
      <div class="component-header__text">
        <h1 class="component-title" data-ref="billing-title">${escapeHtml(i18n.t('admin.billing.title'))}</h1>
        <p class="component-subtitle" data-ref="billing-subtitle">${escapeHtml(i18n.t('admin.billing.subtitle'))}</p>
      </div>
    </div>
    <div data-ref="billing-content"></div>
  `;

  const BILLING_PAGE_SIZE = 25;
  const contentHost = container.querySelector<HTMLElement>('[data-ref="billing-content"]');
  if (!contentHost) return container;

  const buildSubRowsHtml = (rows: BillingSubscriptionRow[]) => rows.map((row) => `
    <tr>
      <td class="component-table__cell--truncate">
        <div class="component-table__badge-stack">
          <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.user.username)}">${escapeHtml(row.user.username)}</span>
          <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.user.email)}">${escapeHtml(row.user.email)}</span>
        </div>
      </td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(row.planId)}</span></td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(formatPeriodLabel(row.billingPeriod))}</span></td>
      <td><span class="component-badge component-badge--sm">$${Number(row.amount || 0).toFixed(2)} ${escapeHtml(String(row.currency || '').toUpperCase())}</span></td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(formatStatusLabel(row.status))}</span></td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateValue(row.createdAt))}</span></td>
    </tr>
  `).join('');

  const buildPurchaseRowsHtml = (rows: BillingPurchaseRow[]) => rows.map((row) => `
    <tr>
      <td class="component-table__cell--truncate">
        <div class="component-table__badge-stack">
          <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.user.username)}">${escapeHtml(row.user.username)}</span>
          <span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.user.email)}">${escapeHtml(row.user.email)}</span>
        </div>
      </td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(row.planId)}</span></td>
      <td class="component-table__cell--truncate"><span class="component-badge component-badge--sm component-badge--truncate" title="${escapeHtml(row.reference)}">${escapeHtml(row.reference)}</span></td>
      <td><span class="component-badge component-badge--sm">$${Number(row.amountTotal || 0).toFixed(2)} ${escapeHtml(String(row.currency || '').toUpperCase())}</span></td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(formatStatusLabel(row.status))}</span></td>
      <td><span class="component-badge component-badge--sm">${escapeHtml(formatDateValue(row.createdAt))}</span></td>
    </tr>
  `).join('');

  try {
    const res = await getApi<{
      hasMorePurchases?: boolean;
      hasMoreSubscriptions?: boolean;
      ok?: boolean;
      purchases?: BillingPurchaseRow[];
      subscriptions?: BillingSubscriptionRow[];
      summary?: BillingSummaryData;
    }>(`/api/admin/billing?app=${encodeURIComponent(scopeCode)}&subsLimit=${BILLING_PAGE_SIZE}&subsOffset=0&purchasesLimit=${BILLING_PAGE_SIZE}&purchasesOffset=0`);

    if (!res.ok || !res.summary) {
      renderEmptyState({
        container: contentHost,
        dataRef: 'billing-empty-state',
        desc: i18n.t('admin.billing.empty_desc'),
        graphicType: 'billing',
        title: i18n.t('admin.billing.empty_title'),
      });
      return container;
    }

    removeEmptyState(contentHost, 'billing-empty-state');
    const s = res.summary;
    const subs = Array.isArray(res.subscriptions) ? [...res.subscriptions] : [];
    const purchases = Array.isArray(res.purchases) ? [...res.purchases] : [];
    let hasMoreSubs = Boolean(res.hasMoreSubscriptions);
    let hasMorePurchases = Boolean(res.hasMorePurchases);

    contentHost.innerHTML = `
      <div class="component-form-stack">
        <div class="component-stat-grid" data-ref="billing-kpis">
          <div class="component-stat-card">
            <div class="component-stat-card__header">
              <span class="component-stat-card__label">${escapeHtml(i18n.t('admin.billing.kpi_active_subs'))}</span>
              <div class="component-stat-card__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#credit_card"></use></svg></div>
            </div>
            <div class="component-stat-card__value">${escapeHtml(String(s.activeSubscriptions))}</div>
          </div>
          <div class="component-stat-card">
            <div class="component-stat-card__header">
              <span class="component-stat-card__label">${escapeHtml(i18n.t('admin.billing.kpi_pro_users'))}</span>
              <div class="component-stat-card__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#star"></use></svg></div>
            </div>
            <div class="component-stat-card__value">${escapeHtml(String(s.proUsers))}</div>
          </div>
          <div class="component-stat-card">
            <div class="component-stat-card__header">
              <span class="component-stat-card__label">${escapeHtml(i18n.t('admin.billing.kpi_purchases'))}</span>
              <div class="component-stat-card__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#receipt_long"></use></svg></div>
            </div>
            <div class="component-stat-card__value">${escapeHtml(String(s.totalPurchases))}</div>
          </div>
          <div class="component-stat-card">
            <div class="component-stat-card__header">
              <span class="component-stat-card__label">${escapeHtml(i18n.t('admin.billing.kpi_revenue'))}</span>
              <div class="component-stat-card__icon"><svg class="component-icon" aria-hidden="true"><use href="/icons.svg#credit_card"></use></svg></div>
            </div>
            <div class="component-stat-card__value">$${Number(s.totalRevenue || 0).toFixed(2)}</div>
          </div>
        </div>

        <div class="component-group">
          <div class="component-item component-item--stacked">
            <h2 class="component-item__title">${escapeHtml(i18n.t('admin.billing.subscriptions_title'))}</h2>
          </div>
        </div>
        <div class="component-table-wrapper" data-ref="billing-subs-wrapper">
          <table class="component-table" data-ref="billing-subs-table">
            <thead>
              <tr>
                <th>${escapeHtml(i18n.t('admin.billing.col_user'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_plan'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_period'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_amount'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_status'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_date'))}</th>
              </tr>
            </thead>
            <tbody data-ref="billing-subs-tbody">
              ${buildSubRowsHtml(subs)}
            </tbody>
          </table>
          <div class="component-infinite-sentinel is-hidden" data-ref="billing-subs-sentinel"></div>
        </div>

        <div class="component-group">
          <div class="component-item component-item--stacked">
            <h2 class="component-item__title">${escapeHtml(i18n.t('admin.billing.purchases_title'))}</h2>
          </div>
        </div>
        <div class="component-table-wrapper" data-ref="billing-purchases-wrapper">
          <table class="component-table" data-ref="billing-purchases-table">
            <thead>
              <tr>
                <th>${escapeHtml(i18n.t('admin.billing.col_user'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_plan'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_reference'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_amount'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_status'))}</th>
                <th>${escapeHtml(i18n.t('admin.billing.col_date'))}</th>
              </tr>
            </thead>
            <tbody data-ref="billing-purchases-tbody">
              ${buildPurchaseRowsHtml(purchases)}
            </tbody>
          </table>
          <div class="component-infinite-sentinel is-hidden" data-ref="billing-purchases-sentinel"></div>
        </div>
      </div>
    `;

    const scrollRoot = document.querySelector<HTMLElement>('[data-ref="scrollable-body"]');
    const subsTbody = contentHost.querySelector<HTMLElement>('[data-ref="billing-subs-tbody"]');
    const purchasesTbody = contentHost.querySelector<HTMLElement>('[data-ref="billing-purchases-tbody"]');
    const subsSentinel = contentHost.querySelector<HTMLElement>('[data-ref="billing-subs-sentinel"]');
    const purchasesSentinel = contentHost.querySelector<HTMLElement>('[data-ref="billing-purchases-sentinel"]');

    const subsScrollController = setupInfiniteScroll({
      hasMore: () => hasMoreSubs,
      loadingText: i18n.t('common.loading'),
      onLoadMore: async () => {
        if (!hasMoreSubs) return;
        try {
          const nextRes = await getApi<{ hasMoreSubscriptions?: boolean; ok?: boolean; subscriptions?: BillingSubscriptionRow[] }>(
            `/api/admin/billing?app=${encodeURIComponent(scopeCode)}&subsLimit=${BILLING_PAGE_SIZE}&subsOffset=${subs.length}&purchasesLimit=1&purchasesOffset=0`
          );
          if (!nextRes.ok) {
            hasMoreSubs = false;
            return;
          }
          const seen = new Set(subs.map((item) => item.id));
          const incoming = (nextRes.subscriptions || []).filter((item) => !seen.has(item.id));
          if (incoming.length > 0) {
            subs.push(...incoming);
            subsTbody?.insertAdjacentHTML('beforeend', buildSubRowsHtml(incoming));
          }
          hasMoreSubs = Boolean(nextRes.hasMoreSubscriptions) && incoming.length > 0;
        } catch {
          hasMoreSubs = false;
        }
      },
      root: scrollRoot,
      sentinel: subsSentinel,
    });

    const purchasesScrollController = setupInfiniteScroll({
      hasMore: () => hasMorePurchases,
      loadingText: i18n.t('common.loading'),
      onLoadMore: async () => {
        if (!hasMorePurchases) return;
        try {
          const nextRes = await getApi<{ hasMorePurchases?: boolean; ok?: boolean; purchases?: BillingPurchaseRow[] }>(
            `/api/admin/billing?app=${encodeURIComponent(scopeCode)}&subsLimit=1&subsOffset=0&purchasesLimit=${BILLING_PAGE_SIZE}&purchasesOffset=${purchases.length}`
          );
          if (!nextRes.ok) {
            hasMorePurchases = false;
            return;
          }
          const seen = new Set(purchases.map((item) => item.id));
          const incoming = (nextRes.purchases || []).filter((item) => !seen.has(item.id));
          if (incoming.length > 0) {
            purchases.push(...incoming);
            purchasesTbody?.insertAdjacentHTML('beforeend', buildPurchaseRowsHtml(incoming));
          }
          hasMorePurchases = Boolean(nextRes.hasMorePurchases) && incoming.length > 0;
        } catch {
          hasMorePurchases = false;
        }
      },
      root: scrollRoot,
      sentinel: purchasesSentinel,
    });

    registerViewCleanup(container, () => {
      subsScrollController.destroy();
      purchasesScrollController.destroy();
    });

    subsScrollController.refresh();
    purchasesScrollController.refresh();
  } catch {
    renderEmptyState({
      container: contentHost,
      dataRef: 'billing-empty-state',
      desc: i18n.t('admin.billing.empty_desc'),
      graphicType: 'error',
      title: i18n.t('admin.billing.empty_title'),
    });
  }

  return container;
}

export {
  createBillingView
};
