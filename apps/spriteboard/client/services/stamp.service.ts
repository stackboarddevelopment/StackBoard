import { getApi } from './api.service.js';
import { i18n } from '../i18n/i18n.service.js';

interface StampConfigResponse {
  baseCoins: number;
  code?: string;
  cooldownSeconds: number;
  error?: string;
  maxDimension: number;
  minDimension: number;
  ok: boolean;
  retryAfterSeconds: number;
}

interface ApplyImageStampPayload {
  file: File;
  height: number;
  pixelsBase64: string;
  width: number;
  x: number;
  y: number;
}

interface ApplyImageStampResponse {
  code?: string;
  coinCost?: number;
  coins_balance?: number;
  coinsBalance?: number;
  cooldownSeconds?: number;
  error?: string;
  height?: number;
  imageUrl?: string;
  ok: boolean;
  retryAfterSeconds?: number;
  stampUuid?: string;
  visiblePixels?: number;
  width?: number;
  x?: number;
  y?: number;
}

function getStampConfig(): Promise<StampConfigResponse> {
  return getApi<StampConfigResponse>('/api/canvas/stamp/config');
}

async function applyImageStamp(payload: ApplyImageStampPayload): Promise<ApplyImageStampResponse> {
  const formData = new FormData();
  formData.append('image', payload.file);
  formData.append('x', String(payload.x));
  formData.append('y', String(payload.y));
  formData.append('width', String(payload.width));
  formData.append('height', String(payload.height));
  formData.append('pixelsBase64', payload.pixelsBase64);

  const res = await fetch('/api/canvas/stamp', {
    body: formData,
    headers: {
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return (await res.json()) as ApplyImageStampResponse;
}

export {
  applyImageStamp,
  getStampConfig,
};

export type {
  ApplyImageStampPayload,
  ApplyImageStampResponse,
  StampConfigResponse,
};
