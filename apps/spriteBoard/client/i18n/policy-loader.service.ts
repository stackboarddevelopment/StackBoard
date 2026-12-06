import { DEFAULT_LANGUAGE } from '../utils/languages.util.js';

type HelpSection = 'cookies' | 'faq' | 'privacy' | 'refunds' | 'security' | 'terms';

interface PolicyCallout {
  body: string;
  title: string;
  tone: 'info' | 'warning';
}

interface PolicyFaqItem {
  answer: string;
  id: string;
  question: string;
}

interface PolicyFaqGroup {
  id: string;
  items: PolicyFaqItem[];
  title: string;
}

interface PolicyTable {
  headers: string[];
  rows: string[][];
}

interface PolicySection {
  callout?: PolicyCallout;
  id: string;
  items?: string[];
  paragraphs?: string[];
  table?: PolicyTable;
  title: string;
}

interface PolicyDocument {
  badge: string;
  effectiveDate: string;
  faqGroups?: PolicyFaqGroup[];
  lastUpdated: string;
  sections: PolicySection[];
  subtitle: string;
  summary: string;
  title: string;
  version: string;
}

type PolicyLoader = () => Promise<{ default: PolicyDocument }>;

const POLICY_LOADERS: Record<string, Record<HelpSection, PolicyLoader>> = {
  ar: {
    cookies: () => import('./policies/ar/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/ar/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/ar/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/ar/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/ar/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/ar/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  ca: {
    cookies: () => import('./policies/ca/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/ca/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/ca/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/ca/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/ca/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/ca/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  cs: {
    cookies: () => import('./policies/cs/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/cs/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/cs/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/cs/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/cs/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/cs/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  da: {
    cookies: () => import('./policies/da/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/da/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/da/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/da/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/da/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/da/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  de: {
    cookies: () => import('./policies/de/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/de/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/de/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/de/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/de/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/de/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  el: {
    cookies: () => import('./policies/el/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/el/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/el/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/el/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/el/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/el/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  en: {
    cookies: () => import('./policies/en/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/en/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/en/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/en/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/en/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/en/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  es: {
    cookies: () => import('./policies/es/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/es/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/es/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/es/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/es/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/es/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  eu: {
    cookies: () => import('./policies/eu/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/eu/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/eu/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/eu/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/eu/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/eu/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  fi: {
    cookies: () => import('./policies/fi/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/fi/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/fi/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/fi/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/fi/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/fi/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  fr: {
    cookies: () => import('./policies/fr/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/fr/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/fr/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/fr/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/fr/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/fr/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  gl: {
    cookies: () => import('./policies/gl/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/gl/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/gl/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/gl/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/gl/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/gl/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  hi: {
    cookies: () => import('./policies/hi/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/hi/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/hi/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/hi/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/hi/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/hi/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  id: {
    cookies: () => import('./policies/id/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/id/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/id/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/id/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/id/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/id/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  it: {
    cookies: () => import('./policies/it/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/it/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/it/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/it/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/it/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/it/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  ja: {
    cookies: () => import('./policies/ja/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/ja/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/ja/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/ja/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/ja/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/ja/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  ko: {
    cookies: () => import('./policies/ko/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/ko/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/ko/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/ko/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/ko/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/ko/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  nl: {
    cookies: () => import('./policies/nl/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/nl/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/nl/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/nl/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/nl/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/nl/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  pl: {
    cookies: () => import('./policies/pl/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/pl/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/pl/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/pl/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/pl/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/pl/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  pt: {
    cookies: () => import('./policies/pt/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/pt/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/pt/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/pt/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/pt/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/pt/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  ru: {
    cookies: () => import('./policies/ru/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/ru/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/ru/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/ru/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/ru/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/ru/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  sv: {
    cookies: () => import('./policies/sv/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/sv/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/sv/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/sv/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/sv/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/sv/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  tr: {
    cookies: () => import('./policies/tr/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/tr/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/tr/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/tr/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/tr/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/tr/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  uk: {
    cookies: () => import('./policies/uk/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/uk/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/uk/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/uk/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/uk/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/uk/terms.json') as Promise<{ default: PolicyDocument }>,
  },
  zh: {
    cookies: () => import('./policies/zh/cookies.json') as Promise<{ default: PolicyDocument }>,
    faq: () => import('./policies/zh/faq.json') as Promise<{ default: PolicyDocument }>,
    privacy: () => import('./policies/zh/privacy.json') as Promise<{ default: PolicyDocument }>,
    refunds: () => import('./policies/zh/refunds.json') as Promise<{ default: PolicyDocument }>,
    security: () => import('./policies/zh/security.json') as Promise<{ default: PolicyDocument }>,
    terms: () => import('./policies/zh/terms.json') as Promise<{ default: PolicyDocument }>,
  },
};

const policyCache = new Map<string, PolicyDocument>();

async function loadPolicyDocument(section: HelpSection, lang?: string): Promise<PolicyDocument> {
  const normalizedLang = (lang || DEFAULT_LANGUAGE).trim().toLowerCase();
  const hasLocalizedSection = Boolean(POLICY_LOADERS[normalizedLang]?.[section]);
  const resolvedLang = hasLocalizedSection ? normalizedLang : DEFAULT_LANGUAGE;
  const cacheKey = `${resolvedLang}:${section}`;

  const cached = policyCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const loader = POLICY_LOADERS[resolvedLang]?.[section] ?? POLICY_LOADERS[DEFAULT_LANGUAGE]?.[section];
  if (!loader) {
    throw new Error(`Missing policy loader for ${resolvedLang}:${section}`);
  }
  const mod = await loader();
  const doc = (mod && 'default' in mod ? mod.default : mod) as PolicyDocument;
  policyCache.set(cacheKey, doc);
  return doc;
}

export {
  loadPolicyDocument
};

export type {
  HelpSection,
  PolicyCallout,
  PolicyDocument,
  PolicyFaqGroup,
  PolicyFaqItem,
  PolicySection,
  PolicyTable
};
