import { type FormEvent, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { checkPassword, setLoggedIn } from '../auth';
import { BRAND } from '../brand';
import { Logo, RobotDoodle } from '../components/doodles';

export function Login() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/control';
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!checkPassword(password)) {
      setWrong(true);
      return;
    }
    setLoggedIn(true);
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
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-ink-soft">your name</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full border-0 border-b-2 border-dashed border-ink bg-transparent px-1 py-1 font-hand text-2xl outline-none focus:border-solid focus:border-mail-red"
              placeholder="so we know who's driving"
              autoFocus
            />
          </label>
          <label className="block">
            <span className="font-mono text-xs font-bold uppercase tracking-widest text-ink-soft">team password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setWrong(false);
              }}
              aria-invalid={wrong}
              className="mt-1 w-full border-0 border-b-2 border-dashed border-ink bg-transparent px-1 py-1 font-mono text-xl outline-none focus:border-solid focus:border-mail-red"
              autoComplete="current-password"
            />
            {wrong && <span className="mt-1 block font-hand text-lg text-mail-red">nope, that's not it.</span>}
          </label>
          <button className="btn-stamp w-full justify-center py-2.5">let me in</button>
          <p className="text-center font-hand text-lg leading-snug text-ink-faint">
            (temporary password until there’s a backend.){' '}
            <Link to="/demo" className="text-mail-blue underline decoration-wavy underline-offset-4">
              just want to look? try the demo
            </Link>
          </p>
        </form>
      </div>
    </div>
  );
}
