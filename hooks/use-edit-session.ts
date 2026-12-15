import { useCallback, useEffect, useState } from 'react';

const SESSION_ENDPOINT = '/api/edit-session';

/**
 * Tracks whether this browser holds an edit session. The session itself is an httpOnly cookie,
 * so the client only ever learns a yes/no.
 */
export function useEditSession(active: boolean) {
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  if (!active && signedIn !== null) setSignedIn(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();

    fetch(SESSION_ENDPOINT, { cache: 'no-store', signal: controller.signal })
      .then(response => response.json() as Promise<{ signedIn?: boolean }>)
      .then(data => data.signedIn === true)
      .catch(() => false)
      .then(result => {
        if (!controller.signal.aborted) setSignedIn(current => current ?? result);
      });

    return () => controller.abort();
  }, [active]);

  const signIn = useCallback(async (key: string) => {
    const response = await fetch(SESSION_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key }),
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null;
      throw new Error(typeof body?.error === 'string' ? body.error : 'Failed to sign in');
    }

    setSignedIn(true);
  }, []);

  const signOut = useCallback(async () => {
    await fetch(SESSION_ENDPOINT, { method: 'DELETE' });
    setSignedIn(false);
  }, []);

  const markSignedOut = useCallback(() => setSignedIn(false), []);

  return {
    isSignedIn: active && signedIn === true,
    isSessionLoaded: active && signedIn !== null,
    signIn,
    signOut,
    markSignedOut,
  };
}
