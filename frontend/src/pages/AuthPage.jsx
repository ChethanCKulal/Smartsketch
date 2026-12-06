import { useEffect, useState } from "react";
import { useUiStore } from "../state/uiStore";
import {
  useAuthStore,
  validateCredentials,
} from "../state/authStore";
import { navigate, useRoute } from "../routing/router";
import { MoonIcon, SunIcon } from "./HomeArt";
import "./landing.css";

/**
 * Login, Register and password recovery.
 *
 * When Supabase is configured these forms talk to Supabase Auth only: the
 * password is sent over HTTPS and stored by Supabase (hashed), never in the
 * app's PostgreSQL tables. Without credentials the store falls back to its
 * browser-local demo accounts so the app still runs.
 */
export default function AuthPage({ mode = "login" }) {
  const route = useRoute();
  const configured = useAuthStore((s) => s.configured);
  const user = useAuthStore((s) => s.user);
  const signIn = useAuthStore((s) => s.signIn);
  const signUp = useAuthStore((s) => s.signUp);
  const requestPasswordReset = useAuthStore((s) => s.requestPasswordReset);
  const updatePassword = useAuthStore((s) => s.updatePassword);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);

  const isReset = mode === "reset";
  const isRegister = !isReset && mode !== "login";
  const nextParam = route.query.next;
  const next = nextParam && nextParam.startsWith("/") ? nextParam : "/dashboard";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  // A recovery link establishes a temporary session before this page opens.
  const hasRecoverySession = Boolean(user) && isReset;

  useEffect(() => {
    setError(null);
    setNotice(null);
    setBusy(false);
    setPassword("");
    setConfirmPassword("");
  }, [mode]);

  // The login page's “Forgot password?” link carries the typed address over.
  useEffect(() => {
    if (isReset && route.query.email) setEmail(route.query.email);
  }, [isReset, route.query.email]);

  // Signed-in visitors never see the login/register form again.
  useEffect(() => {
    if (isReset || !user) return;
    navigate(next, { replace: true });
  }, [isReset, user, next]);

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    setNotice(null);

    if (isReset) {
      setBusy(true);
      const result = hasRecoverySession
        ? await updatePassword(password, confirmPassword)
        : await requestPasswordReset(email);
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (hasRecoverySession) {
        setNotice(result.message);
        setPassword("");
        setConfirmPassword("");
        window.setTimeout(() => navigate("/dashboard"), 900);
      } else {
        setNotice(result.message);
      }
      return;
    }

    const problem = validateCredentials({
      name,
      email,
      password,
      confirmPassword: isRegister ? confirmPassword : undefined,
      requireName: isRegister,
    });
    if (problem) {
      setError(problem);
      return;
    }

    setBusy(true);
    const result = isRegister
      ? await signUp({ name, email, password, confirmPassword })
      : await signIn({ email, password });
    setBusy(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }
    navigate(next);
  };

  const title = isReset
    ? hasRecoverySession
      ? "Choose a new password"
      : "Reset your password"
    : isRegister
      ? "Create your SmartSketch account"
      : "Welcome back";

  const subtitle = isReset
    ? hasRecoverySession
      ? "Pick something you have not used before — at least 8 characters."
      : "We will email you a secure link to set a new password."
    : isRegister
      ? "Save every diagram to your own workspace and get back to it anywhere."
      : "Sign in to pick up your diagrams where you left them.";

  return (
    <div className="lp-auth">
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <a className="lp-brand" href="#/" aria-label="SmartSketch home">
            <span className="brand-mark" aria-hidden="true" />
            <span className="lp-brand-text">
              Smart<span>Sketch</span>
            </span>
          </a>
          <div className="lp-nav-actions">
            <button
              type="button"
              className="lp-icon-btn"
              onClick={toggleTheme}
              title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
            >
              {theme === "dark" ? <SunIcon /> : <MoonIcon />}
            </button>
            <a className="lp-btn lp-btn-ghost" href="#/">
              Back to home
            </a>
          </div>
        </div>
      </header>

      <main className="lp-auth-main">
        <section className="lp-auth-card">
          <h1>{title}</h1>
          <p className="lp-auth-sub">{subtitle}</p>

          {!configured ? (
            <p className="lp-auth-hint">
              Supabase credentials are missing, so accounts are kept in this browser only. Add
              <code> VITE_SUPABASE_URL </code> and <code> VITE_SUPABASE_ANON_KEY </code> to
              <code> .env </code> to enable real accounts.
            </p>
          ) : null}

          <form onSubmit={submit} className="lp-auth-form" noValidate>
            {isRegister ? (
              <label>
                Full name
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  placeholder="Ada Lovelace"
                  required
                />
              </label>
            ) : null}

            {!(isReset && hasRecoverySession) ? (
              <label>
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                />
              </label>
            ) : null}

            {!isReset || hasRecoverySession ? (
              <label>
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={isRegister || hasRecoverySession ? "new-password" : "current-password"}
                  placeholder={
                    isRegister || hasRecoverySession ? "At least 8 characters" : "Your password"
                  }
                  required
                />
              </label>
            ) : null}

            {isRegister || hasRecoverySession ? (
              <label>
                Confirm password
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Repeat your password"
                  required
                />
              </label>
            ) : null}

            {!isRegister && !isReset ? (
              <div className="lp-auth-row">
                <a className="lp-auth-link" href={`#/reset-password?email=${encodeURIComponent(email)}`}>
                  Forgot password?
                </a>
              </div>
            ) : null}

            {error ? (
              <p className="lp-auth-error" role="alert">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p className="lp-auth-ok" role="status">
                {notice}
              </p>
            ) : null}

            <button
              type="submit"
              className="lp-btn lp-btn-primary lp-btn-lg lp-auth-submit"
              disabled={busy}
            >
              {busy
                ? "Please wait…"
                : isReset
                  ? hasRecoverySession
                    ? "Update password"
                    : "Send reset link"
                  : isRegister
                    ? "Create account"
                    : "Log in"}
            </button>
          </form>

          <p className="lp-auth-switch">
            {isReset ? (
              <>
                Remembered it? <a href="#/login">Back to log in</a>
              </>
            ) : isRegister ? (
              <>
                Already have an account? <a href="#/login">Log in</a>
              </>
            ) : (
              <>
                New to SmartSketch? <a href="#/register">Create an account</a>
              </>
            )}
          </p>

          <p className="lp-auth-note">
            You can also <a href="#/editor">open the editor without an account</a>. Signing in is
            what saves a diagram to your dashboard.
          </p>
        </section>

        <aside className="lp-auth-aside">
          <h2>From paper to editable diagram in one upload</h2>
          <ul>
            <li>Custom YOLO detection for flowchart symbols</li>
            <li>Vision-model text and arrow recognition</li>
            <li>Cloud projects with autosave and version history</li>
          </ul>
        </aside>
      </main>
    </div>
  );
}
