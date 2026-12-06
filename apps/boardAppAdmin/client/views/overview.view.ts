import { adminContextService } from '../services/admin-context.service.js';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import { escapeHtml, registerViewCleanup } from '../utils/dom.util.js';
import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';

Chart.register(
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip
);

interface StatCardSpec {
  icon: string;
  label: string;
  meta: string;
  value: string;
}

interface OverviewChartsPayload {
  activity14d?: {
    audit: number[];
    labels: string[];
    users: number[];
  };
  auditActions?: Array<{
    action: string;
    total: number;
  }>;
  roleDistribution?: Array<{
    code: string;
    count: number;
    name: string;
  }>;
  userStatus?: {
    active: number;
    disabled: number;
    suspended: number;
  };
}

interface OverviewPayload {
  activeUsers?: number;
  appName?: string;
  billingMetrics?: {
    activeSubscriptions: number;
    proUsers: number;
    totalPurchases: number;
    totalRevenue: number;
  } | null;
  charts?: OverviewChartsPayload;
  disabledUsers?: number;
  effectiveAssignments?: number;
  enabledPages?: number;
  publicApps?: number;
  scope?: string;
  suspendedUsers?: number;
  totalApps?: number;
  totalAssignments?: number;
  totalAuditEvents?: number;
  totalRoles?: number;
  totalUsers?: number;
}

function renderStatCard(stat: StatCardSpec): string {
  return `
    <div class="component-stat-card" data-ref="overview-stat-card">
      <div class="component-stat-card__header">
        <span class="component-stat-card__label">${escapeHtml(stat.label)}</span>
        <div class="component-stat-card__icon">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg#${escapeHtml(stat.icon)}"></use></svg>
        </div>
      </div>
      <div class="component-stat-card__value">${escapeHtml(stat.value)}</div>
      <div class="component-stat-card__meta">${escapeHtml(stat.meta)}</div>
    </div>
  `;
}

function formatDayLabel(isoDay: string): string {
  try {
    const parsed = new Date(`${isoDay}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime())) return isoDay;
    return parsed.toLocaleDateString(i18n.getLanguage(), {
      day: '2-digit',
      month: 'short',
      timeZone: 'UTC',
    });
  } catch {
    return isoDay;
  }
}

function formatRoleChartLabel(roleCode: string, fallbackName: string): string {
  const key = `roles.${roleCode}`;
  const translated = i18n.t(key);
  return translated && translated !== key ? translated : fallbackName;
}

function getChartThemePalette() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  return {
    auditFill: isDark ? 'rgba(96, 165, 250, 0.16)' : 'rgba(37, 99, 235, 0.12)',
    auditStroke: isDark ? '#60a5fa' : '#2563eb',
    barFill: isDark ? 'rgba(244, 244, 245, 0.85)' : 'rgba(17, 24, 39, 0.85)',
    barSecondaryFill: isDark ? 'rgba(96, 165, 250, 0.8)' : 'rgba(37, 99, 235, 0.82)',
    dangerColor: isDark ? '#f87171' : '#dc2626',
    gridColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(17, 24, 39, 0.08)',
    surfaceBorder: isDark ? '#18181b' : '#ffffff',
    textPrimary: isDark ? '#f4f4f5' : '#111827',
    textSecondary: isDark ? '#a1a1aa' : '#6b7280',
    usersFill: isDark ? 'rgba(52, 211, 153, 0.16)' : 'rgba(16, 185, 129, 0.12)',
    usersStroke: isDark ? '#34d399' : '#059669',
    warningColor: isDark ? '#fbbf24' : '#d97706',
  };
}

async function createOverviewView(onNavigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--dashboard';
  container.setAttribute('data-ref', 'admin-overview-layout');

  const scope = adminContextService.getActiveScope();
  const scopeCode = scope?.code || 'global';
  const scopeName = scope?.isGlobal ? i18n.t('admin.topbar.global_scope') : (scope?.name || '');

  container.innerHTML = `
    <div class="component-block component-block--header" data-ref="header-block">
      <a class="component-brand" data-ref="header-logo-link" href="/" aria-label="${escapeHtml(i18n.t('home.brand_name'))}">
        <span class="component-brand__text" data-ref="brand-text">${escapeHtml(i18n.t('home.brand_prefix'))}<span class="component-brand__accent">${escapeHtml(i18n.t('home.brand_suffix'))}</span></span>
      </a>
    </div>

    <div class="component-stat-grid" data-ref="overview-stats"></div>

    <div class="component-chart-grid" data-ref="overview-charts-grid">
      <div class="component-chart-card" data-ref="chart-card-activity">
        <div class="component-chart-card__header">
          <h2 class="component-chart-card__title">${escapeHtml(i18n.t('admin.overview.chart_activity_title'))}</h2>
          <p class="component-chart-card__subtitle">${escapeHtml(i18n.t('admin.overview.chart_activity_subtitle'))}</p>
        </div>
        <div class="component-chart-card__canvas-wrap" data-ref="chart-wrap-activity">
          <canvas data-ref="chart-canvas-activity"></canvas>
        </div>
      </div>

      <div class="component-chart-card" data-ref="chart-card-user-status">
        <div class="component-chart-card__header">
          <h2 class="component-chart-card__title">${escapeHtml(i18n.t('admin.overview.chart_user_status_title'))}</h2>
          <p class="component-chart-card__subtitle">${escapeHtml(i18n.t('admin.overview.chart_user_status_subtitle'))}</p>
        </div>
        <div class="component-chart-card__canvas-wrap" data-ref="chart-wrap-user-status">
          <canvas data-ref="chart-canvas-user-status"></canvas>
        </div>
      </div>

      <div class="component-chart-card" data-ref="chart-card-roles">
        <div class="component-chart-card__header">
          <h2 class="component-chart-card__title">${escapeHtml(i18n.t('admin.overview.chart_roles_title'))}</h2>
          <p class="component-chart-card__subtitle">${escapeHtml(i18n.t('admin.overview.chart_roles_subtitle'))}</p>
        </div>
        <div class="component-chart-card__canvas-wrap" data-ref="chart-wrap-roles">
          <canvas data-ref="chart-canvas-roles"></canvas>
        </div>
      </div>

      <div class="component-chart-card" data-ref="chart-card-audit-actions">
        <div class="component-chart-card__header">
          <h2 class="component-chart-card__title">${escapeHtml(i18n.t('admin.overview.chart_audit_actions_title'))}</h2>
          <p class="component-chart-card__subtitle">${escapeHtml(i18n.t('admin.overview.chart_audit_actions_subtitle'))}</p>
        </div>
        <div class="component-chart-card__canvas-wrap" data-ref="chart-wrap-audit-actions">
          <canvas data-ref="chart-canvas-audit-actions"></canvas>
        </div>
      </div>
    </div>
  `;

  const logoLink = container.querySelector<HTMLAnchorElement>('[data-ref="header-logo-link"]');
  logoLink?.addEventListener('click', (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onNavigate('/');
  });

  const statsEl = container.querySelector<HTMLElement>('[data-ref="overview-stats"]');
  const activityWrap = container.querySelector<HTMLElement>('[data-ref="chart-wrap-activity"]');
  const userStatusWrap = container.querySelector<HTMLElement>('[data-ref="chart-wrap-user-status"]');
  const rolesWrap = container.querySelector<HTMLElement>('[data-ref="chart-wrap-roles"]');
  const auditActionsWrap = container.querySelector<HTMLElement>('[data-ref="chart-wrap-audit-actions"]');

  let chartInstances: Chart[] = [];
  let cachedOverview: OverviewPayload | null = null;

  const destroyCharts = () => {
    for (const instance of chartInstances) {
      try {
        instance.destroy();
      } catch {}
    }
    chartInstances = [];
  };

  const resetCanvas = (wrap: HTMLElement | null, dataRef: string): HTMLCanvasElement | null => {
    if (!wrap) return null;
    wrap.innerHTML = `<canvas data-ref="${escapeHtml(dataRef)}"></canvas>`;
    return wrap.querySelector<HTMLCanvasElement>(`canvas[data-ref="${dataRef}"]`);
  };

  const renderEmptyChartMessage = (wrap: HTMLElement | null) => {
    if (!wrap) return;
    wrap.innerHTML = `<div class="component-chart-card__empty">${escapeHtml(i18n.t('admin.overview.chart_empty'))}</div>`;
  };

  const renderCharts = () => {
    destroyCharts();
    const charts = cachedOverview?.charts;
    if (!charts) return;

    const palette = getChartThemePalette();

    const activitySeries = charts.activity14d;
    if (activitySeries && activitySeries.labels.length > 0) {
      const canvas = resetCanvas(activityWrap, 'chart-canvas-activity');
      if (canvas) {
        chartInstances.push(
          new Chart(canvas, {
            data: {
              datasets: [
                {
                  backgroundColor: palette.usersFill,
                  borderColor: palette.usersStroke,
                  borderWidth: 2,
                  data: activitySeries.users,
                  fill: true,
                  label: i18n.t('admin.overview.chart_series_users'),
                  pointRadius: 3,
                  tension: 0.32,
                },
                {
                  backgroundColor: palette.auditFill,
                  borderColor: palette.auditStroke,
                  borderWidth: 2,
                  data: activitySeries.audit,
                  fill: true,
                  label: i18n.t('admin.overview.chart_series_audit'),
                  pointRadius: 3,
                  tension: 0.32,
                },
              ],
              labels: activitySeries.labels.map(formatDayLabel),
            },
            options: {
              interaction: {
                intersect: false,
                mode: 'index',
              },
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  labels: {
                    boxWidth: 10,
                    color: palette.textSecondary,
                    usePointStyle: true,
                  },
                },
              },
              responsive: true,
              scales: {
                x: {
                  grid: {
                    display: false,
                  },
                  ticks: {
                    color: palette.textSecondary,
                    maxRotation: 0,
                  },
                },
                y: {
                  beginAtZero: true,
                  grid: {
                    color: palette.gridColor,
                  },
                  ticks: {
                    color: palette.textSecondary,
                    precision: 0,
                  },
                },
              },
            },
            type: 'line',
          })
        );
      }
    } else {
      renderEmptyChartMessage(activityWrap);
    }

    const statusData = charts.userStatus;
    const statusTotal = statusData
      ? statusData.active + statusData.suspended + statusData.disabled
      : 0;
    if (statusData && statusTotal > 0) {
      const canvas = resetCanvas(userStatusWrap, 'chart-canvas-user-status');
      if (canvas) {
        const thirdLabel = scope?.isGlobal
          ? i18n.t('admin.statuses.disabled')
          : i18n.t('admin.statuses.revoked');
        chartInstances.push(
          new Chart(canvas, {
            data: {
              datasets: [
                {
                  backgroundColor: [palette.usersStroke, palette.warningColor, palette.dangerColor],
                  borderColor: palette.surfaceBorder,
                  borderWidth: 2,
                  data: [statusData.active, statusData.suspended, statusData.disabled],
                },
              ],
              labels: [
                i18n.t('admin.statuses.active'),
                i18n.t('admin.statuses.suspended'),
                thirdLabel,
              ],
            },
            options: {
              cutout: '64%',
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  labels: {
                    boxWidth: 10,
                    color: palette.textSecondary,
                    usePointStyle: true,
                  },
                  position: 'bottom',
                },
              },
              responsive: true,
            },
            type: 'doughnut',
          })
        );
      }
    } else {
      renderEmptyChartMessage(userStatusWrap);
    }

    const roleDist = charts.roleDistribution || [];
    if (roleDist.length > 0) {
      const canvas = resetCanvas(rolesWrap, 'chart-canvas-roles');
      if (canvas) {
        chartInstances.push(
          new Chart(canvas, {
            data: {
              datasets: [
                {
                  backgroundColor: palette.barFill,
                  borderRadius: 6,
                  data: roleDist.map((item) => item.count),
                  label: i18n.t('admin.roles.col_users'),
                },
              ],
              labels: roleDist.map((item) => formatRoleChartLabel(item.code, item.name)),
            },
            options: {
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  display: false,
                },
              },
              responsive: true,
              scales: {
                x: {
                  grid: {
                    display: false,
                  },
                  ticks: {
                    color: palette.textSecondary,
                  },
                },
                y: {
                  beginAtZero: true,
                  grid: {
                    color: palette.gridColor,
                  },
                  ticks: {
                    color: palette.textSecondary,
                    precision: 0,
                  },
                },
              },
            },
            type: 'bar',
          })
        );
      }
    } else {
      renderEmptyChartMessage(rolesWrap);
    }

    const auditActions = charts.auditActions || [];
    if (auditActions.length > 0) {
      const canvas = resetCanvas(auditActionsWrap, 'chart-canvas-audit-actions');
      if (canvas) {
        chartInstances.push(
          new Chart(canvas, {
            data: {
              datasets: [
                {
                  backgroundColor: palette.barSecondaryFill,
                  borderRadius: 6,
                  data: auditActions.map((item) => item.total),
                  label: i18n.t('admin.overview.chart_series_audit'),
                },
              ],
              labels: auditActions.map((item) => item.action),
            },
            options: {
              indexAxis: 'y',
              maintainAspectRatio: false,
              plugins: {
                legend: {
                  display: false,
                },
              },
              responsive: true,
              scales: {
                x: {
                  beginAtZero: true,
                  grid: {
                    color: palette.gridColor,
                  },
                  ticks: {
                    color: palette.textSecondary,
                    precision: 0,
                  },
                },
                y: {
                  grid: {
                    display: false,
                  },
                  ticks: {
                    color: palette.textSecondary,
                  },
                },
              },
            },
            type: 'bar',
          })
        );
      }
    } else {
      renderEmptyChartMessage(auditActionsWrap);
    }
  };

  const themeObserver = new MutationObserver(() => {
    if (cachedOverview) {
      renderCharts();
    }
  });
  themeObserver.observe(document.documentElement, {
    attributeFilter: ['data-theme'],
    attributes: true,
  });

  registerViewCleanup(container, () => {
    themeObserver.disconnect();
    destroyCharts();
  });

  try {
    const res = await getApi<{ ok?: boolean; overview?: OverviewPayload }>(
      `/api/admin/overview?app=${encodeURIComponent(scopeCode)}`
    );
    if (res.ok && res.overview && statsEl) {
      const o = res.overview;
      cachedOverview = o;
      const cards: StatCardSpec[] = [
        {
          icon: 'groups',
          label: i18n.t('admin.overview.kpi_total_users'),
          meta: `${i18n.t('admin.overview.kpi_active_users')}: ${o.activeUsers ?? 0}`,
          value: String(o.totalUsers ?? 0),
        },
        {
          icon: 'block',
          label: i18n.t('admin.overview.kpi_suspended_users'),
          meta: scopeName,
          value: String((o.suspendedUsers ?? 0) + (o.disabledUsers ?? 0)),
        },
      ];

      if (scopeCode === 'global') {
        cards.push(
          {
            icon: 'apps',
            label: i18n.t('admin.overview.kpi_apps'),
            meta: `${o.publicApps ?? 0} ${i18n.t('admin.apps.mode_public')}`,
            value: String(o.totalApps ?? 0),
          },
          {
            icon: 'shield',
            label: i18n.t('admin.overview.kpi_roles'),
            meta: `${i18n.t('admin.overview.kpi_assignments')}: ${o.totalAssignments ?? 0}`,
            value: String(o.totalRoles ?? 0),
          },
          {
            icon: 'receipt_long',
            label: i18n.t('admin.overview.kpi_audit'),
            meta: scopeName,
            value: String(o.totalAuditEvents ?? 0),
          }
        );
      } else {
        cards.push(
          {
            icon: 'shield',
            label: i18n.t('admin.overview.kpi_assignments'),
            meta: scopeName,
            value: String(o.effectiveAssignments ?? 0),
          },
          {
            icon: 'layers',
            label: i18n.t('admin.overview.kpi_enabled_pages'),
            meta: scopeName,
            value: String(o.enabledPages ?? 0),
          }
        );

        if (o.billingMetrics) {
          cards.push(
            {
              icon: 'star',
              label: i18n.t('admin.overview.kpi_pro_users'),
              meta: `${i18n.t('admin.billing.kpi_active_subs')}: ${o.billingMetrics.activeSubscriptions}`,
              value: String(o.billingMetrics.proUsers),
            },
            {
              icon: 'credit_card',
              label: i18n.t('admin.overview.kpi_revenue'),
              meta: `${i18n.t('admin.billing.kpi_purchases')}: ${o.billingMetrics.totalPurchases}`,
              value: `$${Number(o.billingMetrics.totalRevenue || 0).toFixed(2)}`,
            }
          );
        }
      }

      statsEl.innerHTML = cards.map(renderStatCard).join('');
      renderCharts();
    }
  } catch {}

  return container;
}

export {
  createOverviewView
};
