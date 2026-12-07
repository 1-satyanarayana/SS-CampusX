function resolveApiBase(raw: string | undefined): string {
  const trimmed = raw?.trim().replace(/\/+$/, '');
  if (!trimmed) return '/api';
  if (/^https?:\/\//i.test(trimmed) && !trimmed.endsWith('/api')) {
    return `${trimmed}/api`;
  }
  return trimmed;
}

const API_BASE = resolveApiBase(import.meta.env.VITE_API_BASE_URL as string | undefined);

const TOKEN_STORAGE_KEY = 'lms_access_token';
const REFRESH_STORAGE_KEY = 'lms_refresh_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredTokens(accessToken: string, refreshToken?: string): void {
  localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
  if (refreshToken) {
    localStorage.setItem(REFRESH_STORAGE_KEY, refreshToken);
  }
}

export function clearStoredTokens(): void {
  localStorage.removeItem(TOKEN_STORAGE_KEY);
  localStorage.removeItem(REFRESH_STORAGE_KEY);
}

async function tryRefreshSession(): Promise<string | null> {
  const refreshToken = localStorage.getItem(REFRESH_STORAGE_KEY);
  if (!refreshToken) return null;
  try {
    const res = await fetch(`${API_BASE}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { accessToken: string; refreshToken: string };
    setStoredTokens(data.accessToken, data.refreshToken);
    return data.accessToken;
  } catch {
    return null;
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.idempotencyKey) {
    headers.set('Idempotency-Key', options.idempotencyKey);
  }
  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  let response = await fetch(`${API_BASE}${normalizedPath}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && localStorage.getItem(REFRESH_STORAGE_KEY)) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      response = await fetch(`${API_BASE}${normalizedPath}`, {
        ...options,
        headers,
      });
    }
  }

  if (!response.ok) {
    let errMessage = `Request failed (${response.status})`;
    const errContentType = response.headers.get('content-type') || '';
    try {
      const errBody = (await response.json()) as { error?: string; message?: string };
      errMessage = errBody.error || errBody.message || errMessage;
    } catch {
      if (response.status === 404 && API_BASE === '/api' && !errContentType.includes('application/json')) {
        errMessage =
          'API endpoint not found (404). Set VITE_API_BASE_URL to your deployed backend URL and rebuild the frontend.';
      }
    }
    throw new Error(errMessage);
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as T;
  }
  return (await response.blob()) as unknown as T;
}

export async function downloadProtectedFile(path: string, filename: string): Promise<void> {
  const blob = await apiRequest<Blob>(path, { method: 'GET' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
