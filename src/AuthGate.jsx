import React, { useEffect, useRef, useState } from 'react';
import { supabase } from './supabaseClient.js';
import { setLotStorageSession } from './services/lotStorage.js';
import { checkIsReadOnly } from './utils/lotPermissions.js';
import './AuthGate.css';

export { checkIsReadOnly };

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
  const loginRootRef = useRef(null);

  useEffect(() => {
    if (session || typeof window === 'undefined' || !window.visualViewport) return undefined;
    const viewport = window.visualViewport;
    let frame;
    const syncViewport = () => {
      cancelAnimationFrame(frame);
      const root = loginRootRef.current;
      if (!root) return;
      if (viewport.scale === 1) {
        root.style.setProperty('--auth-vh', `${Math.round(viewport.height)}px`);
      } else {
        root.style.removeProperty('--auth-vh');
      }
      frame = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
          active.scrollIntoView({ block: 'nearest' });
        }
      });
    };
    syncViewport();
    viewport.addEventListener('resize', syncViewport);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener('resize', syncViewport);
      loginRootRef.current?.style.removeProperty('--auth-vh');
    };
  }, [session]);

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
      <div ref={loginRootRef} className="cr-login">
        <link rel="preload" as="image" href="/images/login-bg.jpg" type="image/jpeg" />
        <div className="cr-login-bg" aria-hidden="true" />

        <header className="cr-topbar">
          <div className="cr-page-brand">
            <span className="cr-page-brand-mark" aria-hidden="true">
              <img src="/hpco-logo.png" alt="" className="cr-page-brand-img" draggable={false} />
            </span>
            <span className="cr-page-brand-name">HPCO Harvest Profile</span>
          </div>
        </header>

        <main className="cr-main">
          <div className="cr-sign-in">
            <div className="cr-card-tile" aria-hidden="true">
              <Icon className="cr-card-tile-icon">
                <path d="M14 5h3.5A2.5 2.5 0 0 1 20 7.5v9a2.5 2.5 0 0 1-2.5 2.5H14" />
                <path d="M9.5 16.5 14 12 9.5 7.5" />
                <path d="M3.5 12H14" />
              </Icon>
            </div>
            <h1 className="cr-title">Welcome back</h1>
            <p className="cr-hint">Sign in to continue to HPCO Harvest Profile.</p>

            <form
              className="cr-form"
              onSubmit={handleLogin}
              onFocus={(e) => {
                if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) {
                  requestAnimationFrame(() => e.target.scrollIntoView({ block: 'nearest' }));
                }
              }}
            >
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
        </main>

        <footer className="cr-footer">© {new Date().getFullYear()} HPCO Harvest Profile</footer>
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
