import { useSyncExternalStore, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/** A local demo gate, not server authentication. Never store the password. */
const SESSION_KEY = 'posty.team-session';
const AUTH_CHANGED = 'posty-auth-changed';
let memorySession = false;
let memoryOnly = false;

function readSession(): boolean {
  if (typeof window === 'undefined') return false;
  if (memoryOnly) return memorySession;
  try {
    return window.localStorage.getItem(SESSION_KEY) === 'signed-in';
  } catch {
    return memorySession;
  }
}

function saveSession(signedIn: boolean) {
  memorySession = signedIn;
  try {
    if (signedIn) window.localStorage.setItem(SESSION_KEY, 'signed-in');
    else window.localStorage.removeItem(SESSION_KEY);
    memoryOnly = false;
  } catch {
    // Browsers with storage disabled can still use the current tab.
    memoryOnly = true;
  }
  window.dispatchEvent(new Event(AUTH_CHANGED));
}

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SESSION_KEY || event.key === null) notify();
  };
  window.addEventListener(AUTH_CHANGED, notify);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(AUTH_CHANGED, notify);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether a team member is signed in on this browser, outside React. */
export function isSignedIn(): boolean {
  return readSession();
}

/** Shared across routes, refreshes, and tabs on this origin. */
export function useAuth(): { status: 'in' | 'out' } {
  const signedIn = useSyncExternalStore(subscribe, readSession, () => false);
  return { status: signedIn ? 'in' : 'out' };
}

/** Returns a form error for an incorrect password. */
export function logIn(password: string): string | null {
  if (password !== 'admin') return "nope, that's not it.";
  saveSession(true);
  return null;
}

export function logOut(): void {
  saveSession(false);
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const auth = useAuth();
  // Preserve the robot connection query when returning from login.
  if (auth.status === 'out') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}
