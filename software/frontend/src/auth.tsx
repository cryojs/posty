import { Navigate, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';

/**
 * Temporary auth until a backend exists: one shared team password, checked in
 * the browser. It keeps casual visitors on /demo, nothing more: the password
 * ships in the JS bundle, so don't reuse a real one here.
 */
const KEY = 'posty-auth';
const TEAM_PASSWORD = 'admin';

export function checkPassword(password: string): boolean {
  return password === TEAM_PASSWORD;
}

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
