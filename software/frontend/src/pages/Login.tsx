import { type FormEvent, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { devBypass, logIn, supabase, useAuth } from '../auth';
import { BRAND } from '../brand';
import { Logo, RobotDoodle } from '../components/doodles';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/control';
  const auth = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // already logged in (saved session): skip the form
  if (supabase && auth.status === 'in') return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const message = await logIn(email, password);
    setBusy(false);
    if (message) {
      setError(message);
      return;
    }
    navigate(from, { replace: true });
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4">
      <Link to="/" className="mb-8">
        <Logo />
      </Link>
      <div className="airmail w-full max-w-sm -rotate-1 p-2 shadow-[3px_5px_0_rgba(31,42,68,.18)]">
        <form onSubmit={submit} className="paper-bg relative space-y-4 p-6">
          <RobotDoodle className="absolute -right-6 -top-14 w-24 rotate-6" />
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">team login</h1>
            <p className="mt-1 font-hand text-xl leading-snug text-ink-soft">
              this is where we drive the real {BRAND.name}. it’s team only.
            </p>
          </div>
          <label className="block">
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-ink-soft">email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              className="mt-1 w-full border-0 border-b-2 border-dashed border-ink bg-transparent px-1 py-1 font-hand text-2xl outline-none focus:border-solid focus:border-mail-red"
              placeholder="so we know who's driving"
              autoComplete="username"
              required={!devBypass}
              autoFocus
            />
          </label>
          <label className="block">
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-ink-soft">password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setError(null);
              }}
              aria-invalid={error !== null}
              className="mt-1 w-full border-0 border-b-2 border-dashed border-ink bg-transparent px-1 py-1 font-mono text-xl outline-none focus:border-solid focus:border-mail-red"
              autoComplete="current-password"
              required={!devBypass}
            />
            {error && <span className="mt-1 block font-hand text-lg text-mail-red">{error}</span>}
          </label>
          <button className="btn-stamp w-full justify-center py-2.5 disabled:opacity-60" disabled={busy}>
            {busy ? 'checking…' : 'let me in'}
          </button>
          <p className="text-center font-hand text-lg leading-snug text-ink-faint">
            {devBypass && <>(dev mode, no Supabase keys in .env.local: anything gets you in.) </>}
            {!supabase && !devBypass && <>(login isn’t set up on this site yet.) </>}
            <Link to="/demo" className="text-mail-blue underline decoration-wavy underline-offset-4">
              just want to look? try the demo
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
