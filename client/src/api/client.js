const API_BASE = '/api/rct';

// In-memory access token store. Kept outside React state so the fetch
// wrapper below can read/write it without needing a hook context —
// this whole file is meant to be portable as-is if merged into Synapse.
let accessToken = null;
let refreshPromise = null;

export function setAccessToken(token) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

async function doRefresh() {
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) {
    accessToken = null;
    throw new Error('refresh-failed');
  }
  const data = await res.json();
  accessToken = data.accessToken;
  return data;
}

export async function apiFetch(path, { method = 'GET', body, retry = true } = {}) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = isForm ? {} : { 'Content-Type': 'application/json' };
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    credentials: 'include',
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });

  if (res.status === 401 && retry) {
    try {
      refreshPromise = refreshPromise || doRefresh();
      await refreshPromise;
    } catch {
      throw new ApiError('Session expired', 401);
    } finally {
      refreshPromise = null;
    }
    return apiFetch(path, { method, body, retry: false });
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(data?.error || `Request failed (${res.status})`, res.status);
  }
  return data;
}

// Downloads a private file (Bearer-auth'd, so a plain <a href> won't carry
// the token) by fetching it as a blob and triggering a save via a temporary
// object URL.
export async function apiDownload(path, filename) {
  const headers = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const res = await fetch(`${API_BASE}${path}`, { headers, credentials: 'include' });
  if (!res.ok) throw new ApiError('Download failed', res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'download';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}
