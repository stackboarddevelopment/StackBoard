import { escapeHtml, setupDropdown } from '../utils/dom.util.js';
import { getApi, postApi } from '../services/api.service.js';
import { i18n } from '../i18n/i18n.service.js';
import { mountTurnstileWidget, type TurnstileWidgetHandle } from '../services/turnstile.service.js';
import { openModal } from '../components/modal.component.js';
import { toast } from '../services/toast.service.js';

interface PublicRaffleDetail {
  available_count: number;
  bank_accounts_count: number;
  created_at: string;
  currency: string;
  cutoff_date: string;
  description: string;
  end_date: string;
  is_cutoff_passed: boolean;
  main_photo_url: string | null;
  min_paid_percent: number | null;
  name: string;
  paid_percent: number;
  paid_tickets_count: number;
  secondary_photos: string[];
  show_paid_progress: boolean;
  status: string;
  taken_count: number;
  ticket_count: number;
  ticket_price: number;
  uuid: string;
}

interface PublicRaffleDetailResponse {
  code?: string;
  ok?: boolean;
  raffle?: PublicRaffleDetail;
}

interface TicketsPageResponse {
  end: number;
  error?: string;
  limit: number;
  matches: number[] | null;
  ok?: boolean;
  page: number;
  search: string;
  start: number;
  taken_tickets: number[];
  ticket_count: number;
  total_pages: number;
}

interface RandomTicketsResponse {
  available_count?: number;
  code?: string;
  error?: string;
  ok?: boolean;
  tickets?: number[];
}

interface ReserveResponse {
  code?: string;
  error?: string;
  ok?: boolean;
  order?: {
    phone: string;
    uuid: string;
  };
  unavailable_tickets?: number[];
}

interface BuyerLookupResponse {
  found?: boolean;
  ok?: boolean;
  profile?: {
    first_name: string;
    last_name: string;
    phone: string;
    state_mx: string;
  } | null;
}

const ICON_EXPAND_MORE = '<svg class="component-icon component-dropdown__trigger-chevron" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-344 240-584l56-56 184 184 184-184 56 56-240 240Z"/></svg>';
const ICON_LOCATION = '<svg class="component-icon component-dropdown__trigger-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M480-480q33 0 56.5-23.5T560-560q0-33-23.5-56.5T480-640q-33 0-56.5 23.5T400-560q0 33 23.5 56.5T480-480Zm0 294q122-112 181-203.5T720-552q0-109-69.5-178.5T480-800q-101 0-170.5 69.5T240-552q0 71 59 162.5T480-186Zm0 106Q319-217 239.5-334.5T160-552q0-150 96.5-239T480-880q127 0 223.5 89T800-552q0 100-79.5 217.5T480-80Z"/></svg>';
const ICON_SEARCH = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M784-120 532-372q-30 24-69 38t-83 14q-109 0-184.5-75.5T120-580q0-109 75.5-184.5T380-840q109 0 184.5 75.5T640-580q0 44-14 83t-38 69l252 252-56 56ZM380-400q75 0 127.5-52.5T560-580q0-75-52.5-127.5T380-760q-75 0-127.5 52.5T200-580q0 75 52.5 127.5T380-400Z"/></svg>';
const ICON_SHUFFLE = '<svg class="component-icon" viewBox="0 -960 960 960" aria-hidden="true"><path d="M560-160v-80h104L537-367l57-57 126 126v-102h80v240H560Zm-344 0-56-56 504-504H560v-80h240v240h-80v-104L216-160Zm151-377L160-744l56-56 207 207-56 56Z"/></svg>';
const IMAGE_FALLBACK_SRC = '/images/fallbacks/image-fallback.svg';
const MAX_NAME_LENGTH = 52;
const MAX_PHONE_DIGITS = 12;
const MAX_TICKETS_PER_ORDER = 50;
const NAME_ALLOWED_PATTERN = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+(?:[\s'-][A-Za-zÁÉÍÓÚÜÑáéíóúüñ]+)*$/;
const TICKETS_PER_PAGE = 200;

function sanitizePhoneInput(raw: string): string {
  const hasLeadingPlus = raw.trimStart().startsWith('+');
  const digits = raw.replace(/\D/g, '').slice(0, MAX_PHONE_DIGITS);
  return hasLeadingPlus ? `+${digits}` : digits;
}

function sanitizeNameInput(raw: string): string {
  return raw.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ\s'-]/g, '').slice(0, MAX_NAME_LENGTH);
}

const MEXICAN_STATES: readonly string[] = [
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
];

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
      month: 'long',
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

function formatCount(value: number): string {
  try {
    return new Intl.NumberFormat(i18n.getLanguage()).format(value);
  } catch {
    return String(value);
  }
}

function formatTicketNumber(num: number, total: number): string {
  const digits = Math.max(3, String(total).length);
  return String(num).padStart(digits, '0');
}

function applyImageFallback(img: HTMLImageElement): void {
  img.addEventListener('error', () => {
    if (img.getAttribute('data-fallback-applied') === 'true') return;
    img.setAttribute('data-fallback-applied', 'true');
    img.src = IMAGE_FALLBACK_SRC;
  });
}

function buildMetaCard(label: string, value: string, ref: string): HTMLElement {
  const card = document.createElement('div');
  card.className = 'component-detail__meta-card';
  card.setAttribute('data-ref', ref);

  const labelEl = document.createElement('span');
  labelEl.className = 'component-detail__meta-label';
  labelEl.textContent = label;

  const valueEl = document.createElement('span');
  valueEl.className = 'component-detail__meta-value';
  valueEl.setAttribute('data-ref', `${ref}-value`);
  valueEl.textContent = value;

  card.appendChild(labelEl);
  card.appendChild(valueEl);
  return card;
}

function buildPaginationSequence(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }

  const pages: Array<number | 'ellipsis'> = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) {
    pages.push('ellipsis');
  }

  for (let p = left; p <= right; p++) {
    pages.push(p);
  }

  if (right < totalPages - 1) {
    pages.push('ellipsis');
  }

  pages.push(totalPages);
  return pages;
}

function buildCarousel(raffle: PublicRaffleDetail): HTMLElement {
  const photos: string[] = [];
  if (raffle.main_photo_url) {
    photos.push(raffle.main_photo_url);
  }
  for (const url of raffle.secondary_photos) {
    if (url && !photos.includes(url)) {
      photos.push(url);
    }
  }
  if (photos.length === 0) {
    photos.push(IMAGE_FALLBACK_SRC);
  }

  let currentIndex = 0;

  const carousel = document.createElement('section');
  carousel.className = 'component-carousel';
  carousel.setAttribute('data-ref', 'raffle-carousel');

  const stage = document.createElement('div');
  stage.className = 'component-carousel__stage';
  stage.setAttribute('data-ref', 'carousel-stage');
  stage.setAttribute('tabindex', '0');

  const mainImg = document.createElement('img');
  mainImg.className = 'component-carousel__img';
  mainImg.setAttribute('data-ref', 'carousel-active-img');
  applyImageFallback(mainImg);
  stage.appendChild(mainImg);

  const dotButtons: HTMLButtonElement[] = [];
  const thumbButtons: HTMLButtonElement[] = [];

  carousel.appendChild(stage);

  if (photos.length > 1) {
    const dotsWrap = document.createElement('div');
    dotsWrap.className = 'component-carousel__dots';
    dotsWrap.setAttribute('data-ref', 'carousel-dots');

    photos.forEach((_src, index) => {
      const dotBtn = document.createElement('button');
      dotBtn.type = 'button';
      dotBtn.className = 'component-carousel__dot';
      dotBtn.setAttribute('data-ref', 'carousel-dot');
      dotBtn.setAttribute('data-slide-index', String(index));
      dotBtn.setAttribute(
        'aria-label',
        i18n.t('raffle_detail.photo_alt', { index: index + 1, name: raffle.name })
      );
      dotBtn.addEventListener('click', () => {
        setSlide(index);
      });
      dotButtons.push(dotBtn);
      dotsWrap.appendChild(dotBtn);
    });

    stage.appendChild(dotsWrap);

    const thumbsWrap = document.createElement('div');
    thumbsWrap.className = 'component-carousel__thumbs';
    thumbsWrap.setAttribute('data-ref', 'carousel-thumbs');

    photos.forEach((src, index) => {
      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'component-carousel__thumb';
      thumbBtn.setAttribute('data-ref', 'carousel-thumb');
      thumbBtn.setAttribute('data-slide-index', String(index));
      thumbBtn.setAttribute(
        'aria-label',
        i18n.t('raffle_detail.carousel_thumb_alt', { index: index + 1, name: raffle.name })
      );

      const thumbImg = document.createElement('img');
      thumbImg.className = 'component-carousel__thumb-img';
      thumbImg.src = src;
      thumbImg.alt = i18n.t('raffle_detail.carousel_thumb_alt', { index: index + 1, name: raffle.name });
      thumbImg.loading = 'lazy';
      applyImageFallback(thumbImg);

      thumbBtn.appendChild(thumbImg);
      thumbBtn.addEventListener('click', () => {
        setSlide(index);
      });

      thumbButtons.push(thumbBtn);
      thumbsWrap.appendChild(thumbBtn);
    });

    carousel.appendChild(thumbsWrap);
  }

  const setSlide = (nextIndex: number): void => {
    currentIndex = (nextIndex + photos.length) % photos.length;
    mainImg.removeAttribute('data-fallback-applied');
    mainImg.src = photos[currentIndex];
    mainImg.alt = i18n.t('raffle_detail.photo_alt', { index: currentIndex + 1, name: raffle.name });

    dotButtons.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === currentIndex);
    });

    thumbButtons.forEach((btn, idx) => {
      btn.classList.toggle('is-active', idx === currentIndex);
    });
  };

  stage.addEventListener('keydown', (event: KeyboardEvent) => {
    if (photos.length <= 1) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      setSlide(currentIndex - 1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      setSlide(currentIndex + 1);
    }
  });

  setSlide(0);
  return carousel;
}

function buildTicketsSection(
  raffle: PublicRaffleDetail,
  navigate: (path: string) => void,
  onAvailableChanged: (availableCount: number) => void
): HTMLElement {
  const totalTickets = Math.max(1, Number(raffle.ticket_count) || 1);
  let availableCount = Math.max(0, Number(raffle.available_count) || 0);
  let isCutoffClosed = Boolean(raffle.is_cutoff_passed) || raffle.status === 'rescheduled';
  const selectedTickets = new Set<number>();
  let currentPage = 1;
  let totalPages = Math.max(1, Math.ceil(totalTickets / TICKETS_PER_PAGE));
  let searchQuery = '';
  let searchTimer: number | null = null;
  let pageLoadSeq = 0;

  const wrapper = document.createElement('div');
  wrapper.className = 'component-info-block';
  wrapper.setAttribute('data-ref', 'tickets-wrapper');

  const controls = document.createElement('div');
  controls.className = 'component-tickets-controls';
  controls.setAttribute('data-ref', 'tickets-controls');

  const summaryWrap = document.createElement('div');
  summaryWrap.className = 'component-tickets-controls__summary';

  const summaryBadge = document.createElement('div');
  summaryBadge.className = 'component-tickets-controls__badge';
  summaryBadge.setAttribute('data-ref', 'tickets-summary-badge');

  const summaryText = document.createElement('p');
  summaryText.className = 'component-tickets-controls__text';
  summaryText.setAttribute('data-ref', 'tickets-summary-text');

  summaryBadge.appendChild(summaryText);

  const chipsWrap = document.createElement('div');
  chipsWrap.className = 'component-tickets-controls__chips';
  chipsWrap.setAttribute('data-ref', 'tickets-selected-chips');

  summaryWrap.appendChild(summaryBadge);
  summaryWrap.appendChild(chipsWrap);

  const actionsWrap = document.createElement('div');
  actionsWrap.className = 'component-tickets-controls__actions';

  const clearBtn = document.createElement('button');
  clearBtn.type = 'button';
  clearBtn.className = 'component-button component-button--h40 component-button--secondary is-hidden';
  clearBtn.setAttribute('data-ref', 'btn-clear-tickets');
  clearBtn.textContent = i18n.t('raffle_detail.action_clear');

  const randomBtn = document.createElement('button');
  randomBtn.type = 'button';
  randomBtn.className = 'component-button component-button--h40 component-button--secondary';
  randomBtn.setAttribute('data-ref', 'btn-random-ticket');
  randomBtn.disabled = isCutoffClosed;
  randomBtn.innerHTML = `${ICON_SHUFFLE}<span>${escapeHtml(i18n.t('raffle_detail.action_random'))}</span>`;

  const reserveBtn = document.createElement('button');
  reserveBtn.type = 'button';
  reserveBtn.className = 'component-button component-button--h40 component-button--black';
  reserveBtn.setAttribute('data-ref', 'btn-reserve-tickets');
  reserveBtn.disabled = isCutoffClosed;
  reserveBtn.textContent = i18n.t('raffle_detail.action_reserve');

  actionsWrap.appendChild(clearBtn);
  actionsWrap.appendChild(randomBtn);
  actionsWrap.appendChild(reserveBtn);

  controls.appendChild(summaryWrap);
  controls.appendChild(actionsWrap);
  wrapper.appendChild(controls);

  const section = document.createElement('section');
  section.className = 'component-detail__section';
  section.setAttribute('data-ref', 'tickets-section');

  const cutoffBanner = document.createElement('div');
  cutoffBanner.className = `component-banner component-banner--danger${isCutoffClosed ? '' : ' is-hidden'}`;
  cutoffBanner.setAttribute('data-ref', 'cutoff-passed-banner');
  cutoffBanner.textContent = i18n.t('raffle_detail.cutoff_passed_banner');
  section.appendChild(cutoffBanner);

  const header = document.createElement('div');
  header.className = 'component-detail__section-header';

  const heading = document.createElement('div');
  heading.className = 'component-detail__section-heading';

  const title = document.createElement('h2');
  title.className = 'component-detail__section-title';
  title.setAttribute('data-ref', 'tickets-title');
  title.textContent = i18n.t('raffle_detail.tickets_title');

  const subtitle = document.createElement('p');
  subtitle.className = 'component-detail__section-subtitle';
  subtitle.textContent = i18n.t('raffle_detail.tickets_subtitle');

  heading.appendChild(title);
  heading.appendChild(subtitle);

  const searchBox = document.createElement('div');
  searchBox.className = 'component-tickets-search';
  searchBox.setAttribute('data-ref', 'tickets-search-box');

  const searchIcon = document.createElement('span');
  searchIcon.className = 'component-search__icon';
  searchIcon.innerHTML = ICON_SEARCH;

  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.inputMode = 'numeric';
  searchInput.className = 'component-tickets-search__input';
  searchInput.setAttribute('data-ref', 'tickets-search-input');
  searchInput.maxLength = 12;
  searchInput.placeholder = i18n.t('raffle_detail.search_placeholder');

  searchBox.appendChild(searchIcon);
  searchBox.appendChild(searchInput);

  header.appendChild(heading);
  header.appendChild(searchBox);
  section.appendChild(header);

  const legend = document.createElement('div');
  legend.className = 'component-tickets-legend';
  legend.setAttribute('data-ref', 'tickets-legend');
  legend.innerHTML = `
    <span class="component-tickets-legend__item">
      <span class="component-tickets-legend__dot component-tickets-legend__dot--available"></span>
      <span>${escapeHtml(i18n.t('raffle_detail.legend_available'))}</span>
    </span>
    <span class="component-tickets-legend__item">
      <span class="component-tickets-legend__dot component-tickets-legend__dot--selected"></span>
      <span>${escapeHtml(i18n.t('raffle_detail.legend_selected'))}</span>
    </span>
    <span class="component-tickets-legend__item">
      <span class="component-tickets-legend__dot component-tickets-legend__dot--taken"></span>
      <span>${escapeHtml(i18n.t('raffle_detail.legend_taken'))}</span>
    </span>
  `;
  section.appendChild(legend);

  const paginationBar = document.createElement('div');
  paginationBar.className = 'component-tickets-pagination is-hidden';
  paginationBar.setAttribute('data-ref', 'tickets-pagination');
  section.appendChild(paginationBar);

  const grid = document.createElement('div');
  grid.className = 'component-tickets-grid';
  grid.setAttribute('data-ref', 'tickets-grid');
  section.appendChild(grid);

  wrapper.appendChild(section);

  const updateSummary = (): void => {
    const count = selectedTickets.size;
    if (count === 0) {
      summaryText.textContent = i18n.t('raffle_detail.selected_empty');
      chipsWrap.innerHTML = '';
      chipsWrap.classList.add('is-hidden');
      clearBtn.classList.add('is-hidden');
      return;
    }

    chipsWrap.classList.remove('is-hidden');

    const totalFormatted = formatCurrency(count * raffle.ticket_price, raffle.currency);
    summaryText.textContent = count === 1
      ? i18n.t('raffle_detail.selected_summary_one', { total: totalFormatted })
      : i18n.t('raffle_detail.selected_summary', { count, total: totalFormatted });
    clearBtn.classList.remove('is-hidden');

    chipsWrap.innerHTML = '';
    const sorted = Array.from(selectedTickets).sort((a, b) => a - b);
    const fragment = document.createDocumentFragment();
    for (const ticketNum of sorted) {
      const formatted = formatTicketNumber(ticketNum, totalTickets);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'component-tickets-controls__chip';
      chip.setAttribute('data-ticket-chip', String(ticketNum));
      chip.setAttribute('aria-label', i18n.t('raffle_detail.remove_ticket_aria', { number: formatted }));
      chip.textContent = `#${formatted} ×`;
      chip.addEventListener('click', () => {
        selectedTickets.delete(ticketNum);
        const btn = grid.querySelector<HTMLButtonElement>(`[data-ticket-number="${ticketNum}"]`);
        btn?.classList.remove('is-selected');
        btn?.setAttribute('aria-pressed', 'false');
        updateSummary();
      });
      fragment.appendChild(chip);
    }
    chipsWrap.appendChild(fragment);
  };

  const renderPagination = (pageData: TicketsPageResponse): void => {
    if (pageData.search || pageData.total_pages <= 1) {
      paginationBar.classList.add('is-hidden');
      paginationBar.innerHTML = '';
      return;
    }

    paginationBar.classList.remove('is-hidden');
    paginationBar.innerHTML = '';

    const info = document.createElement('span');
    info.className = 'component-tickets-pagination__info';
    info.textContent = i18n.t('raffle_detail.pagination_info', {
      end: formatTicketNumber(pageData.end, totalTickets),
      page: formatCount(pageData.page),
      start: formatTicketNumber(pageData.start, totalTickets),
      totalPages: formatCount(pageData.total_pages),
    });

    const nav = document.createElement('div');
    nav.className = 'component-tickets-pagination__nav';

    const prevBtn = document.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'component-button component-button--h34 component-button--secondary';
    prevBtn.textContent = i18n.t('raffle_detail.pagination_prev');
    prevBtn.disabled = pageData.page <= 1;
    prevBtn.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage -= 1;
        void loadTicketsPage();
      }
    });
    nav.appendChild(prevBtn);

    const sequence = buildPaginationSequence(pageData.page, pageData.total_pages);
    for (const item of sequence) {
      if (item === 'ellipsis') {
        const dots = document.createElement('span');
        dots.className = 'component-tickets-pagination__ellipsis';
        dots.textContent = '…';
        nav.appendChild(dots);
      } else {
        const pageBtn = document.createElement('button');
        pageBtn.type = 'button';
        pageBtn.className = `component-button component-button--h34 ${item === pageData.page ? 'component-button--black' : 'component-button--secondary'}`;
        pageBtn.textContent = formatCount(item);
        pageBtn.addEventListener('click', () => {
          if (item !== currentPage) {
            currentPage = item;
            void loadTicketsPage();
          }
        });
        nav.appendChild(pageBtn);
      }
    }

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'component-button component-button--h34 component-button--secondary';
    nextBtn.textContent = i18n.t('raffle_detail.pagination_next');
    nextBtn.disabled = pageData.page >= pageData.total_pages;
    nextBtn.addEventListener('click', () => {
      if (currentPage < totalPages) {
        currentPage += 1;
        void loadTicketsPage();
      }
    });
    nav.appendChild(nextBtn);

    paginationBar.appendChild(info);
    paginationBar.appendChild(nav);
  };

  const renderPageNumbers = (pageData: TicketsPageResponse): void => {
    grid.innerHTML = '';
    const takenSet = new Set<number>(Array.isArray(pageData.taken_tickets) ? pageData.taken_tickets : []);
    for (const takenNum of takenSet) {
      selectedTickets.delete(takenNum);
    }

    const numbers: number[] = pageData.matches !== null
      ? pageData.matches
      : Array.from({ length: Math.max(0, pageData.end - pageData.start + 1) }, (_, idx) => pageData.start + idx);

    if (numbers.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'component-media-grid__empty';
      empty.textContent = i18n.t('raffle_detail.tickets_empty_search');
      grid.appendChild(empty);
      updateSummary();
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const num of numbers) {
      const formatted = formatTicketNumber(num, totalTickets);
      const isTaken = takenSet.has(num);
      const isSelected = !isTaken && selectedTickets.has(num);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `component-ticket${isTaken ? ' is-taken' : ''}${isSelected ? ' is-selected' : ''}`;
      btn.setAttribute('data-ref', 'ticket-item');
      btn.setAttribute('data-ticket-number', String(num));
      btn.setAttribute('aria-pressed', isSelected ? 'true' : 'false');
      btn.disabled = isTaken || isCutoffClosed;
      btn.textContent = formatted;

      if (!isTaken && !isCutoffClosed) {
        btn.addEventListener('click', () => {
          if (selectedTickets.has(num)) {
            selectedTickets.delete(num);
            btn.classList.remove('is-selected');
            btn.setAttribute('aria-pressed', 'false');
          } else {
            if (selectedTickets.size >= MAX_TICKETS_PER_ORDER) return;
            selectedTickets.add(num);
            btn.classList.add('is-selected');
            btn.setAttribute('aria-pressed', 'true');
          }
          updateSummary();
        });
      }

      fragment.appendChild(btn);
    }

    grid.appendChild(fragment);
    updateSummary();
  };

  const loadTicketsPage = async (): Promise<void> => {
    const seq = ++pageLoadSeq;
    const params = new URLSearchParams({
      limit: String(TICKETS_PER_PAGE),
      page: String(currentPage),
    });
    if (searchQuery) {
      params.set('search', searchQuery);
    }

    try {
      const res = await getApi<TicketsPageResponse>(
        `/api/raffles/public/${encodeURIComponent(raffle.uuid)}/tickets?${params.toString()}`
      );
      if (seq !== pageLoadSeq) return;
      if (!res.ok) {
        toast.error(res.error || i18n.t('raffle_detail.error_load'));
        return;
      }
      totalPages = Math.max(1, res.total_pages || 1);
      currentPage = Math.max(1, Math.min(totalPages, res.page || 1));
      renderPagination(res);
      renderPageNumbers(res);
    } catch {
      if (seq !== pageLoadSeq) return;
      toast.error(i18n.t('raffle_detail.error_load'));
    }
  };

  const refreshMetadataAndPage = async (): Promise<void> => {
    try {
      const fresh = await getApi<PublicRaffleDetailResponse>(`/api/raffles/public/${encodeURIComponent(raffle.uuid)}`);
      if (fresh.ok && fresh.raffle) {
        availableCount = Math.max(0, fresh.raffle.available_count);
        isCutoffClosed = Boolean(fresh.raffle.is_cutoff_passed);
        cutoffBanner.classList.toggle('is-hidden', !isCutoffClosed);
        randomBtn.disabled = isCutoffClosed;
        reserveBtn.disabled = isCutoffClosed;
        onAvailableChanged(availableCount);
      }
    } catch {}
    await loadTicketsPage();
  };

  const openReserveModal = (ticketsToReserve: number[]): void => {
    if (isCutoffClosed) {
      toast.error(i18n.t('raffle_detail.error_cutoff_passed'));
      return;
    }
    const sorted = [...ticketsToReserve].sort((a, b) => a - b);
    if (sorted.length === 0) {
      toast.error(i18n.t('raffle_detail.error_no_tickets_selected'));
      return;
    }

    const totalFormatted = formatCurrency(sorted.length * raffle.ticket_price, raffle.currency);
    const chipsHtml = sorted
      .map((num) => `<span class="component-badge component-badge--sm">#${escapeHtml(formatTicketNumber(num, totalTickets))}</span>`)
      .join('');
    const stateItemsHtml = MEXICAN_STATES
      .map(
        (st) => `
          <button type="button" class="component-menu__item" data-value="${escapeHtml(st)}">
            <span class="component-menu__item-text">${escapeHtml(st)}</span>
          </button>
        `
      )
      .join('');

    const bodyHtml = `
      <div class="component-modal-form" data-ref="reserve-form">
        <div class="component-modal-summary" data-ref="reserve-summary">
          <p class="component-modal-summary__text">${escapeHtml(i18n.t('raffle_detail.reserve_modal_summary', { count: sorted.length, total: totalFormatted }))}</p>
          <div class="component-modal-summary__chips">${chipsHtml}</div>
        </div>
        <div class="component-modal-field">
          <label class="component-field">
            <input type="tel" class="component-field__input" data-ref="input-buyer-phone" maxlength="13" inputmode="tel" placeholder=" " autocomplete="tel" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffle_detail.reserve_field_phone'))}</span>
          </label>
          <p class="component-modal-field__hint is-hidden" data-ref="buyer-profile-hint"></p>
        </div>
        <div class="component-modal-grid-2">
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-buyer-first-name" maxlength="52" placeholder=" " autocomplete="given-name" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffle_detail.reserve_field_first_name'))}</span>
          </label>
          <label class="component-field">
            <input type="text" class="component-field__input" data-ref="input-buyer-last-name" maxlength="52" placeholder=" " autocomplete="family-name" />
            <span class="component-field__label">${escapeHtml(i18n.t('raffle_detail.reserve_field_last_name'))}</span>
          </label>
        </div>
        <div class="component-dropdown component-dropdown--w-full" data-ref="dropdown-buyer-state">
          <button type="button" class="component-dropdown__trigger component-dropdown__trigger--h55" data-ref="trigger-buyer-state" aria-label="${escapeHtml(i18n.t('raffle_detail.reserve_field_state'))}">
            <div class="component-dropdown__trigger-left">
              ${ICON_LOCATION}
              <span class="component-dropdown__trigger-text component-dropdown__trigger-text--placeholder" data-ref="buyer-state-selected-text">${escapeHtml(i18n.t('raffle_detail.reserve_field_state_placeholder'))}</span>
            </div>
            ${ICON_EXPAND_MORE}
          </button>
          <div class="component-menu-backdrop" data-ref="backdrop-buyer-state">
            <div class="component-menu component-menu--dropdown component-menu--w-full component-menu--h-auto" data-ref="menu-buyer-state">
              <div class="component-menu__search">
                <span class="component-menu__search-icon">${ICON_SEARCH}</span>
                <input class="component-menu__search-input" data-ref="search-buyer-state" type="text" maxlength="50" autocomplete="off" placeholder="${escapeHtml(i18n.t('raffle_detail.reserve_search_state'))}" />
              </div>
              <div class="component-menu__list component-menu__list--scrollable" data-ref="list-buyer-states">${stateItemsHtml}</div>
              <div class="component-menu__empty is-hidden" data-ref="empty-buyer-states">${escapeHtml(i18n.t('raffle_detail.reserve_empty_state'))}</div>
            </div>
          </div>
        </div>
        <div class="is-hidden" data-ref="reserve-turnstile-box"></div>
      </div>
    `;

    let selectedStateMx = '';
    let stateDropdownCtrl: ReturnType<typeof setupDropdown> | null = null;
    let turnstileHandle: TurnstileWidgetHandle | null = null;

    const reserveModalInst = openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('raffle_detail.reserve_modal_confirm'),
      description: i18n.t('raffle_detail.reserve_modal_desc'),
      onClose: () => {
        stateDropdownCtrl?.destroy();
        stateDropdownCtrl = null;
        turnstileHandle?.destroy();
        turnstileHandle = null;
      },
      onConfirm: async (inst) => {
        inst.clearError();
        const phoneRaw = sanitizePhoneInput(inst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-phone"]')?.value || '');
        const firstName = sanitizeNameInput(inst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-first-name"]')?.value || '').trim().replace(/\s+/g, ' ');
        const lastName = sanitizeNameInput(inst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-last-name"]')?.value || '').trim().replace(/\s+/g, ' ');
        const stateMx = selectedStateMx.trim();

        const phoneDigits = phoneRaw.replace(/^\+/, '');
        if (!/^\d{10,12}$/.test(phoneDigits)) {
          inst.showError(i18n.t('raffle_detail.error_phone'));
          return false;
        }
        if (firstName.length < 2 || firstName.length > MAX_NAME_LENGTH || !NAME_ALLOWED_PATTERN.test(firstName)) {
          inst.showError(i18n.t('raffle_detail.error_first_name'));
          return false;
        }
        if (lastName.length < 2 || lastName.length > MAX_NAME_LENGTH || !NAME_ALLOWED_PATTERN.test(lastName)) {
          inst.showError(i18n.t('raffle_detail.error_last_name'));
          return false;
        }
        if (!stateMx) {
          inst.showError(i18n.t('raffle_detail.error_state'));
          return false;
        }

        const turnstileToken = turnstileHandle?.getToken() || '';
        if (turnstileHandle?.isEnabled() && !turnstileToken) {
          inst.showError(i18n.t('raffle_detail.error_turnstile'));
          return false;
        }

        inst.setConfirmLoading(true);
        try {
          const res = await postApi<ReserveResponse>(`/api/raffles/public/${encodeURIComponent(raffle.uuid)}/reserve`, {
            first_name: firstName,
            last_name: lastName,
            phone: phoneRaw,
            state_mx: stateMx,
            tickets: sorted,
            turnstileToken: turnstileToken || undefined,
          });

          if (!res.ok || !res.order) {
            inst.setConfirmLoading(false);
            turnstileHandle?.reset();
            if (res.code === 'TICKETS_UNAVAILABLE') {
              const conflictList = Array.isArray(res.unavailable_tickets)
                ? res.unavailable_tickets.map((n) => `#${formatTicketNumber(n, totalTickets)}`).join(', ')
                : '';
              inst.showError(
                conflictList
                  ? i18n.t('raffle_detail.error_tickets_unavailable', { tickets: conflictList })
                  : i18n.t('raffle_detail.error_reserve')
              );
              await refreshMetadataAndPage();
              return false;
            }
            if (res.code === 'RAFFLE_RESCHEDULED') {
              inst.showError(i18n.t('raffle_detail.error_rescheduled'));
              await refreshMetadataAndPage();
              return false;
            }
            if (res.code === 'RAFFLE_CUTOFF_PASSED') {
              inst.showError(i18n.t('raffle_detail.error_cutoff_passed'));
              await refreshMetadataAndPage();
              return false;
            }
            if (res.code === 'PHONE_UNPAID_LIMIT_REACHED') {
              inst.showError(i18n.t('raffle_detail.error_phone_unpaid_limit'));
              return false;
            }
            if (res.code === 'IP_UNPAID_LIMIT_REACHED') {
              inst.showError(i18n.t('raffle_detail.error_ip_unpaid_limit'));
              return false;
            }
            if (res.code === 'RATE_LIMIT_EXCEEDED') {
              inst.showError(i18n.t('raffle_detail.error_rate_limit'));
              return false;
            }
            inst.showError(res.error || i18n.t('raffle_detail.error_reserve'));
            return false;
          }

          toast.success(i18n.t('raffle_detail.reserve_success'));
          navigate(`/verificar?q=${encodeURIComponent(res.order.phone)}`);
          return true;
        } catch {
          inst.setConfirmLoading(false);
          inst.showError(i18n.t('raffle_detail.error_reserve'));
          return false;
        }
      },
      size: 'md',
      title: i18n.t('raffle_detail.reserve_modal_title'),
    });

    const phoneInput = reserveModalInst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-phone"]');
    const firstNameInput = reserveModalInst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-first-name"]');
    const lastNameInput = reserveModalInst.body.querySelector<HTMLInputElement>('[data-ref="input-buyer-last-name"]');
    const stateDropdownWrap = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="dropdown-buyer-state"]');
    const stateTriggerBtn = reserveModalInst.body.querySelector<HTMLButtonElement>('[data-ref="trigger-buyer-state"]');
    const stateSelectedText = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="buyer-state-selected-text"]');
    const stateSearchInput = reserveModalInst.body.querySelector<HTMLInputElement>('[data-ref="search-buyer-state"]');
    const stateListEl = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="list-buyer-states"]');
    const stateEmptyEl = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="empty-buyer-states"]');
    const profileHint = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="buyer-profile-hint"]');
    const turnstileBox = reserveModalInst.body.querySelector<HTMLElement>('[data-ref="reserve-turnstile-box"]');

    void mountTurnstileWidget(turnstileBox).then((handle) => {
      turnstileHandle = handle;
    });

    const setSelectedStateValue = (stateVal: string): void => {
      selectedStateMx = stateVal;
      if (stateSelectedText) {
        if (stateVal) {
          stateSelectedText.textContent = stateVal;
          stateSelectedText.classList.remove('component-dropdown__trigger-text--placeholder');
        } else {
          stateSelectedText.textContent = i18n.t('raffle_detail.reserve_field_state_placeholder');
          stateSelectedText.classList.add('component-dropdown__trigger-text--placeholder');
        }
      }
      stateListEl?.querySelectorAll<HTMLElement>('[data-value]').forEach((el) => {
        el.classList.toggle('is-active', el.getAttribute('data-value') === stateVal);
      });
    };

    stateDropdownCtrl = setupDropdown(stateDropdownWrap, {
      onClose: () => {
        if (stateSearchInput && stateSearchInput.value) {
          stateSearchInput.value = '';
          stateListEl?.querySelectorAll<HTMLElement>('[data-value]').forEach((el) => el.classList.remove('is-hidden'));
          stateEmptyEl?.classList.add('is-hidden');
        }
      },
      onSelect: (val) => {
        setSelectedStateValue(val);
      },
    });

    stateSearchInput?.addEventListener('input', () => {
      const q = (stateSearchInput.value || '')
        .trim()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
      let visibleCount = 0;
      stateListEl?.querySelectorAll<HTMLElement>('[data-value]').forEach((el) => {
        const val = (el.getAttribute('data-value') || '')
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase();
        const match = !q || val.includes(q);
        el.classList.toggle('is-hidden', !match);
        if (match) visibleCount++;
      });
      stateEmptyEl?.classList.toggle('is-hidden', visibleCount > 0);
    });

    let lookupTimer: number | null = null;
    let lastLookedUpDigits = '';
    let lookupSeq = 0;

    const setFieldsLocked = (locked: boolean): void => {
      if (phoneInput) phoneInput.disabled = locked;
      if (firstNameInput) firstNameInput.disabled = locked;
      if (lastNameInput) lastNameInput.disabled = locked;
      if (stateTriggerBtn) stateTriggerBtn.disabled = locked;
      if (locked) stateDropdownCtrl?.close();
    };

    const runBuyerLookup = async (cleanPhone: string): Promise<void> => {
      const digits = cleanPhone.replace(/^\+/, '');
      if (digits.length < 10 || digits.length > MAX_PHONE_DIGITS || digits === lastLookedUpDigits) {
        return;
      }
      lastLookedUpDigits = digits;
      const seq = ++lookupSeq;
      setFieldsLocked(true);
      if (profileHint) {
        profileHint.textContent = i18n.t('raffle_detail.reserve_profile_searching');
        profileHint.classList.remove('is-hidden');
      }
      try {
        const lookupRes = await getApi<BuyerLookupResponse>(`/api/buyers/lookup?phone=${encodeURIComponent(cleanPhone)}`);
        if (seq !== lookupSeq) return;
        if (lookupRes.ok && lookupRes.found && lookupRes.profile) {
          if (firstNameInput) firstNameInput.value = lookupRes.profile.first_name;
          if (lastNameInput) lastNameInput.value = lookupRes.profile.last_name;
          setSelectedStateValue(lookupRes.profile.state_mx);
          if (profileHint) {
            profileHint.textContent = i18n.t('raffle_detail.reserve_profile_loaded');
            profileHint.classList.remove('is-hidden');
          }
        } else if (profileHint) {
          profileHint.textContent = '';
          profileHint.classList.add('is-hidden');
        }
      } catch {
        if (profileHint) {
          profileHint.textContent = '';
          profileHint.classList.add('is-hidden');
        }
      } finally {
        if (seq === lookupSeq) {
          setFieldsLocked(false);
        }
      }
    };

    phoneInput?.addEventListener('input', () => {
      const sanitized = sanitizePhoneInput(phoneInput.value);
      if (phoneInput.value !== sanitized) {
        phoneInput.value = sanitized;
      }
      if (lookupTimer !== null) {
        window.clearTimeout(lookupTimer);
      }
      const digits = sanitized.replace(/^\+/, '');
      if (digits.length >= 10 && digits.length <= MAX_PHONE_DIGITS) {
        lookupTimer = window.setTimeout(() => {
          lookupTimer = null;
          void runBuyerLookup(sanitized);
        }, 350);
      } else {
        lastLookedUpDigits = '';
        if (profileHint) {
          profileHint.textContent = '';
          profileHint.classList.add('is-hidden');
        }
      }
    });

    firstNameInput?.addEventListener('input', () => {
      const sanitized = sanitizeNameInput(firstNameInput.value);
      if (firstNameInput.value !== sanitized) {
        firstNameInput.value = sanitized;
      }
    });

    lastNameInput?.addEventListener('input', () => {
      const sanitized = sanitizeNameInput(lastNameInput.value);
      if (lastNameInput.value !== sanitized) {
        lastNameInput.value = sanitized;
      }
    });
  };

  const openRandomModal = (): void => {
    if (isCutoffClosed) {
      toast.error(i18n.t('raffle_detail.error_cutoff_passed'));
      return;
    }
    if (availableCount === 0) {
      toast.error(i18n.t('raffle_detail.error_no_available'));
      return;
    }

    const maxQty = Math.min(availableCount, MAX_TICKETS_PER_ORDER);
    let generatedTickets: number[] = [];
    let isGenerating = false;

    const quickQuantities = [1, 2, 3, 5, 10].filter((q) => q <= maxQty);
    const quickButtonsHtml = quickQuantities
      .map(
        (q) =>
          `<button type="button" class="component-button component-button--h34 component-button--secondary" data-random-qty="${q}">${q}</button>`
      )
      .join('');

    const bodyHtml = `
      <div class="component-modal-form" data-ref="random-modal-form">
        <div class="component-modal-field">
          <div class="component-modal-qty-row">
            <label class="component-field">
              <input type="number" min="1" max="${maxQty}" step="1" value="1" class="component-field__input" data-ref="input-random-qty" placeholder=" " />
              <span class="component-field__label">${escapeHtml(i18n.t('raffle_detail.random_modal_qty_label'))}</span>
            </label>
            <button type="button" class="component-button component-button--black" data-ref="btn-run-random">
              ${ICON_SHUFFLE}
              <span data-ref="btn-run-random-label">${escapeHtml(i18n.t('raffle_detail.action_generate'))}</span>
            </button>
          </div>
          ${quickButtonsHtml ? `<div class="component-modal-quick-row">${quickButtonsHtml}</div>` : ''}
        </div>
        <div class="component-modal-summary" data-ref="random-result-box">
          <p class="component-modal-summary__text" data-ref="random-result-title">${escapeHtml(i18n.t('raffle_detail.random_modal_empty'))}</p>
          <div class="component-modal-summary__chips" data-ref="random-result-chips"></div>
        </div>
      </div>
    `;

    const modalInst = openModal({
      bodyHtml,
      confirmClass: 'component-button--black',
      confirmText: i18n.t('raffle_detail.action_reserve'),
      description: i18n.t('raffle_detail.random_modal_desc'),
      onConfirm: (inst) => {
        if (generatedTickets.length === 0) {
          inst.showError(i18n.t('raffle_detail.random_modal_empty'));
          return false;
        }
        selectedTickets.clear();
        for (const num of generatedTickets) {
          selectedTickets.add(num);
        }
        grid.querySelectorAll<HTMLButtonElement>('[data-ticket-number]').forEach((btn) => {
          const num = Number(btn.getAttribute('data-ticket-number'));
          const isSel = selectedTickets.has(num);
          btn.classList.toggle('is-selected', isSel);
          btn.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        });
        updateSummary();
        const chosen = [...generatedTickets];
        setTimeout(() => {
          openReserveModal(chosen);
        }, 230);
        return true;
      },
      size: 'sm',
      title: i18n.t('raffle_detail.random_modal_title'),
    });

    const qtyInput = modalInst.body.querySelector<HTMLInputElement>('[data-ref="input-random-qty"]');
    const runBtn = modalInst.body.querySelector<HTMLButtonElement>('[data-ref="btn-run-random"]');
    const runBtnLabel = modalInst.body.querySelector<HTMLElement>('[data-ref="btn-run-random-label"]');
    const resultTitle = modalInst.body.querySelector<HTMLElement>('[data-ref="random-result-title"]');
    const resultChips = modalInst.body.querySelector<HTMLElement>('[data-ref="random-result-chips"]');

    if (modalInst.confirmBtn) {
      modalInst.confirmBtn.disabled = true;
    }

    const generateNow = async (): Promise<void> => {
      if (isGenerating) return;
      modalInst.clearError();
      const rawQty = Number(qtyInput?.value || 1);
      const safeQty = Math.max(1, Math.min(maxQty, Number.isInteger(rawQty) ? rawQty : 1));
      if (qtyInput) qtyInput.value = String(safeQty);

      isGenerating = true;
      if (runBtn) runBtn.disabled = true;
      if (runBtnLabel) runBtnLabel.textContent = i18n.t('raffle_detail.random_generating');

      try {
        const res = await postApi<RandomTicketsResponse>(
          `/api/raffles/public/${encodeURIComponent(raffle.uuid)}/random-tickets`,
          { count: safeQty }
        );
        if (!res.ok || !Array.isArray(res.tickets) || res.tickets.length === 0) {
          modalInst.showError(res.error || i18n.t('raffle_detail.error_no_available'));
          return;
        }

        generatedTickets = res.tickets;
        if (typeof res.available_count === 'number') {
          availableCount = res.available_count;
          onAvailableChanged(availableCount);
        }

        if (resultTitle) {
          const totalFormatted = formatCurrency(generatedTickets.length * raffle.ticket_price, raffle.currency);
          resultTitle.textContent = `${i18n.t('raffle_detail.random_modal_generated', { count: generatedTickets.length })} · ${totalFormatted}`;
        }
        if (resultChips) {
          resultChips.innerHTML = generatedTickets
            .map((num) => `<span class="component-badge component-badge--sm">#${escapeHtml(formatTicketNumber(num, totalTickets))}</span>`)
            .join('');
        }
        if (modalInst.confirmBtn) {
          modalInst.confirmBtn.disabled = generatedTickets.length === 0;
        }
      } catch {
        modalInst.showError(i18n.t('raffle_detail.error_load'));
      } finally {
        isGenerating = false;
        if (runBtn) runBtn.disabled = false;
        if (runBtnLabel) {
          runBtnLabel.textContent = generatedTickets.length > 0
            ? i18n.t('raffle_detail.action_reroll')
            : i18n.t('raffle_detail.action_generate');
        }
      }
    };

    runBtn?.addEventListener('click', () => {
      void generateNow();
    });

    modalInst.body.querySelectorAll<HTMLButtonElement>('[data-random-qty]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-random-qty') || '1';
        if (qtyInput) qtyInput.value = val;
        void generateNow();
      });
    });
  };

  searchInput.addEventListener('input', () => {
    const nextSearch = searchInput.value.replace(/\D/g, '').trim();
    if (searchTimer !== null) {
      window.clearTimeout(searchTimer);
    }
    searchTimer = window.setTimeout(() => {
      searchTimer = null;
      searchQuery = nextSearch;
      currentPage = 1;
      void loadTicketsPage();
    }, 220);
  });

  clearBtn.addEventListener('click', () => {
    selectedTickets.clear();
    grid.querySelectorAll<HTMLButtonElement>('.component-ticket.is-selected').forEach((btn) => {
      btn.classList.remove('is-selected');
      btn.setAttribute('aria-pressed', 'false');
    });
    updateSummary();
  });

  randomBtn.addEventListener('click', () => {
    openRandomModal();
  });

  reserveBtn.addEventListener('click', () => {
    openReserveModal(Array.from(selectedTickets));
  });

  updateSummary();
  void loadTicketsPage();
  return wrapper;
}

function renderNotFoundState(container: HTMLElement, navigate: (path: string) => void, isError = false): void {
  const state = document.createElement('div');
  state.className = 'component-detail__state';
  state.setAttribute('data-ref', 'raffle-not-found');

  const title = document.createElement('h1');
  title.className = 'component-detail__state-title';
  title.textContent = isError ? i18n.t('raffle_detail.error_load') : i18n.t('raffle_detail.not_found_title');

  const desc = document.createElement('p');
  desc.className = 'component-detail__state-desc';
  desc.textContent = i18n.t('raffle_detail.not_found_desc');

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'component-button component-button--h40 component-button--black';
  backBtn.setAttribute('data-ref', 'btn-back-home');
  backBtn.textContent = i18n.t('raffle_detail.back_to_raffles');
  backBtn.addEventListener('click', () => navigate('/'));

  state.appendChild(title);
  state.appendChild(desc);
  state.appendChild(backBtn);
  container.appendChild(state);
}

async function createRaffleDetailView(uuid: string, navigate: (path: string) => void): Promise<HTMLElement> {
  const container = document.createElement('div');
  container.className = 'component-container component-container--full';
  container.setAttribute('data-ref', 'raffle-detail-layout');

  const block = document.createElement('div');
  block.className = 'component-block component-block--flush';
  block.setAttribute('data-ref', 'raffle-detail-block');

  const topHeader = document.createElement('div');
  topHeader.className = 'component-block__header';
  topHeader.setAttribute('data-ref', 'raffle-detail-top');

  const topLeft = document.createElement('div');
  topLeft.className = 'component-block__left';

  const titleBadge = document.createElement('div');
  titleBadge.className = 'component-title-badge';
  titleBadge.setAttribute('data-ref', 'raffle-detail-title-badge');

  const headerTitle = document.createElement('h1');
  headerTitle.className = 'component-title-badge__text';
  headerTitle.setAttribute('data-ref', 'raffle-detail-title');
  headerTitle.textContent = i18n.t('common.loading');

  titleBadge.appendChild(headerTitle);
  topLeft.appendChild(titleBadge);

  const topActions = document.createElement('div');
  topActions.className = 'component-block__actions';
  topActions.setAttribute('data-ref', 'raffle-detail-top-actions');

  topHeader.appendChild(topLeft);
  topHeader.appendChild(topActions);

  const bottomBody = document.createElement('div');
  bottomBody.className = 'component-block__scrollable';
  bottomBody.setAttribute('data-ref', 'raffle-detail-bottom');

  const detail = document.createElement('div');
  detail.className = 'component-detail';
  detail.setAttribute('data-ref', 'raffle-detail');

  bottomBody.appendChild(detail);
  block.appendChild(topHeader);
  block.appendChild(bottomBody);
  container.appendChild(block);

  try {
    const res = await getApi<PublicRaffleDetailResponse>(`/api/raffles/public/${encodeURIComponent(uuid)}`);
    if (!res.ok || !res.raffle) {
      headerTitle.textContent = i18n.t('raffle_detail.not_found_title');
      renderNotFoundState(detail, navigate, false);
      return container;
    }

    const raffle = res.raffle;
    document.title = `${raffle.name} - Sorteos Capital`;
    headerTitle.textContent = raffle.name;

    const meta = document.createElement('div');
    meta.className = 'component-detail__meta';
    meta.setAttribute('data-ref', 'raffle-detail-meta');

    meta.appendChild(
      buildMetaCard(
        i18n.t('raffle_detail.cutoff_date_label'),
        formatDateTime(raffle.cutoff_date),
        'meta-cutoff-date'
      )
    );
    meta.appendChild(
      buildMetaCard(
        i18n.t('raffle_detail.end_date_label'),
        formatDateTime(raffle.end_date),
        'meta-end-date'
      )
    );
    meta.appendChild(
      buildMetaCard(
        i18n.t('raffle_detail.price_label'),
        formatCurrency(raffle.ticket_price, raffle.currency),
        'meta-ticket-price'
      )
    );
    const availableCard = buildMetaCard(
      i18n.t('raffle_detail.tickets_count_label'),
      i18n.t('raffle_detail.available_count_value', {
        available: formatCount(raffle.available_count),
        total: formatCount(raffle.ticket_count),
      }),
      'meta-ticket-count'
    );
    meta.appendChild(availableCard);
    detail.appendChild(meta);

    const minPaidPercent = typeof raffle.min_paid_percent === 'number' && raffle.min_paid_percent > 0
      ? raffle.min_paid_percent
      : null;
    const paidPercent = typeof raffle.paid_percent === 'number' ? raffle.paid_percent : 0;
    const isRescheduledState = raffle.status === 'rescheduled' ||
      (Boolean(raffle.is_cutoff_passed) && minPaidPercent !== null && paidPercent < minPaidPercent);

    if (isRescheduledState) {
      const rescheduleBox = document.createElement('section');
      rescheduleBox.className = 'component-threshold component-threshold--warning';
      rescheduleBox.setAttribute('data-ref', 'raffle-rescheduled-banner');
      rescheduleBox.innerHTML = `
        <div class="component-threshold__head">
          <h2 class="component-threshold__title">${escapeHtml(i18n.t('raffle_detail.rescheduled_title'))}</h2>
          <span class="component-badge component-badge--sm component-badge--warning">${escapeHtml(i18n.t('raffle_detail.rescheduled_badge'))}</span>
        </div>
        <p class="component-threshold__text">${escapeHtml(
          minPaidPercent !== null
            ? i18n.t('raffle_detail.rescheduled_desc_threshold', { min: minPaidPercent })
            : i18n.t('raffle_detail.rescheduled_desc_generic')
        )}</p>
      `;
      detail.appendChild(rescheduleBox);
    } else if (minPaidPercent !== null) {
      const thresholdBox = document.createElement('section');
      thresholdBox.className = 'component-threshold';
      thresholdBox.setAttribute('data-ref', 'raffle-threshold-box');
      const clampedPaid = Math.max(0, Math.min(100, paidPercent));
      const progressHtml = raffle.show_paid_progress
        ? `
          <div class="component-threshold__progress" data-ref="raffle-threshold-progress">
            <div class="component-threshold__bar" role="progressbar" aria-valuenow="${clampedPaid}" aria-valuemin="0" aria-valuemax="100">
              <div class="component-threshold__fill" style="width:${clampedPaid}%;"></div>
              <div class="component-threshold__marker" style="left:${minPaidPercent}%;"></div>
            </div>
            <div class="component-threshold__stats">
              <span>${escapeHtml(i18n.t('raffle_detail.threshold_paid_label', { percent: clampedPaid }))}</span>
              <span>${escapeHtml(i18n.t('raffle_detail.threshold_goal_label', { min: minPaidPercent }))}</span>
            </div>
          </div>
        `
        : '';

      thresholdBox.innerHTML = `
        <div class="component-threshold__head">
          <h2 class="component-threshold__title">${escapeHtml(i18n.t('raffle_detail.threshold_title'))}</h2>
          <span class="component-badge component-badge--sm">${escapeHtml(i18n.t('raffle_detail.threshold_badge', { min: minPaidPercent }))}</span>
        </div>
        <p class="component-threshold__text">${escapeHtml(i18n.t('raffle_detail.threshold_desc', { min: minPaidPercent }))}</p>
        ${progressHtml}
      `;
      detail.appendChild(thresholdBox);
    }

    detail.appendChild(buildCarousel(raffle));

    if (raffle.description) {
      const descSection = document.createElement('section');
      descSection.className = 'component-detail__section';
      descSection.setAttribute('data-ref', 'raffle-description-section');

      const descTitle = document.createElement('h2');
      descTitle.className = 'component-detail__section-title';
      descTitle.textContent = i18n.t('raffle_detail.description_title');

      const descBody = document.createElement('p');
      descBody.className = 'component-detail__description';
      descBody.setAttribute('data-ref', 'raffle-description-text');
      descBody.textContent = raffle.description;

      descSection.appendChild(descTitle);
      descSection.appendChild(descBody);
      detail.appendChild(descSection);
    }

    const availableValueEl = availableCard.querySelector<HTMLElement>('[data-ref="meta-ticket-count-value"]');
    detail.appendChild(
      buildTicketsSection(raffle, navigate, (nextAvailable) => {
        if (availableValueEl) {
          availableValueEl.textContent = i18n.t('raffle_detail.available_count_value', {
            available: formatCount(nextAvailable),
            total: formatCount(raffle.ticket_count),
          });
        }
      })
    );
  } catch {
    headerTitle.textContent = i18n.t('raffle_detail.error_load');
    renderNotFoundState(detail, navigate, true);
  }

  return container;
}

export {
  createRaffleDetailView
};
