import { i18n } from '../i18n/i18n.service.js';

interface CatalogBadge {
  active?: boolean;
  key: string;
  ref: string;
}

interface CatalogCard {
  descKey: string;
  icon: string;
  ref: string;
  route?: string;
  titleKey: string;
}

const CATALOG_BADGES: CatalogBadge[] = [
  { active: true, key: 'home.badges.all', ref: 'badge-all' },
  { key: 'home.badges.cat_1', ref: 'badge-cat-1' },
  { key: 'home.badges.cat_2', ref: 'badge-cat-2' },
  { key: 'home.badges.cat_3', ref: 'badge-cat-3' },
  { key: 'home.badges.cat_4', ref: 'badge-cat-4' },
  { key: 'home.badges.cat_5', ref: 'badge-cat-5' },
];

const CATALOG_CARDS: CatalogCard[] = [
  {
    descKey: 'home.cards.clock_desc',
    icon: 'schedule',
    ref: 'card-clock',
    route: '/clock',
    titleKey: 'home.cards.clock_title',
  },
  {
    descKey: 'home.cards.alarm_desc',
    icon: 'alarm',
    ref: 'card-alarm',
    route: '/alarm',
    titleKey: 'home.cards.alarm_title',
  },
  {
    descKey: 'home.cards.timer_desc',
    icon: 'hourglass_empty',
    ref: 'card-timer',
    route: '/timer',
    titleKey: 'home.cards.timer_title',
  },
  {
    descKey: 'home.cards.stopwatch_desc',
    icon: 'timer',
    ref: 'card-stopwatch',
    route: '/stopwatch',
    titleKey: 'home.cards.stopwatch_title',
  },
  {
    descKey: 'home.cards.name_picker_desc',
    icon: 'shuffle',
    ref: 'card-name-picker',
    route: '/name-picker',
    titleKey: 'home.cards.name_picker_title',
  },
  {
    descKey: 'home.cards.coin_flip_desc',
    icon: 'monetization_on',
    ref: 'card-coin-flip',
    route: '/coin-flip',
    titleKey: 'home.cards.coin_flip_title',
  },
  {
    descKey: 'home.cards.team_generator_desc',
    icon: 'groups',
    ref: 'card-team-generator',
    route: '/team-generator',
    titleKey: 'home.cards.team_generator_title',
  },
  {
    descKey: 'home.cards.rock_paper_scissors_desc',
    icon: 'content_cut',
    ref: 'card-rock-paper-scissors',
    route: '/rock-paper-scissors',
    titleKey: 'home.cards.rock_paper_scissors_title',
  },
  {
    descKey: 'home.cards.dice_roller_desc',
    icon: 'casino',
    ref: 'card-dice-roller',
    route: '/dice-roller',
    titleKey: 'home.cards.dice_roller_title',
  },
  {
    descKey: 'home.cards.unit_converter_desc',
    icon: 'straighten',
    ref: 'card-unit-converter',
    route: '/unit-converter',
    titleKey: 'home.cards.unit_converter_title',
  },
  {
    descKey: 'home.cards.currency_converter_desc',
    icon: 'currency_exchange',
    ref: 'card-currency-converter',
    route: '/currency-converter',
    titleKey: 'home.cards.currency_converter_title',
  },
];

async function createHomeView(navigate?: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--catalog';
  container.setAttribute('data-ref', 'home-layout');

  const badgesMarkup = CATALOG_BADGES.map((badge) => {
    const activeClass = badge.active ? ' is-active' : '';
    return `<button type="button" class="component-badge component-badge--sm${activeClass}" data-ref="${badge.ref}">${i18n.t(badge.key)}</button>`;
  }).join('');

  const cardsMarkup = CATALOG_CARDS.map((card) => {
    const clickableClass = card.route ? ' component-card--clickable' : '';
    const routeAttr = card.route ? ` data-route="${card.route}"` : '';
    return `
      <div class="component-card component-card--tile${clickableClass}" data-ref="${card.ref}"${routeAttr}>
        <div class="component-card__icon" data-ref="${card.ref}-icon" aria-hidden="true">
          <svg class="component-icon" aria-hidden="true"><use href="/icons.svg?v=6#${card.icon}"></use></svg>
        </div>
        <h2 class="component-card__title" data-ref="${card.ref}-title">${i18n.t(card.titleKey)}</h2>
        <p class="component-card__desc" data-ref="${card.ref}-desc">${i18n.t(card.descKey)}</p>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="component-hero" data-ref="home-hero">
      <h1 class="component-hero__title" data-ref="home-hero-title">${i18n.t('home.hero_title')}</h1>
      <p class="component-hero__desc" data-ref="home-hero-desc">${i18n.t('home.hero_desc')}</p>
      <div class="component-badge-group component-badge-group--row" data-ref="home-badge-group">
        ${badgesMarkup}
      </div>
    </div>
    <div class="component-grid component-grid--catalog" data-ref="home-cards-grid">
      ${cardsMarkup}
    </div>
  `;

  if (navigate) {
    container.querySelectorAll<HTMLElement>('[data-route]').forEach((cardEl) => {
      cardEl.addEventListener('click', () => {
        const route = cardEl.getAttribute('data-route');
        if (route) {
          navigate(route);
        }
      });
    });
  }

  return container;
}

export {
  createHomeView
};
