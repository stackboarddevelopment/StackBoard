import { getApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';

interface PublicRaffleItem {
  currency: string;
  cutoff_date: string;
  description: string;
  end_date: string;
  main_photo_url: string | null;
  name: string;
  secondary_photos: string[];
  status: string;
  ticket_count: number;
  ticket_price: number;
  uuid: string;
}

interface PublicRafflesResponse {
  ok?: boolean;
  raffles?: PublicRaffleItem[];
}

interface FaqItemConfig {
  bodyKey: string;
  noteKey: string;
  ref: string;
  titleKey: string;
}

const IMAGE_FALLBACK_SRC = '/images/fallbacks/image-fallback.svg';

const FAQ_ITEMS: FaqItemConfig[] = [
  {
    bodyKey: 'home.faq_q1_body',
    noteKey: 'home.faq_q1_note',
    ref: 'faq-item-winners',
    titleKey: 'home.faq_q1_title',
  },
  {
    bodyKey: 'home.faq_q2_body',
    noteKey: 'home.faq_q2_note',
    ref: 'faq-item-unsold',
    titleKey: 'home.faq_q2_title',
  },
  {
    bodyKey: 'home.faq_q3_body',
    noteKey: 'home.faq_q3_note',
    ref: 'faq-item-results',
    titleKey: 'home.faq_q3_title',
  },
];

function buildRaffleCard(raffle: PublicRaffleItem, navigate: (path: string) => void): HTMLElement {
  const card = document.createElement('article');
  card.className = 'component-media-card';
  card.setAttribute('data-ref', 'raffle-card');
  card.setAttribute('data-raffle-uuid', raffle.uuid);
  card.setAttribute('role', 'link');
  card.setAttribute('tabindex', '0');
  card.setAttribute('aria-label', raffle.name);

  const img = document.createElement('img');
  img.className = 'component-media-card__img';
  img.setAttribute('data-ref', 'raffle-card-img');
  img.alt = i18n.t('home.raffle_card_alt', { name: raffle.name });
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = raffle.main_photo_url || IMAGE_FALLBACK_SRC;

  img.addEventListener('error', () => {
    if (img.getAttribute('data-fallback-applied') === 'true') return;
    img.setAttribute('data-fallback-applied', 'true');
    img.src = IMAGE_FALLBACK_SRC;
  });

  card.addEventListener('click', () => {
    navigate(`/${raffle.uuid}`);
  });

  card.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(`/${raffle.uuid}`);
    }
  });

  card.appendChild(img);
  return card;
}

function renderEmptyMessage(grid: HTMLElement, text: string): void {
  grid.innerHTML = '';
  const empty = document.createElement('p');
  empty.className = 'component-media-grid__empty';
  empty.setAttribute('data-ref', 'raffles-empty');
  empty.textContent = text;
  grid.appendChild(empty);
}

function buildInfoSection(): HTMLElement {
  const section = document.createElement('section');
  section.className = 'component-info-section';
  section.setAttribute('data-ref', 'home-info-section');

  const faqBlock = document.createElement('div');
  faqBlock.className = 'component-info-block';
  faqBlock.setAttribute('data-ref', 'home-faq-block');

  const faqHeader = document.createElement('div');
  faqHeader.className = 'component-info-block__header';

  const faqEyebrow = document.createElement('span');
  faqEyebrow.className = 'component-info-block__eyebrow';
  faqEyebrow.textContent = i18n.t('home.faq_eyebrow');

  const faqTitle = document.createElement('h2');
  faqTitle.className = 'component-info-block__title';
  faqTitle.setAttribute('data-ref', 'home-faq-title');
  faqTitle.textContent = i18n.t('home.faq_title');

  faqHeader.appendChild(faqEyebrow);
  faqHeader.appendChild(faqTitle);
  faqBlock.appendChild(faqHeader);

  const faqGrid = document.createElement('div');
  faqGrid.className = 'component-info-grid component-info-grid--3';
  faqGrid.setAttribute('data-ref', 'home-faq-grid');

  for (const item of FAQ_ITEMS) {
    const card = document.createElement('article');
    card.className = 'component-info-card';
    card.setAttribute('data-ref', item.ref);

    const cardTitle = document.createElement('h3');
    cardTitle.className = 'component-info-card__title';
    cardTitle.textContent = i18n.t(item.titleKey);

    const cardBody = document.createElement('p');
    cardBody.className = 'component-info-card__text';
    cardBody.textContent = i18n.t(item.bodyKey);

    const cardNote = document.createElement('p');
    cardNote.className = 'component-info-card__note';
    cardNote.textContent = i18n.t(item.noteKey);

    card.appendChild(cardTitle);
    card.appendChild(cardBody);
    card.appendChild(cardNote);
    faqGrid.appendChild(card);
  }

  faqBlock.appendChild(faqGrid);
  section.appendChild(faqBlock);

  const bottomGrid = document.createElement('div');
  bottomGrid.className = 'component-info-grid component-info-grid--2';
  bottomGrid.setAttribute('data-ref', 'home-about-contact-grid');

  const aboutCard = document.createElement('article');
  aboutCard.className = 'component-info-card';
  aboutCard.setAttribute('data-ref', 'home-about-card');

  const aboutEyebrow = document.createElement('span');
  aboutEyebrow.className = 'component-info-block__eyebrow';
  aboutEyebrow.textContent = i18n.t('home.about_eyebrow');

  const aboutTitle = document.createElement('h3');
  aboutTitle.className = 'component-info-card__title';
  aboutTitle.textContent = i18n.t('home.about_title');

  const aboutText = document.createElement('p');
  aboutText.className = 'component-info-card__text';
  aboutText.textContent = i18n.t('home.about_text');

  const aboutHighlight = document.createElement('p');
  aboutHighlight.className = 'component-info-card__highlight';
  aboutHighlight.textContent = i18n.t('home.about_highlight');

  aboutCard.appendChild(aboutEyebrow);
  aboutCard.appendChild(aboutTitle);
  aboutCard.appendChild(aboutText);
  aboutCard.appendChild(aboutHighlight);

  const contactCard = document.createElement('article');
  contactCard.className = 'component-info-card';
  contactCard.setAttribute('data-ref', 'home-contact-card');

  const contactEyebrow = document.createElement('span');
  contactEyebrow.className = 'component-info-block__eyebrow';
  contactEyebrow.textContent = i18n.t('home.contact_eyebrow');

  const contactTitle = document.createElement('h3');
  contactTitle.className = 'component-info-card__title';
  contactTitle.textContent = i18n.t('home.contact_title');

  const contactText = document.createElement('p');
  contactText.className = 'component-info-card__text';
  contactText.textContent = i18n.t('home.contact_text');

  const contactActions = document.createElement('div');
  contactActions.className = 'component-info-card__actions';
  contactActions.setAttribute('data-ref', 'home-contact-actions');

  const supportChip = document.createElement('span');
  supportChip.className = 'component-info-card__chip';
  supportChip.setAttribute('data-ref', 'contact-support-chip');
  supportChip.textContent = i18n.t('home.contact_channel_support');

  const hoursChip = document.createElement('span');
  hoursChip.className = 'component-info-card__chip';
  hoursChip.setAttribute('data-ref', 'contact-hours-chip');
  hoursChip.textContent = i18n.t('home.contact_channel_hours');

  contactActions.appendChild(supportChip);
  contactActions.appendChild(hoursChip);

  contactCard.appendChild(contactEyebrow);
  contactCard.appendChild(contactTitle);
  contactCard.appendChild(contactText);
  contactCard.appendChild(contactActions);

  bottomGrid.appendChild(aboutCard);
  bottomGrid.appendChild(contactCard);
  section.appendChild(bottomGrid);

  return section;
}

async function createHomeView(navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'home-layout');

  const block = document.createElement('div');
  block.className = 'component-block component-block--flush';
  block.setAttribute('data-ref', 'home-block');

  const topHeader = document.createElement('div');
  topHeader.className = 'component-block__header';
  topHeader.setAttribute('data-ref', 'home-top-header');

  const topLeft = document.createElement('div');
  topLeft.className = 'component-block__left';
  topLeft.setAttribute('data-ref', 'home-header-left');

  const brandLink = document.createElement('button');
  brandLink.type = 'button';
  brandLink.className = 'component-brand-trigger';
  brandLink.setAttribute('data-ref', 'home-brand-logo');
  brandLink.setAttribute('aria-label', i18n.t('seo.title_suffix'));
  brandLink.addEventListener('click', () => {
    navigate('/');
  });

  const brandImg = document.createElement('img');
  brandImg.className = 'component-brand-trigger__img';
  brandImg.src = '/logo.svg';
  brandImg.alt = i18n.t('seo.title_suffix');
  brandLink.appendChild(brandImg);
  topLeft.appendChild(brandLink);

  const topActions = document.createElement('div');
  topActions.className = 'component-block__actions';
  topActions.setAttribute('data-ref', 'home-header-actions');

  const helpBtn = document.createElement('button');
  helpBtn.type = 'button';
  helpBtn.className = 'component-button component-button--h36 component-button--secondary';
  helpBtn.setAttribute('data-ref', 'btn-help-center');
  helpBtn.textContent = i18n.t('home.btn_help');
  helpBtn.addEventListener('click', () => {
    navigate('/ayuda/terminos');
  });

  const verifyBtn = document.createElement('button');
  verifyBtn.type = 'button';
  verifyBtn.className = 'component-button component-button--h36 component-button--black';
  verifyBtn.setAttribute('data-ref', 'btn-verify-tickets');
  verifyBtn.textContent = i18n.t('home.btn_verify_tickets');
  verifyBtn.addEventListener('click', () => {
    navigate('/verificar');
  });

  topActions.appendChild(helpBtn);
  topActions.appendChild(verifyBtn);
  topHeader.appendChild(topLeft);
  topHeader.appendChild(topActions);

  const bottomBody = document.createElement('div');
  bottomBody.className = 'component-block__scrollable';
  bottomBody.setAttribute('data-ref', 'home-bottom-body');

  const stack = document.createElement('div');
  stack.className = 'component-page-stack';
  stack.setAttribute('data-ref', 'home-stack');

  const hero = document.createElement('header');
  hero.className = 'component-hero';
  hero.setAttribute('data-ref', 'home-hero');

  const title = document.createElement('h1');
  title.className = 'component-hero__title';
  title.setAttribute('data-ref', 'home-hero-title');
  title.textContent = i18n.t('home.hero_title');

  const subtitle = document.createElement('h2');
  subtitle.className = 'component-hero__subtitle';
  subtitle.setAttribute('data-ref', 'home-hero-subtitle');
  subtitle.textContent = i18n.t('home.hero_description');

  hero.appendChild(title);
  hero.appendChild(subtitle);
  stack.appendChild(hero);

  const grid = document.createElement('section');
  grid.className = 'component-media-grid';
  grid.setAttribute('data-ref', 'active-raffles-grid');
  stack.appendChild(grid);

  const infoSection = buildInfoSection();
  stack.appendChild(infoSection);

  bottomBody.appendChild(stack);
  block.appendChild(topHeader);
  block.appendChild(bottomBody);
  container.appendChild(block);

  try {
    const res = await getApi<PublicRafflesResponse>('/api/raffles/public');
    if (!res.ok) {
      renderEmptyMessage(grid, i18n.t('home.raffles_error'));
      return container;
    }

    const raffles = Array.isArray(res.raffles) ? res.raffles : [];
    if (raffles.length === 0) {
      renderEmptyMessage(grid, i18n.t('home.raffles_empty'));
      return container;
    }

    const fragment = document.createDocumentFragment();
    for (const raffle of raffles) {
      fragment.appendChild(buildRaffleCard(raffle, navigate));
    }
    grid.appendChild(fragment);
  } catch {
    renderEmptyMessage(grid, i18n.t('home.raffles_error'));
  }

  return container;
}

export {
  createHomeView
};
