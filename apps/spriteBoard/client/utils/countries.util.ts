import { i18n } from '../i18n/i18n.service.js';

interface CountryOption {
  code: string;
  name: string;
  searchKey: string;
}

const WORLD_COUNTRY_CODES: readonly string[] = [
  'AD', 'AE', 'AF', 'AG', 'AL', 'AM', 'AO', 'AR', 'AT', 'AU', 'AZ',
  'BA', 'BB', 'BD', 'BE', 'BF', 'BG', 'BH', 'BI', 'BJ', 'BN', 'BO', 'BR', 'BS', 'BT', 'BW', 'BY', 'BZ',
  'CA', 'CD', 'CF', 'CG', 'CH', 'CI', 'CL', 'CM', 'CN', 'CO', 'CR', 'CU', 'CV', 'CY', 'CZ',
  'DE', 'DJ', 'DK', 'DM', 'DO', 'DZ',
  'EC', 'EE', 'EG', 'ER', 'ES', 'ET',
  'FI', 'FJ', 'FM', 'FR',
  'GA', 'GB', 'GD', 'GE', 'GH', 'GM', 'GN', 'GQ', 'GR', 'GT', 'GW', 'GY',
  'HK', 'HN', 'HR', 'HT', 'HU',
  'ID', 'IE', 'IL', 'IN', 'IQ', 'IR', 'IS', 'IT',
  'JM', 'JO', 'JP',
  'KE', 'KG', 'KH', 'KI', 'KM', 'KN', 'KP', 'KR', 'KW', 'KZ',
  'LA', 'LB', 'LC', 'LI', 'LK', 'LR', 'LS', 'LT', 'LU', 'LV', 'LY',
  'MA', 'MC', 'MD', 'ME', 'MG', 'MH', 'MK', 'ML', 'MM', 'MN', 'MO', 'MR', 'MT', 'MU', 'MV', 'MW', 'MX', 'MY', 'MZ',
  'NA', 'NE', 'NG', 'NI', 'NL', 'NO', 'NP', 'NR', 'NZ',
  'OM',
  'PA', 'PE', 'PG', 'PH', 'PK', 'PL', 'PR', 'PS', 'PT', 'PW', 'PY',
  'QA',
  'RO', 'RS', 'RU', 'RW',
  'SA', 'SB', 'SC', 'SD', 'SE', 'SG', 'SI', 'SK', 'SL', 'SM', 'SN', 'SO', 'SR', 'SS', 'ST', 'SV', 'SY', 'SZ',
  'TD', 'TG', 'TH', 'TJ', 'TL', 'TM', 'TN', 'TO', 'TR', 'TT', 'TV', 'TW', 'TZ',
  'UA', 'UG', 'US', 'UY', 'UZ',
  'VA', 'VC', 'VE', 'VN', 'VU',
  'WS',
  'XK',
  'YE',
  'ZA', 'ZM', 'ZW',
];

const COUNTRY_CODE_SET = new Set<string>(WORLD_COUNTRY_CODES);
const displayNamesCache = new Map<string, Intl.DisplayNames | null>();

function getDisplayNames(lang: string): Intl.DisplayNames | null {
  const cleanLang = (lang || 'es').trim().toLowerCase() || 'es';
  if (displayNamesCache.has(cleanLang)) {
    return displayNamesCache.get(cleanLang) ?? null;
  }
  let instance: Intl.DisplayNames | null = null;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      instance = new Intl.DisplayNames([cleanLang, 'es'], { type: 'region' });
    }
  } catch {
    instance = null;
  }
  displayNamesCache.set(cleanLang, instance);
  return instance;
}

function normalizeCountryCode(raw: string | null | undefined): string {
  if (!raw) return '';
  const upper = raw.trim().toUpperCase();
  if (!upper || upper === 'GLOBAL' || !COUNTRY_CODE_SET.has(upper)) {
    return '';
  }
  return upper;
}

function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function getCountryDisplayName(code: string | null | undefined, lang?: string): string {
  const normalized = normalizeCountryCode(code);
  if (!normalized) {
    return i18n.t('canvas.secret_country_global');
  }
  const activeLang = lang || i18n.getLanguage();
  const displayNames = getDisplayNames(activeLang);
  if (displayNames) {
    try {
      const resolved = displayNames.of(normalized);
      if (resolved && resolved.trim()) {
        return resolved;
      }
    } catch {}
  }
  return normalized;
}

function getCountryOptions(lang?: string): CountryOption[] {
  const activeLang = lang || i18n.getLanguage();
  const globalName = i18n.t('canvas.secret_country_global');
  const globalOption: CountryOption = {
    code: '',
    name: globalName,
    searchKey: `${normalizeSearchText(globalName)} global anonimo`,
  };

  const countryList: CountryOption[] = WORLD_COUNTRY_CODES.map((code) => {
    const name = getCountryDisplayName(code, activeLang);
    return {
      code,
      name,
      searchKey: `${normalizeSearchText(name)} ${code.toLowerCase()}`,
    };
  });

  countryList.sort((a, b) => a.name.localeCompare(b.name, activeLang, { sensitivity: 'base' }));

  return [globalOption, ...countryList];
}

export {
  getCountryDisplayName,
  getCountryOptions,
  normalizeCountryCode,
  WORLD_COUNTRY_CODES
};

export type {
  CountryOption
};
