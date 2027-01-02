import { Language } from '../types/common.types.js';

const AVAILABLE_LANGUAGES: Language[] = [
  { code: 'es', name: 'Español' },
];

const DEFAULT_LANGUAGE = 'es';

function getLanguageName(code: string): string {
  const found = AVAILABLE_LANGUAGES.find((l) => l.code.toLowerCase() === (code || '').toLowerCase());
  return found ? found.name : 'Español';
}

export { AVAILABLE_LANGUAGES, DEFAULT_LANGUAGE, getLanguageName };
