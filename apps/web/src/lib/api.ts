const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE_URL?.replace(/\/$/, '') || 'http://localhost:4000/api/v1';

const TOKEN_KEY = 'ss_access_token';
const REFRESH_KEY = 'ss_refresh_token';
const USER_KEY = 'ss_user';
const DEVICE_KEY = 'ss_device_id';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function getStoredSession() {
  if (typeof window === 'undefined') return null;
  const accessToken = localStorage.getItem(TOKEN_KEY);
  const refreshToken = localStorage.getItem(REFRESH_KEY);
  const rawUser = localStorage.getItem(USER_KEY);
  const deviceId = localStorage.getItem(DEVICE_KEY);
  if (!accessToken || !rawUser) return null;
  try {
    return { accessToken, refreshToken, user: JSON.parse(rawUser), deviceId };
  } catch {
    return null;
  }
}

export function saveSession(accessToken: string, refreshToken: string, user: unknown, deviceId?: string) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_KEY, accessToken);
  localStorage.setItem(REFRESH_KEY, refreshToken);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  if (deviceId) localStorage.setItem(DEVICE_KEY, deviceId);
  window.dispatchEvent(new Event('ss-auth-changed'));
}

export function clearSession() {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
  localStorage.removeItem(DEVICE_KEY);
  window.dispatchEvent(new Event('ss-auth-changed'));
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit = {},
): Promise<{ data: T; meta?: Record<string, any> }> {
  const session = getStoredSession();
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (session?.accessToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${session.accessToken}`);
  }

  const res = await fetch(`${API_BASE}${path.startsWith('/') ? path : `/${path}`}`, {
    ...options,
    headers,
  });

  const json = await res.json().catch(() => null);

  if (!res.ok || !json?.success) {
    throw new ApiError(
      res.status,
      json?.error?.code || 'REQUEST_FAILED',
      json?.error?.message || `Request failed with status ${res.status}`,
      json?.error?.details,
    );
  }

  return { data: json.data as T, meta: json.meta };
}

export function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export function formatPlanLabel(code: string): string {
  if (code === 'premium') return 'Premium 4K';
  if (code === 'basic') return 'Basic HD';
  return 'Free';
}
