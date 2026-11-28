import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { logOut, useAuth } from '../auth';
import { BRAND, LINKS } from '../brand';
import { Logo } from './doodles';

/** Logo + login. That's it. */
export function SiteHeader() {
  const team = useAuth().status === 'in';
  return (
    <header className="flex items-center justify-between px-4 py-3 sm:px-6">
      <Link to="/" aria-label={`${BRAND.site} home`} className="pointer-events-auto">
        <Logo />
      </Link>
      {team ? (
        <button type="button" onClick={logOut} className="btn-paper pointer-events-auto px-3 py-1 text-sm">log out</button>
      ) : (
        <Link to="/login" className="btn-paper pointer-events-auto px-3 py-1 text-sm">log in</Link>
      )}
    </header>
  );
}

export function GitHubIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

function DevpostIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
      <path d="M6 1.5 0 12l6 10.5h12L24 12 18 1.5Z" fill="currentColor" />
      <path
        d="M7.6 6.6h4c3 0 5 2.2 5 5.4s-2 5.4-5 5.4h-4Zm2.4 2.2v6.4h1.5c1.7 0 2.7-1.2 2.7-3.2s-1-3.2-2.7-3.2Z"
        fill="var(--color-card)"
      />
    </svg>
  );
}

export function SiteFooter() {
  const cls = 'btn-paper pointer-events-auto px-2.5 py-1 text-xs';
  return (
    <footer className="flex items-center justify-center gap-2 px-4 py-3">
      <a href={LINKS.github} target="_blank" rel="noreferrer" className={cls}>
        <GitHubIcon /> GitHub
      </a>
      <a href={LINKS.devpost} target="_blank" rel="noreferrer" className={cls}>
        <DevpostIcon /> Devpost
      </a>
    </footer>
  );
}

/** Layout for the simple content pages (/how, /build). */
export function PageShell({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="airmail h-1.5 w-full" />
      <SiteHeader />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-16 pt-6 sm:px-6">
        <Link to="/" className="font-hand text-xl text-ink-soft hover:text-ink">
          ← back
        </Link>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight sm:text-5xl">{title}</h1>
        {sub && <p className="mt-2 text-lg text-ink-soft">{sub}</p>}
        <div className="mt-10">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
