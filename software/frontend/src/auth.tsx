import { createClient } from '@supabase/supabase-js';
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';

/**
 * Team login, backed by Supabase Auth (accounts live in its Postgres database).
 *
 * The URL and anon key come from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
 * (see .env.example). The anon key is meant to be public; it only allows what
 * the project's settings allow. Accounts are added by hand in the Supabase
 * dashboard and public sign-up is off, so only the team can log in.
 */
const url = import.meta.env.VITE_SUPABASE_URL;
// Supabase's Connect panel calls it PUBLISHABLE_KEY; older docs say ANON_KEY. Either works.
const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = url && anonKey ? createClient(url, anonKey) : null;

/**
 * No keys during `npm run dev`: let teammates into /control anyway, so the fake
 * robot (`/control?robot=ws://localhost:9090`) keeps working without a Supabase
 * account. Never true in a production build.
 */
export const devBypass = !supabase && import.meta.env.DEV;

export type AuthState = { status: 'loading' } | { status: 'out' } | { status: 'in'; email: string | null };

function initialState(): AuthState {
  if (devBypass) return { status: 'in', email: null };
  return supabase ? { status: 'loading' } : { status: 'out' };
}

/** The current login, kept up to date as the person logs in or out (also in other tabs). */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(initialState);
  useEffect(() => {
    if (!supabase) return;
    // fires right away with the saved session (INITIAL_SESSION), then on every change
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState(session ? { status: 'in', email: session.user.email ?? null } : { status: 'out' });
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return state;
}

/** Resolves to null on success, or a message to show under the form. */
export async function logIn(email: string, password: string): Promise<string | null> {
  if (!supabase) return devBypass ? null : "login isn't set up on this site yet.";
  try {
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (!error) return null;
    if (error.code === 'invalid_credentials' || error.status === 400) return "nope, that's not it.";
    return error.message;
  } catch {
    return "can't reach the login server. check your internet?";
  }
}

export async function logOut(): Promise<void> {
  await supabase?.auth.signOut();
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const auth = useAuth();
  if (auth.status === 'loading') return null; // reading the saved session, takes a moment
  // keep the query too: ?robot=ws://<pi>:9090 must survive the trip through /login
  if (auth.status === 'out') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <>{children}</>;
}
