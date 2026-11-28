import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';

/**
 * Stub auth until a backend exists. Anyone can "log in"; this only exists so
 * the routing and UX for a gated control room are in place.
 */
const KEY = 'pidge-auth';

export function isLoggedIn(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setLoggedIn(v: boolean) {
  try {
    if (v) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable: login won't persist */
  }
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  if (!isLoggedIn()) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
