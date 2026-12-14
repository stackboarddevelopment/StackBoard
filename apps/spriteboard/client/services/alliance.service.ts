import { deleteApi, getApi, postApi } from './api.service.js';
import { i18n } from '../i18n/i18n.service.js';

type AllianceRole = 'leader' | 'admin' | 'moderator' | 'member';
type AllianceSort = 'pixels' | 'members' | 'newest';

interface AllianceHqItem {
  allianceUuid: string;
  hqHeight: number;
  hqWidth: number;
  hqX: number;
  hqY: number;
  name: string;
}

interface AllianceSummary {
  avatarUrl: string | null;
  bannerUrl: string | null;
  canvasId: number;
  createdAt: string;
  hqHeight: number;
  hqPlaced: boolean;
  hqSetAt: string | null;
  hqWidth: number;
  hqX: number | null;
  hqY: number | null;
  id: number;
  isBanned: boolean;
  leaderUserId: number;
  leaderUsername: string;
  maxMembers: number;
  memberCount: number;
  myRole: AllianceRole | null;
  name: string;
  totalPixelsPlaced: number;
  uuid: string;
}

interface AllianceMemberItem {
  avatarUrl: string | null;
  joinedAt: string;
  pixelsPlacedCount: number;
  role: AllianceRole;
  userId: number;
  username: string;
}

interface AllianceBanItem {
  avatarUrl: string | null;
  bannedByUserId: number;
  bannedByUsername: string;
  createdAt: string;
  reason: string | null;
  userId: number;
  username: string;
}

interface AllianceListResponse {
  alliances: AllianceSummary[];
  canvasId: number;
  code?: string;
  error?: string;
  limit: number;
  ok: boolean;
  page: number;
  total: number;
  totalPages: number;
}

interface AllianceHqsResponse {
  canvasId: number;
  hqs: AllianceHqItem[];
  ok: boolean;
}

interface MyAllianceResponse {
  alliance: AllianceSummary | null;
  canvasId: number;
  membership: {
    joinedAt: string;
    pixelsPlacedCount: number;
    role: AllianceRole;
    userId: number;
  } | null;
  ok: boolean;
}

interface AllianceDetailResponse {
  alliance?: AllianceSummary;
  code?: string;
  coinsBalance?: number;
  error?: string;
  ok: boolean;
}

interface AllianceMembersResponse {
  code?: string;
  error?: string;
  limit: number;
  members: AllianceMemberItem[];
  ok: boolean;
  page: number;
  total: number;
  totalPages: number;
}

interface AllianceBansResponse {
  bans: AllianceBanItem[];
  code?: string;
  error?: string;
  ok: boolean;
}

interface BasicResponse {
  code?: string;
  error?: string;
  ok: boolean;
}

interface OverlayUploadResponse {
  code?: string;
  error?: string;
  imageKey?: string;
  imageUrl?: string;
  mimeType?: string;
  ok: boolean;
  size?: number;
}

function listAlliances(params: {
  limit?: number;
  page?: number;
  search?: string;
  sort?: AllianceSort;
}): Promise<AllianceListResponse> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.sort) qs.set('sort', params.sort);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return getApi<AllianceListResponse>(`/api/alliances?${qs.toString()}`);
}

function listCanvasHqs(): Promise<AllianceHqsResponse> {
  return getApi<AllianceHqsResponse>('/api/alliances/hqs');
}

function getMyAlliance(): Promise<MyAllianceResponse> {
  return getApi<MyAllianceResponse>('/api/alliances/me');
}

function getAllianceDetail(uuid: string): Promise<AllianceDetailResponse> {
  return getApi<AllianceDetailResponse>(`/api/alliances/${encodeURIComponent(uuid)}`);
}

function listAllianceMembers(
  uuid: string,
  params: { limit?: number; page?: number; search?: string }
): Promise<AllianceMembersResponse> {
  const qs = new URLSearchParams();
  if (params.search) qs.set('search', params.search);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  return getApi<AllianceMembersResponse>(
    `/api/alliances/${encodeURIComponent(uuid)}/members?${qs.toString()}`
  );
}

function listAllianceBans(uuid: string): Promise<AllianceBansResponse> {
  return getApi<AllianceBansResponse>(`/api/alliances/${encodeURIComponent(uuid)}/bans`);
}

function createAlliance(name: string): Promise<AllianceDetailResponse> {
  return postApi<AllianceDetailResponse>('/api/alliances', { name });
}

function renameAlliance(uuid: string, name: string): Promise<AllianceDetailResponse> {
  return postApi<AllianceDetailResponse>(`/api/alliances/${encodeURIComponent(uuid)}/rename`, { name });
}

function setAllianceHq(
  uuid: string,
  hqX: number,
  hqY: number
): Promise<AllianceDetailResponse> {
  return postApi<AllianceDetailResponse>(`/api/alliances/${encodeURIComponent(uuid)}/hq`, {
    hqX,
    hqY,
  });
}

function joinAlliance(uuid: string): Promise<AllianceDetailResponse> {
  return postApi<AllianceDetailResponse>(`/api/alliances/${encodeURIComponent(uuid)}/join`, {});
}

function leaveAlliance(uuid: string): Promise<BasicResponse> {
  return postApi<BasicResponse>(`/api/alliances/${encodeURIComponent(uuid)}/leave`, {});
}

function kickAllianceMember(
  uuid: string,
  userId: number,
  reason?: string
): Promise<BasicResponse> {
  return postApi<BasicResponse>(`/api/alliances/${encodeURIComponent(uuid)}/kick`, {
    reason,
    userId,
  });
}

function unbanAllianceMember(uuid: string, userId: number): Promise<BasicResponse> {
  return postApi<BasicResponse>(`/api/alliances/${encodeURIComponent(uuid)}/unban`, {
    userId,
  });
}

function updateAllianceMemberRole(
  uuid: string,
  userId: number,
  role: 'admin' | 'moderator' | 'member'
): Promise<BasicResponse> {
  return postApi<BasicResponse>(`/api/alliances/${encodeURIComponent(uuid)}/role`, {
    role,
    userId,
  });
}

function transferAllianceLeadership(
  uuid: string,
  userId: number
): Promise<AllianceDetailResponse> {
  return postApi<AllianceDetailResponse>(
    `/api/alliances/${encodeURIComponent(uuid)}/transfer`,
    { userId }
  );
}

function disbandAlliance(uuid: string): Promise<BasicResponse> {
  return deleteApi<BasicResponse>(`/api/alliances/${encodeURIComponent(uuid)}`);
}

async function uploadAllianceAvatar(uuid: string, file: File): Promise<AllianceDetailResponse> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch(`/api/alliances/${encodeURIComponent(uuid)}/avatar`, {
    body: formData,
    headers: {
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return (await res.json()) as AllianceDetailResponse;
}

async function uploadAllianceBanner(uuid: string, file: File): Promise<AllianceDetailResponse> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch(`/api/alliances/${encodeURIComponent(uuid)}/banner`, {
    body: formData,
    headers: {
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return (await res.json()) as AllianceDetailResponse;
}

async function uploadOverlayImage(file: File): Promise<OverlayUploadResponse> {
  const formData = new FormData();
  formData.append('image', file);
  const res = await fetch('/api/alliances/overlays/upload', {
    body: formData,
    headers: {
      'X-App-Language': i18n.getLanguage(),
    },
    method: 'POST',
  });
  return (await res.json()) as OverlayUploadResponse;
}

function deleteOverlayImage(imageKey: string): Promise<BasicResponse> {
  return deleteApi<BasicResponse>('/api/alliances/overlays/image', { imageKey });
}

export {
  createAlliance,
  deleteOverlayImage,
  disbandAlliance,
  getAllianceDetail,
  getMyAlliance,
  joinAlliance,
  kickAllianceMember,
  leaveAlliance,
  listAllianceBans,
  listAllianceMembers,
  listAlliances,
  listCanvasHqs,
  renameAlliance,
  setAllianceHq,
  transferAllianceLeadership,
  unbanAllianceMember,
  updateAllianceMemberRole,
  uploadAllianceAvatar,
  uploadAllianceBanner,
  uploadOverlayImage,
};

export type {
  AllianceBanItem,
  AllianceHqItem,
  AllianceMemberItem,
  AllianceRole,
  AllianceSort,
  AllianceSummary,
  MyAllianceResponse,
  OverlayUploadResponse,
};
