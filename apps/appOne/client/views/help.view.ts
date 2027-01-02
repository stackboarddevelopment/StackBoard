import { escapeHtml } from '../utils/dom.util.js';
import { i18n } from '../i18n/i18n.service.js';

type HelpSectionKey = 'cookies' | 'privacy' | 'rules' | 'security' | 'terms';

interface HelpArticleSection {
  bullets?: string[];
  paragraphs: string[];
  titleKey: string;
}

interface HelpPageConfig {
  descKey: string;
  key: HelpSectionKey;
  leadKey: string;
  navTitleKey: string;
  sections: HelpArticleSection[];
  slug: string;
  titleKey: string;
}

const HELP_PAGES: readonly HelpPageConfig[] = [
  {
    descKey: 'help.nav_terms_desc',
    key: 'terms',
    leadKey: 'help.terms.lead',
    navTitleKey: 'help.nav_terms_title',
    sections: [
      {
        paragraphs: ['help.terms.s1_p1', 'help.terms.s1_p2'],
        titleKey: 'help.terms.s1_title',
      },
      {
        bullets: ['help.terms.s2_b1', 'help.terms.s2_b2', 'help.terms.s2_b3', 'help.terms.s2_b4'],
        paragraphs: ['help.terms.s2_p1'],
        titleKey: 'help.terms.s2_title',
      },
      {
        bullets: ['help.terms.s3_b1', 'help.terms.s3_b2', 'help.terms.s3_b3', 'help.terms.s3_b4'],
        paragraphs: ['help.terms.s3_p1', 'help.terms.s3_p2'],
        titleKey: 'help.terms.s3_title',
      },
      {
        paragraphs: ['help.terms.s4_p1', 'help.terms.s4_p2'],
        titleKey: 'help.terms.s4_title',
      },
      {
        paragraphs: ['help.terms.s5_p1', 'help.terms.s5_p2'],
        titleKey: 'help.terms.s5_title',
      },
      {
        paragraphs: ['help.terms.s6_p1'],
        titleKey: 'help.terms.s6_title',
      },
    ],
    slug: 'terminos',
    titleKey: 'help.terms.title',
  },
  {
    descKey: 'help.nav_privacy_desc',
    key: 'privacy',
    leadKey: 'help.privacy.lead',
    navTitleKey: 'help.nav_privacy_title',
    sections: [
      {
        bullets: ['help.privacy.s1_b1', 'help.privacy.s1_b2', 'help.privacy.s1_b3'],
        paragraphs: ['help.privacy.s1_p1'],
        titleKey: 'help.privacy.s1_title',
      },
      {
        paragraphs: ['help.privacy.s2_p1', 'help.privacy.s2_p2'],
        titleKey: 'help.privacy.s2_title',
      },
      {
        bullets: ['help.privacy.s3_b1', 'help.privacy.s3_b2', 'help.privacy.s3_b3'],
        paragraphs: ['help.privacy.s3_p1'],
        titleKey: 'help.privacy.s3_title',
      },
      {
        paragraphs: ['help.privacy.s4_p1', 'help.privacy.s4_p2'],
        titleKey: 'help.privacy.s4_title',
      },
      {
        paragraphs: ['help.privacy.s5_p1', 'help.privacy.s5_p2'],
        titleKey: 'help.privacy.s5_title',
      },
    ],
    slug: 'privacidad',
    titleKey: 'help.privacy.title',
  },
  {
    descKey: 'help.nav_cookies_desc',
    key: 'cookies',
    leadKey: 'help.cookies.lead',
    navTitleKey: 'help.nav_cookies_title',
    sections: [
      {
        paragraphs: ['help.cookies.s1_p1'],
        titleKey: 'help.cookies.s1_title',
      },
      {
        bullets: ['help.cookies.s2_b1', 'help.cookies.s2_b2', 'help.cookies.s2_b3'],
        paragraphs: ['help.cookies.s2_p1'],
        titleKey: 'help.cookies.s2_title',
      },
      {
        paragraphs: ['help.cookies.s3_p1'],
        titleKey: 'help.cookies.s3_title',
      },
      {
        paragraphs: ['help.cookies.s4_p1'],
        titleKey: 'help.cookies.s4_title',
      },
    ],
    slug: 'cookies',
    titleKey: 'help.cookies.title',
  },
  {
    descKey: 'help.nav_rules_desc',
    key: 'rules',
    leadKey: 'help.rules.lead',
    navTitleKey: 'help.nav_rules_title',
    sections: [
      {
        paragraphs: ['help.rules.s1_p1', 'help.rules.s1_p2'],
        titleKey: 'help.rules.s1_title',
      },
      {
        paragraphs: ['help.rules.s2_p1', 'help.rules.s2_p2'],
        titleKey: 'help.rules.s2_title',
      },
      {
        paragraphs: ['help.rules.s3_p1'],
        titleKey: 'help.rules.s3_title',
      },
      {
        paragraphs: ['help.rules.s4_p1'],
        titleKey: 'help.rules.s4_title',
      },
      {
        paragraphs: ['help.rules.s5_p1'],
        titleKey: 'help.rules.s5_title',
      },
    ],
    slug: 'reglas',
    titleKey: 'help.rules.title',
  },
  {
    descKey: 'help.nav_security_desc',
    key: 'security',
    leadKey: 'help.security.lead',
    navTitleKey: 'help.nav_security_title',
    sections: [
      {
        paragraphs: ['help.security.s1_p1', 'help.security.s1_p2'],
        titleKey: 'help.security.s1_title',
      },
      {
        paragraphs: ['help.security.s2_p1', 'help.security.s2_p2'],
        titleKey: 'help.security.s2_title',
      },
      {
        paragraphs: ['help.security.s3_p1', 'help.security.s3_p2'],
        titleKey: 'help.security.s3_title',
      },
    ],
    slug: 'seguridad',
    titleKey: 'help.security.title',
  },
];

function resolveHelpPage(rawSlug?: string): HelpPageConfig {
  const normalized = String(rawSlug || '').trim().toLowerCase();
  if (normalized === 'privacidad' || normalized === 'privacy') {
    return HELP_PAGES[1];
  }
  if (normalized === 'cookies') {
    return HELP_PAGES[2];
  }
  if (normalized === 'reglas' || normalized === 'rules' || normalized === 'reembolsos') {
    return HELP_PAGES[3];
  }
  if (normalized === 'seguridad' || normalized === 'security') {
    return HELP_PAGES[4];
  }
  return HELP_PAGES[0];
}

function renderHelpArticleHtml(page: HelpPageConfig): string {
  const sectionsHtml = page.sections
    .map((sec) => {
      const paragraphsHtml = sec.paragraphs
        .map((pKey) => `<p class="component-help-article__p">${escapeHtml(i18n.t(pKey))}</p>`)
        .join('');
      const bulletsHtml = sec.bullets && sec.bullets.length > 0
        ? `<ul class="component-help-article__list">${sec.bullets
            .map((bKey) => `<li class="component-help-article__li">${escapeHtml(i18n.t(bKey))}</li>`)
            .join('')}</ul>`
        : '';
      return `
        <section class="component-help-article__section" data-ref="help-section">
          <h2 class="component-help-article__h2">${escapeHtml(i18n.t(sec.titleKey))}</h2>
          ${paragraphsHtml}
          ${bulletsHtml}
        </section>
      `;
    })
    .join('');

  return `
    <div class="component-help-article__head" data-ref="help-article-head">
      <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('help.doc_badge'))}</span>
      <h1 class="component-help-article__title" data-ref="help-article-title">${escapeHtml(i18n.t(page.titleKey))}</h1>
      <p class="component-help-article__lead" data-ref="help-article-lead">${escapeHtml(i18n.t(page.leadKey))}</p>
    </div>
    <div class="component-help-article__body" data-ref="help-article-body">
      ${sectionsHtml}
    </div>
  `;
}

async function createHelpView(
  initialSlug: string | undefined,
  navigate: (path: string) => void
): Promise<HTMLElement> {
  const activePage = resolveHelpPage(initialSlug);
  document.title = `${i18n.t(activePage.navTitleKey)} - ${i18n.t('help.center_title')}`;

  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'help-layout');

  const block = document.createElement('div');
  block.className = 'component-block component-block--flush';
  block.setAttribute('data-ref', 'help-block');

  const topHeader = document.createElement('div');
  topHeader.className = 'component-block__header';
  topHeader.setAttribute('data-ref', 'help-top-header');

  const topLeft = document.createElement('div');
  topLeft.className = 'component-block__left';

  const titleBadge = document.createElement('div');
  titleBadge.className = 'component-title-badge';

  const headerTitle = document.createElement('h1');
  headerTitle.className = 'component-title-badge__text';
  headerTitle.setAttribute('data-ref', 'help-header-title');
  headerTitle.textContent = i18n.t('help.center_title');

  titleBadge.appendChild(headerTitle);
  topLeft.appendChild(titleBadge);

  const topActions = document.createElement('div');
  topActions.className = 'component-block__actions';
  topActions.setAttribute('data-ref', 'help-header-actions');

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'component-button component-button--h36 component-button--secondary';
  backBtn.setAttribute('data-ref', 'btn-help-back-home');
  backBtn.textContent = i18n.t('help.back_home');
  backBtn.addEventListener('click', () => {
    navigate('/');
  });

  const verifyBtn = document.createElement('button');
  verifyBtn.type = 'button';
  verifyBtn.className = 'component-button component-button--h36 component-button--black';
  verifyBtn.setAttribute('data-ref', 'btn-help-verify');
  verifyBtn.textContent = i18n.t('help.btn_verify');
  verifyBtn.addEventListener('click', () => {
    navigate('/verificar');
  });

  topActions.appendChild(backBtn);
  topActions.appendChild(verifyBtn);
  topHeader.appendChild(topLeft);
  topHeader.appendChild(topActions);

  const bottomBody = document.createElement('div');
  bottomBody.className = 'component-block__scrollable';
  bottomBody.setAttribute('data-ref', 'help-bottom-body');

  const pageWrap = document.createElement('div');
  pageWrap.className = 'component-help-wrap';
  pageWrap.setAttribute('data-ref', 'help-wrap');

  const layout = document.createElement('div');
  layout.className = 'component-help-layout';
  layout.setAttribute('data-ref', 'help-grid');

  const navAside = document.createElement('aside');
  navAside.className = 'component-help-nav';
  navAside.setAttribute('data-ref', 'help-nav');
  navAside.setAttribute('aria-label', i18n.t('help.nav_title'));

  const navTitle = document.createElement('div');
  navTitle.className = 'component-help-nav__header';
  navTitle.innerHTML = `
    <span class="component-help-nav__title">${escapeHtml(i18n.t('help.nav_title'))}</span>
    <p class="component-help-nav__subtitle">${escapeHtml(i18n.t('help.center_subtitle'))}</p>
  `;
  navAside.appendChild(navTitle);

  const navList = document.createElement('div');
  navList.className = 'component-help-nav__list';
  navList.setAttribute('data-ref', 'help-nav-list');

  for (const page of HELP_PAGES) {
    const isActive = page.key === activePage.key;
    const itemBtn = document.createElement('button');
    itemBtn.type = 'button';
    itemBtn.className = `component-help-nav__item${isActive ? ' is-active' : ''}`;
    itemBtn.setAttribute('data-ref', `help-nav-${page.key}`);
    itemBtn.setAttribute('data-help-slug', page.slug);
    itemBtn.setAttribute('aria-current', isActive ? 'page' : 'false');
    itemBtn.innerHTML = `
      <span class="component-help-nav__item-title">${escapeHtml(i18n.t(page.navTitleKey))}</span>
      <span class="component-help-nav__item-desc">${escapeHtml(i18n.t(page.descKey))}</span>
    `;
    itemBtn.addEventListener('click', () => {
      if (page.key !== activePage.key) {
        navigate(`/ayuda/${page.slug}`);
      }
    });
    navList.appendChild(itemBtn);
  }

  navAside.appendChild(navList);

  const article = document.createElement('article');
  article.className = 'component-help-article';
  article.setAttribute('data-ref', 'help-article');
  article.innerHTML = renderHelpArticleHtml(activePage);

  layout.appendChild(navAside);
  layout.appendChild(article);
  pageWrap.appendChild(layout);
  bottomBody.appendChild(pageWrap);

  block.appendChild(topHeader);
  block.appendChild(bottomBody);
  container.appendChild(block);

  return container;
}

export {
  createHelpView
};
