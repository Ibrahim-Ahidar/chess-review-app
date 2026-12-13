/** Current GitHub login from /auth/me, or null when signed out or auth is off. */
export async function getCurrentUser(): Promise<string | null>;
/** With `detect401`, resolves to 'unauthorized' when the session is invalid. */
export async function getCurrentUser(detect401: true): Promise<string | null | 'unauthorized'>;
export async function getCurrentUser(detect401 = false): Promise<string | null | 'unauthorized'> {
  try {
    const r = await fetch('/auth/me', { cache: 'no-store' });
    if (r.status === 401) return detect401 ? 'unauthorized' : null;
    if (!r.ok) return null;
    return ((await r.json()) as { login?: string }).login ?? null;
  } catch {
    return null;
  }
}
