import { authenticatedFetch } from './authenticatedFetch';
import { getSession, saveSession } from './authSession';
import type { AuthSession, AuthUser } from './authApi';

declare const process: { env: { EXPO_PUBLIC_API_BASE_URL?: string } };
const BASE = (process.env.EXPO_PUBLIC_API_BASE_URL || 'http://127.0.0.1:8002').replace(/\/$/, '');

async function request<T>(path: string, method: 'GET' | 'PATCH' | 'PUT' = 'GET', body?: object): Promise<T> {
  const response = await authenticatedFetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.error?.message ?? payload?.detail?.message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export const profileApi = {
  getMe: () => request<AuthUser>('/users/me'),
  updateMe: async (displayName: string) => {
    const user = await request<AuthUser>('/users/me', 'PATCH', { display_name: displayName });
    const session = await getSession();
    if (session) await saveSession({ ...session, user });
    return user;
  },
  changePassword: async (currentPassword: string, newPassword: string) => {
    const updated = await request<AuthSession>('/users/me/password', 'PUT', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    // Supabase rotates credentials on password change; persist both tokens.
    await saveSession(updated);
    return updated;
  },
};
