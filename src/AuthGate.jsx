import React, { useEffect, useState } from 'react';
import { supabase } from './supabaseClient.js';
import { LOTS_CACHE_KEY } from './services/lotService.js';
import './AuthGate.css';

// Only emails listed here have full write access by default
const ADMIN_EMAILS = ['hawaiianphilippine@gmail.com'];

export function checkIsReadOnly(user) {
  if (!user) return true;
  const email = (user.email || '').trim().toLowerCase();
  const role = user.app_metadata?.role || user.user_metadata?.role;

  if (role === 'readonly') return true;
  if (role === 'admin') return false;
  return !ADMIN_EMAILS.includes(email);
}

// [x, width, top] for each cane stalk in the artwork
const STALKS = [
  [12, 30, 200], [70, 24, 280], [122, 36, 150], [184, 26, 250],
  [236, 34, 110], [300, 28, 230], [356, 38, 170], [420, 26, 290],
  [474, 34, 130], [536, 28, 240], [592, 36, 190], [652, 26, 300],
];
const STALK_FILLS = ['#1F4A38', '#276049', '#2E6C53'];

function CaneArt() {
  return (
    <svg
      className="cr-art"
      viewBox="0 0 700 520"
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <path id="cr-leaf" d="M0 0 C 40 -46, 120 -64, 200 -34 C 130 -34, 55 -16, 0 0 Z" />
      </defs>
      {STALKS.map(([x, w, top], i) => {
        const cx = x + w / 2;
        const s = 0.45 + w / 90;
        const nodes = [];
        for (let y = 500; y > top + 36; y -= 66) nodes.push(y);
        return (
          <g key={x}>
            <g fill="#2E6C53" opacity="0.55">
              <use href="#cr-leaf" transform={`translate(${cx} ${top + 8}) rotate(-32) scale(${s.toFixed(2)})`} />
              <use href="#cr-leaf" transform={`translate(${cx} ${top + 8}) rotate(32) scale(${(-s).toFixed(2)} ${s.toFixed(2)})`} />
            </g>
            <rect x={x} y={top} width={w} height={540 - top} rx={w / 2} fill={STALK_FILLS[i % 3]} />
            {nodes.map((y) => (
              <rect key={y} x={x - 2} y={y} width={w + 4} height="6" rx="3" fill="#16372A" />
            ))}
          </g>
        );
      })}
      {/* One amber marker: a lot that is ready */}
      <circle cx="253" cy="401" r="6" fill="#E3AE3F" />
      <circle cx="253" cy="401" r="12" fill="none" stroke="#E3AE3F" strokeOpacity="0.35" strokeWidth="2" />
    </svg>
  );
}

function LogoMark() {
  return (
    <span
      className="cr-logo"
      style={{
        background: '#ffffff',
        boxShadow: '0 0 0 1px rgba(15,23,42,0.08), 0 4px 14px rgba(15,23,42,0.10)',
        width: 56,
        height: 56,
        borderRadius: 14,
        padding: 6,
        boxSizing: 'border-box',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <img
        src="/hpco-logo.png"
        alt="HPCO"
        style={{ width: '100%', height: '100%', objectFit: 'contain' }}
        draggable={false}
      />
    </span>
  );
}

function Icon({ className = 'cr-icon', children }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

export default function AuthGate({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsOn, setCapsOn] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      if (event === 'SIGNED_OUT') {
        // Do not leave planter data cached in this browser after signing out
        try { localStorage.removeItem(LOTS_CACHE_KEY); } catch { /* ignore */ }
      }
      // Signed out (here or in another tab): wipe the form so nothing is left behind
      if (!newSession) {
        setEmail('');
        setPassword('');
        setShowPassword(false);
        setCapsOn(false);
        setError('');
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  async function handleLogin(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      if (error.status === 429) {
        setError('Too many attempts. Wait a minute, then try again.');
      } else if (error.status === 400) {
        setError('Email or password is incorrect. Check both and try again.');
      } else {
        setError('Could not sign in. Check your connection and try again.');
      }
    } else {
      setPassword(''); // never keep the password in memory after a successful sign-in
    }
    setBusy(false);
  }

  function checkCaps(e) {
    if (e.getModifierState) setCapsOn(e.getModifierState('CapsLock'));
  }

  if (loading) {
    return <div className="cr-status">Checking your session…</div>;
  }

  if (!session) {
    return (
      <div className="cr-login">
        <aside className="cr-panel">
          <div className="cr-brand">HPCO Harvest Profile</div>
          <div className="cr-copy">
            <h1 className="cr-headline">Track every lot from field to dispatch.</h1>
            <p className="cr-sub">Lot status, parcel maps, and planter records in one place.</p>
          </div>
          <CaneArt />
        </aside>

        <main className="cr-main">
          <div className="cr-card">
            <LogoMark />
            <h2 className="cr-title">Welcome back</h2>
            <p className="cr-hint">Sign in to continue to HPCO Harvest Profile.</p>

            <form className="cr-form" onSubmit={handleLogin}>
              <div className="cr-field">
                <label className="cr-label" htmlFor="cr-email">Email</label>
                <div className="cr-control">
                  <Icon>
                    <rect x="3" y="5" width="18" height="14" rx="2" />
                    <path d="m3 7 9 6 9-6" />
                  </Icon>
                  <input
                    id="cr-email"
                    className="cr-input"
                    type="email"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                  />
                </div>
              </div>

              <div className="cr-field">
                <label className="cr-label" htmlFor="cr-password">Password</label>
                <div className="cr-control">
                  <Icon>
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </Icon>
                  <input
                    id="cr-password"
                    className="cr-input cr-input-pw"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={checkCaps}
                    onKeyUp={checkCaps}
                    onBlur={() => setCapsOn(false)}
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                  />
                  <button
                    type="button"
                    className="cr-toggle"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? (
                      <Icon className="cr-eye">
                        <path d="M3 3l18 18" />
                        <path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.9 8.3 2 12 2 12s3.6 7 10 7c1.6 0 3-.4 4.3-1" />
                        <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                      </Icon>
                    ) : (
                      <Icon className="cr-eye">
                        <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                        <circle cx="12" cy="12" r="3" />
                      </Icon>
                    )}
                  </button>
                </div>
                {capsOn && (
                  <p className="cr-caps" role="status">Caps Lock is on</p>
                )}
              </div>

              {error && (
                <div className="cr-error" role="alert">
                  {error}
                </div>
              )}

              <button type="submit" className="cr-submit" disabled={busy}>
                {busy && <span className="cr-spinner" aria-hidden="true" />}
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>

            <p className="cr-help">
              Accounts are created by your administrator. Need access? Contact them.
            </p>
          </div>
          <p className="cr-footer">© {new Date().getFullYear()} HPCO Harvest Profile</p>
        </main>
      </div>
    );
  }

  const isReadOnly = checkIsReadOnly(session.user);

  return (
    <>
      {React.Children.map(children, (child) =>
        React.isValidElement(child)
          ? React.cloneElement(child, { session, user: session.user, isReadOnly })
          : child
      )}
    </>
  );
}