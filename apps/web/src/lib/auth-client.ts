const API_URL = process.env.NEXT_PUBLIC_ORCHESTRATOR_URL ?? '';

function getApiUrl(): string {
  return API_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:4000');
}

let accessToken: string | null = null;
let onTokenRefresh: (() => void) | null = null;

export function getAccessToken(): string {
  return accessToken ?? '';
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
  if (onTokenRefresh) onTokenRefresh();
}

export function registerTokenRefreshHandler(handler: (() => void) | null): void {
  onTokenRefresh = handler;
}

export async function refreshCreatorSession(): Promise<{ accessToken: string; creator: { id: string; email: string; displayName: string } }> {
  const response = await fetch(`${getApiUrl()}/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!response.ok) throw new Error('Your sign-in session has expired');
  const data = await response.json();
  setAccessToken(data.accessToken);
  return data;
}

export async function fetchCreatorAccount() {
  const response = await fetch(`${getApiUrl()}/auth/me`, {
    headers: { Authorization: `Bearer ${getAccessToken()}` },
    cache: 'no-store',
  });
  if (!response.ok) throw new Error('Unable to load creator account');
  return response.json();
}

export { API_URL };
