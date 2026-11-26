import React, { useEffect, useState } from 'react';
import { supabase } from './supabaseClient.js';
import { setLotStorageSession } from './services/lotStorage.js';
import { checkIsReadOnly } from './utils/lotPermissions.js';
import './AuthGate.css';

export { checkIsReadOnly };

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
    let subscribed = true;
    let receivedAuthEvent = false;
    const applySession = (nextSession) => {
      setLotStorageSession(import.meta.env.VITE_SUPABASE_URL, nextSession?.user);
      setSession(nextSession);
    };
    supabase.auth.getSession().then(({ data }) => {
      if (!subscribed) return;
      if (!receivedAuthEvent) applySession(data.session);
      setLoading(false);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      receivedAuthEvent = true;
      applySession(newSession);
      // Signed out (here or in another tab): wipe the form so nothing is left behind
      if (!newSession) {
        setEmail('');
        setPassword('');
        setShowPassword(false);
        setCapsOn(false);
        setError('');
      }
    });
    return () => {
      subscribed = false;
      subscription.unsubscribe();
    };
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
        <aside className="cr-panel" aria-label="Product overview">
          <div className="cr-copy">
            <div className="cr-panel-badge">
              <span className="cr-panel-dot" aria-hidden="true" />
              <span>CaneReadyPH • Field Operations</span>
            </div>
            <h2 className="cr-headline">Track every lot from field to dispatch.</h2>
            <p className="cr-sub">Lot status, parcel maps, and planter records in one place.</p>
            <ul className="cr-features" aria-label="Key capabilities">
              <li className="cr-feature-item">
                <span className="cr-feature-icon" aria-hidden="true">
                  <Icon className="cr-feature-svg">
                    <path d="M9 11l3 3L22 4" />
                    <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                  </Icon>
                </span>
                <span>Lot status</span>
              </li>
              <li className="cr-feature-item">
                <span className="cr-feature-icon" aria-hidden="true">
                  <Icon className="cr-feature-svg">
                    <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                    <line x1="9" y1="3" x2="9" y2="18" />
                    <line x1="15" y1="6" x2="15" y2="21" />
                  </Icon>
                </span>
                <span>Parcel maps</span>
              </li>
              <li className="cr-feature-item">
                <span className="cr-feature-icon" aria-hidden="true">
                  <Icon className="cr-feature-svg">
                    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                    <circle cx="9" cy="7" r="4" />
                    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                  </Icon>
                </span>
                <span>Planter records</span>
              </li>
            </ul>
          </div>
          <CaneArt />
        </aside>

        <main className="cr-main">
          <div className="cr-sign-in">
            <div className="cr-brand-row">
              <div className="cr-brand-logo" aria-hidden="true">
                <img src="/hpco-logo.png" alt="" className="cr-brand-img" draggable={false} />
              </div>
              <div className="cr-brand-meta">
                <p className="cr-form-brand">HPCO Harvest Profile</p>
                <span className="cr-brand-sub">Sugarcane Parcel &amp; Harvest System</span>
              </div>
            </div>
            <h1 className="cr-title">Welcome back</h1>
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
                    name="email"
                    className="cr-input"
                    type="email"
                    inputMode="email"
                    enterKeyHint="next"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    autoComplete="email"
                    aria-invalid={Boolean(error) || undefined}
                    aria-describedby={error ? 'cr-login-error' : undefined}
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
                    name="password"
                    className="cr-input cr-input-pw"
                    type={showPassword ? 'text' : 'password'}
                    enterKeyHint="done"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    onKeyDown={checkCaps}
                    onKeyUp={checkCaps}
                    onBlur={() => setCapsOn(false)}
                    required
                    autoComplete="current-password"
                    aria-invalid={Boolean(error) || undefined}
                    aria-describedby={error ? 'cr-login-error' : undefined}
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
                <div id="cr-login-error" className="cr-error" role="alert" aria-live="polite">
                  <Icon className="cr-error-icon">
                    <circle cx="12" cy="12" r="9" />
                    <line x1="12" y1="8" x2="12" y2="12.5" />
                    <circle cx="12" cy="16" r="0.6" fill="currentColor" />
                  </Icon>
                  <span>{error}</span>
                </div>
              )}

              <button type="submit" className="cr-submit" disabled={busy}>
                {busy && <span className="cr-spinner" aria-hidden="true" />}
                <span>{busy ? 'Signing in...' : 'Sign in'}</span>
              </button>
            </form>

            <p className="cr-help">
              Contact your administrator for account access.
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
          ? React.cloneElement(child, {
              key: `${session.user.id}:${isReadOnly}`,
              session, user: session.user, isReadOnly,
            })
          : child
      )}
    </>
  );
}
