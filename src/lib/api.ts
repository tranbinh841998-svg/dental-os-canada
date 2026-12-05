export class ApiError extends Error {
  status: number;
  conflictCode?: string;

  constructor(message: string, status: number, conflictCode?: string) {
    super(message);
    this.status = status;
    this.conflictCode = conflictCode;
  }
}

let inMemoryToken: string | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function registerUnauthorizedHandler(cb: () => void) {
  onUnauthorizedCallback = cb;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    skipAuthRedirect?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { error: 'Invalid server response.' };
  }

  if (!res.ok) {
    if (res.status === 401 && !options.skipAuthRedirect && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiError(
      data?.error || 'An error occurred while connecting to the server.',
      res.status,
      data?.conflictCode
    );
  }

  return data as T;
}

export async function fetchProtectedBlobUrl(url: string): Promise<string> {
  if (!url.startsWith('/api/')) return url;
  const headers: Record<string, string> = {};
  if (inMemoryToken) {
    headers.Authorization = `Bearer ${inMemoryToken}`;
  }
  const res = await fetch(url, { headers, credentials: 'include' });
  if (!res.ok) throw new Error('Unable to load protected file.');
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
