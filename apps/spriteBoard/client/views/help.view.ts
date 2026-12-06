import { escapeHtml } from '../utils/dom.util.js';
import type { HelpSection, PolicyDocument, PolicyFaqGroup, PolicySection } from '../i18n/policy-loader.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { loadPolicyDocument } from '../i18n/policy-loader.service.js';
import { renderIcons } from '../services/icon.service.js';

function renderPolicySectionHtml(sec: PolicySection): string {
  const paragraphsHtml = Array.isArray(sec.paragraphs)
    ? sec.paragraphs.map((p) => `<p class="component-policy__paragraph">${escapeHtml(p)}</p>`).join('')
    : '';

  const itemsHtml = Array.isArray(sec.items) && sec.items.length > 0
    ? `
      <ul class="component-policy__list">
        ${sec.items.map((item) => `<li class="component-policy__list-item">${escapeHtml(item)}</li>`).join('')}
      </ul>
    `
    : '';

  const calloutHtml = sec.callout
    ? `
      <div class="component-policy__callout ${sec.callout.tone === 'warning' ? 'component-policy__callout--warning' : ''}" data-ref="policy-callout-${escapeHtml(sec.id)}">
        <div class="component-policy__callout-title">${escapeHtml(sec.callout.title)}</div>
        <p class="component-policy__paragraph">${escapeHtml(sec.callout.body)}</p>
      </div>
    `
    : '';

  const tableHtml = sec.table && Array.isArray(sec.table.headers) && Array.isArray(sec.table.rows)
    ? `
      <div class="component-policy__table-wrap">
        <div class="component-table-wrapper">
          <table class="component-table">
            <thead>
              <tr>
                ${sec.table.headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${sec.table.rows
                .map(
                  (row) => `
                    <tr>
                      ${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `
    : '';

  return `
    <section class="component-policy__section" data-policy-section="${escapeHtml(sec.id)}" data-ref="policy-section-${escapeHtml(sec.id)}">
      <h2 class="component-policy__section-title">${escapeHtml(sec.title)}</h2>
      ${paragraphsHtml}
      ${itemsHtml}
      ${tableHtml}
      ${calloutHtml}
    </section>
  `;
}

function renderFaqGroupsHtml(groups: PolicyFaqGroup[]): string {
  return groups
    .map(
      (group) => `
        <section class="component-policy__section component-policy__faq-group" data-ref="faq-group-${escapeHtml(group.id)}">
          <h2 class="component-policy__section-title">${escapeHtml(group.title)}</h2>
          <div class="component-policy__faq-list" data-ref="faq-list-${escapeHtml(group.id)}">
            ${group.items
              .map(
                (item) => `
                  <div class="component-policy__faq-item" data-ref="faq-item-${escapeHtml(item.id)}">
                    <button
                      type="button"
                      class="component-policy__faq-trigger"
                      aria-expanded="false"
                      data-faq-trigger="${escapeHtml(item.id)}"
                      data-ref="faq-trigger-${escapeHtml(item.id)}"
                    >
                      <span class="component-policy__faq-question">${escapeHtml(item.question)}</span>
                      <svg class="component-icon component-policy__faq-chevron" aria-hidden="true"><use href="/icons.svg#expand_more"></use></svg>
                    </button>
                    <div class="component-policy__faq-panel" data-ref="faq-panel-${escapeHtml(item.id)}">
                      <div class="component-policy__faq-panel-inner">
                        <p class="component-policy__paragraph component-policy__faq-answer">${escapeHtml(item.answer)}</p>
                      </div>
                    </div>
                  </div>
                `
              )
              .join('')}
          </div>
        </section>
      `
    )
    .join('');
}

function renderPolicyDocumentHtml(doc: PolicyDocument): string {
  const faqGroupsHtml = Array.isArray(doc.faqGroups) && doc.faqGroups.length > 0
    ? renderFaqGroupsHtml(doc.faqGroups)
    : '';
  const sectionsHtml = Array.isArray(doc.sections) && doc.sections.length > 0
    ? doc.sections.map((sec) => renderPolicySectionHtml(sec)).join('')
    : '';

  return `
    <header class="component-policy__header" data-ref="policy-header">
      <h1 class="component-title" data-ref="policy-title">${escapeHtml(doc.title)}</h1>
      <p class="component-subtitle" data-ref="policy-subtitle">${escapeHtml(doc.subtitle)}</p>
      <div class="component-policy__meta" data-ref="policy-meta">
        <span class="component-policy__meta-item">${escapeHtml(i18n.t('help.meta_effective'))}: <strong>${escapeHtml(doc.effectiveDate)}</strong></span>
        <span class="component-policy__meta-item">${escapeHtml(i18n.t('help.meta_updated'))}: <strong>${escapeHtml(doc.lastUpdated)}</strong></span>
      </div>
    </header>

    <div class="component-policy__body" data-ref="policy-body">
      ${faqGroupsHtml}
      ${sectionsHtml}
    </div>
  `;
}

async function createHelpView(section: HelpSection = 'terms', _navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--narrow';
  container.setAttribute('data-ref', 'help-layout');

  container.innerHTML = `
    <div class="component-policy" data-ref="policy-document">
      <div class="component-policy__content" data-ref="policy-content"></div>
    </div>
  `;

  const contentEl = container.querySelector<HTMLElement>('[data-ref="policy-content"]');

  const renderPolicy = async () => {
    if (!contentEl) return;
    try {
      const doc = await loadPolicyDocument(section, i18n.getLanguage());
      contentEl.innerHTML = renderPolicyDocumentHtml(doc);
      renderIcons(contentEl);

      contentEl.querySelectorAll<HTMLButtonElement>('[data-faq-trigger]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const itemEl = btn.closest<HTMLElement>('.component-policy__faq-item');
          if (!itemEl) return;
          const nextOpen = !itemEl.classList.contains('is-open');
          itemEl.classList.toggle('is-open', nextOpen);
          btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
        });
      });
    } catch {
      contentEl.innerHTML = `
        <div class="component-policy__error" data-ref="policy-error">
          <p class="component-policy__paragraph">${escapeHtml(i18n.t('help.load_error'))}</p>
          <button type="button" class="component-button component-button--h34 component-button--black" data-ref="btn-policy-retry">
            ${escapeHtml(i18n.t('help.retry'))}
          </button>
        </div>
      `;
      const retryBtn = contentEl.querySelector<HTMLButtonElement>('[data-ref="btn-policy-retry"]');
      retryBtn?.addEventListener('click', () => {
        void renderPolicy();
      });
    }
  };

  await renderPolicy();

  return container;
}

export {
  createHelpView
};

export type {
  HelpSection
};
