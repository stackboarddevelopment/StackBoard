interface CountryTimezoneEntry {
  country: string;
  timezones: string[];
}

const COUNTRY_TIMEZONES: CountryTimezoneEntry[] = [
  { country: 'Alemania', timezones: ['Europe/Berlin'] },
  { country: 'Arabia Saudita', timezones: ['Asia/Riyadh'] },
  { country: 'Argentina', timezones: ['America/Argentina/Buenos_Aires', 'America/Argentina/Cordoba', 'America/Argentina/Mendoza'] },
  { country: 'Australia', timezones: ['Australia/Sydney', 'Australia/Melbourne', 'Australia/Brisbane', 'Australia/Perth', 'Australia/Adelaide'] },
  { country: 'Austria', timezones: ['Europe/Vienna'] },
  { country: 'Bélgica', timezones: ['Europe/Brussels'] },
  { country: 'Bolivia', timezones: ['America/La_Paz'] },
  { country: 'Brasil', timezones: ['America/Sao_Paulo', 'America/Manaus', 'America/Fortaleza', 'America/Recife'] },
  { country: 'Canadá', timezones: ['America/Toronto', 'America/Vancouver', 'America/Montreal', 'America/Edmonton', 'America/Halifax', 'America/Winnipeg'] },
  { country: 'Chile', timezones: ['America/Santiago', 'Pacific/Easter'] },
  { country: 'China', timezones: ['Asia/Shanghai', 'Asia/Hong_Kong', 'Asia/Urumqi'] },
  { country: 'Colombia', timezones: ['America/Bogota'] },
  { country: 'Corea del Sur', timezones: ['Asia/Seoul'] },
  { country: 'Costa Rica', timezones: ['America/Costa_Rica'] },
  { country: 'Cuba', timezones: ['America/Havana'] },
  { country: 'Dinamarca', timezones: ['Europe/Copenhagen'] },
  { country: 'Ecuador', timezones: ['America/Guayaquil', 'Pacific/Galapagos'] },
  { country: 'Egipto', timezones: ['Africa/Cairo'] },
  { country: 'El Salvador', timezones: ['America/El_Salvador'] },
  { country: 'Emiratos Árabes Unidos', timezones: ['Asia/Dubai'] },
  { country: 'España', timezones: ['Europe/Madrid', 'Atlantic/Canary'] },
  { country: 'Estados Unidos', timezones: ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Phoenix', 'America/Anchorage', 'Pacific/Honolulu'] },
  { country: 'Filipinas', timezones: ['Asia/Manila'] },
  { country: 'Finlandia', timezones: ['Europe/Helsinki'] },
  { country: 'Francia', timezones: ['Europe/Paris'] },
  { country: 'Grecia', timezones: ['Europe/Athens'] },
  { country: 'Guatemala', timezones: ['America/Guatemala'] },
  { country: 'Honduras', timezones: ['America/Tegucigalpa'] },
  { country: 'Hungría', timezones: ['Europe/Budapest'] },
  { country: 'India', timezones: ['Asia/Kolkata'] },
  { country: 'Indonesia', timezones: ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] },
  { country: 'Irlanda', timezones: ['Europe/Dublin'] },
  { country: 'Islandia', timezones: ['Atlantic/Reykjavik'] },
  { country: 'Israel', timezones: ['Asia/Jerusalem'] },
  { country: 'Italia', timezones: ['Europe/Rome'] },
  { country: 'Japón', timezones: ['Asia/Tokyo'] },
  { country: 'Kenia', timezones: ['Africa/Nairobi'] },
  { country: 'Malasia', timezones: ['Asia/Kuala_Lumpur'] },
  { country: 'Marruecos', timezones: ['Africa/Casablanca'] },
  { country: 'México', timezones: ['America/Mexico_City', 'America/Monterrey', 'America/Cancun', 'America/Tijuana', 'America/Merida', 'America/Chihuahua', 'America/Hermosillo'] },
  { country: 'Nicaragua', timezones: ['America/Managua'] },
  { country: 'Nigeria', timezones: ['Africa/Lagos'] },
  { country: 'Noruega', timezones: ['Europe/Oslo'] },
  { country: 'Nueva Zelanda', timezones: ['Pacific/Auckland'] },
  { country: 'Países Bajos', timezones: ['Europe/Amsterdam'] },
  { country: 'Pakistán', timezones: ['Asia/Karachi'] },
  { country: 'Panamá', timezones: ['America/Panama'] },
  { country: 'Paraguay', timezones: ['America/Asuncion'] },
  { country: 'Perú', timezones: ['America/Lima'] },
  { country: 'Polonia', timezones: ['Europe/Warsaw'] },
  { country: 'Portugal', timezones: ['Europe/Lisbon', 'Atlantic/Azores'] },
  { country: 'Puerto Rico', timezones: ['America/Puerto_Rico'] },
  { country: 'Reino Unido', timezones: ['Europe/London'] },
  { country: 'República Checa', timezones: ['Europe/Prague'] },
  { country: 'República Dominicana', timezones: ['America/Santo_Domingo'] },
  { country: 'Rumanía', timezones: ['Europe/Bucharest'] },
  { country: 'Rusia', timezones: ['Europe/Moscow', 'Asia/Yekaterinburg', 'Asia/Novosibirsk', 'Asia/Vladivostok'] },
  { country: 'Singapur', timezones: ['Asia/Singapore'] },
  { country: 'Sudáfrica', timezones: ['Africa/Johannesburg'] },
  { country: 'Suecia', timezones: ['Europe/Stockholm'] },
  { country: 'Suiza', timezones: ['Europe/Zurich'] },
  { country: 'Tailandia', timezones: ['Asia/Bangkok'] },
  { country: 'Taiwán', timezones: ['Asia/Taipei'] },
  { country: 'Turquía', timezones: ['Europe/Istanbul'] },
  { country: 'Ucrania', timezones: ['Europe/Kyiv'] },
  { country: 'Uruguay', timezones: ['America/Montevideo'] },
  { country: 'Venezuela', timezones: ['America/Caracas'] },
  { country: 'Vietnam', timezones: ['Asia/Ho_Chi_Minh'] },
];

function getAllSupportedTimezones(): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const entry of COUNTRY_TIMEZONES) {
    for (const tz of entry.timezones) {
      if (!seen.has(tz)) {
        seen.add(tz);
        result.push(tz);
      }
    }
  }

  const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  if (typeof intlAny.supportedValuesOf === 'function') {
    try {
      for (const tz of intlAny.supportedValuesOf('timeZone')) {
        if (!seen.has(tz)) {
          seen.add(tz);
          result.push(tz);
        }
      }
    } catch {}
  }

  return result.sort((a, b) => a.localeCompare(b));
}

function getCountryByTimezone(timezone: string): string {
  for (const entry of COUNTRY_TIMEZONES) {
    if (entry.timezones.includes(timezone)) {
      return entry.country;
    }
  }
  const parts = timezone.split('/');
  return parts[0] || '';
}

function formatTimezoneOffset(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const tzPart = parts.find((p) => p.type === 'timeZoneName');
    return tzPart ? tzPart.value : '';
  } catch {
    return '';
  }
}

export {
  COUNTRY_TIMEZONES,
  formatTimezoneOffset,
  getAllSupportedTimezones,
  getCountryByTimezone
};

export type {
  CountryTimezoneEntry
};
