'use client';

import { useEffect, useState } from 'react';
import { getStoredSession } from './api';
import type { AuthUser } from './types';

export interface ClientSession {
  accessToken: string;
  refreshToken: string | null;
  user: AuthUser;
  deviceId: string | null;
}

/** Hydration-safe hook that tracks auth changes live across Navbar and pages. */
export function useAuthSession() {
  const [session, setSession] = useState<ClientSession | null>(null);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const sync = () => {
      setSession(getStoredSession() as ClientSession | null);
      setHydrated(true);
    };
    sync();
    window.addEventListener('ss-auth-changed', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('ss-auth-changed', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return { session, user: session?.user ?? null, hydrated };
}
