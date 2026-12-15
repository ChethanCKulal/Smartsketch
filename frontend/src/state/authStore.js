/**
 * Authentication.
 *
 * With Supabase credentials present this is a thin wrapper around the official
 * Supabase Auth client: sessions are persisted and refreshed by the SDK, and
 * passwords are only ever sent to Supabase Auth (never stored in PostgreSQL).
 *
 * When no credentials are configured the app still runs: the store falls back
 * to the browser-local accounts it has always used, and every cloud feature
 * explains what is missing instead of failing silently. That fallback is a
 * demo convenience, not a security boundary.
 */

import { create } from "zustand";
import { authRedirectUrl, getSupabase, isSupabaseConfigured } from "../lib/supabase";
import { navigate } from "../routing/router";

const USERS_KEY = "smartsketch.users";
const SESSION_KEY = "smartsketch.session";

function read(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or a disabled store: the session still works this visit.
  }
}

/** djb2 — keeps the browser-local demo password out of plain text. */
function hashPassword(password) {
  let hash = 5381;
  const salted = `smartsketch:${password}`;
  for (let i = 0; i < salted.length; i += 1) {
    hash = ((hash << 5) + hash + salted.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16);
}

export function initialsFor(name, email) {
  const source = String(name || email || "?").trim();
  const parts = source.split(/[\s@._-]+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]);
  return (letters.join("") || source[0] || "?").toUpperCase();
}

export function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || "").trim().toLowerCase());
}

/** Input checks shared by the forms and the store. Returns a string or null. */
export function validateCredentials({ name, email, password, confirmPassword, requireName }) {
  if (requireName && String(name || "").trim().length < 2) {
    return "Enter your full name (at least 2 characters).";
  }
  if (!isValidEmail(email)) return "Enter a valid email address.";
  if (String(password || "").length < 8) return "Use a password with at least 8 characters.";
  if (confirmPassword !== undefined && password !== confirmPassword) {
    return "The two passwords do not match.";
  }
  return null;
}

function friendlyAuthError(error) {
  const message = String(error?.message || error || "").toLowerCase();
  if (message.includes("invalid login credentials")) return "Email or password is incorrect.";
  if (message.includes("user already registered") || message.includes("already exists")) {
    return "An account with that email already exists. Log in instead.";
  }
  if (message.includes("password should be")) return "Use a password with at least 8 characters.";
  if (message.includes("rate limit") || message.includes("too many")) {
    return "Too many attempts. Wait a minute, then try again.";
  }
  if (message.includes("fetch") || message.includes("network")) {
    return "Could not reach Supabase. Check your connection and the VITE_SUPABASE_URL value.";
  }
  if (message.includes("relation") && message.includes("does not exist")) {
    return "The database tables are missing. Run the SQL migration in frontend/supabase/migrations.";
  }
  return error?.message || "Something went wrong. Please try again.";
}

function userFromSession(session, profileName) {
  const authUser = session?.user;
  if (!authUser) return null;
  const meta = authUser.user_metadata || {};
  const name =
    String(profileName || "").trim() ||
    String(meta.full_name || meta.name || "").trim() ||
    String(authUser.email || "").split("@")[0];
  return {
    id: authUser.id,
    name,
    email: authUser.email,
    initials: initialsFor(name, authUser.email),
    avatarUrl: meta.avatar_url || null,
  };
}

export const useAuthStore = create((set, get) => ({
  user: isSupabaseConfigured ? null : read(SESSION_KEY, null),
  session: null,
  configured: isSupabaseConfigured,
  loading: isSupabaseConfigured,
  initialized: false,

  /** Called once from the root component. Safe to call more than once. */
  initAuth() {
    if (get().initialized) return Promise.resolve();
    set({ initialized: true });

    const supabase = getSupabase();
    if (!supabase) {
      set({ loading: false, configured: false });
      return Promise.resolve();
    }

    // Fetch the display name from `profiles`; a missing table must not sign the
    // user out, so failures fall back to the auth metadata.
    const applySession = async (session) => {
      if (!session?.user) {
        set({ user: null, session: null, loading: false });
        return;
      }
      let fullName = "";
      try {
        const { data } = await supabase
          .from("profiles")
          .select("full_name")
          .eq("id", session.user.id)
          .maybeSingle();
        fullName = data?.full_name || "";
      } catch {
        fullName = "";
      }
      set({ user: userFromSession(session, fullName), session, loading: false });
    };

    return (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        await applySession(data?.session || null);
      } catch {
        set({ user: null, session: null, loading: false });
      }

      supabase.auth.onAuthStateChange((event, session) => {
        if (event === "PASSWORD_RECOVERY") navigate("/reset-password");
        if (event === "SIGNED_OUT") {
          set({ user: null, session: null, loading: false });
          return;
        }
        // Session refreshes and sign-ins both end here.
        applySession(session);
      });
    })();
  },

  async signIn({ email, password }) {
    // Only new passwords must meet the length rule; an existing account may
    // predate it, and Supabase is the authority on whether it is correct.
    if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address." };
    if (!String(password || "").length) return { ok: false, error: "Enter your password." };

    const supabase = getSupabase();
    if (!supabase) return localSignIn(set, { email, password });

    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(email).trim().toLowerCase(),
      password,
    });
    if (error) return { ok: false, error: friendlyAuthError(error) };
    return { ok: true, user: userFromSession(data.session) };
  },

  async signUp({ name, email, password, confirmPassword }) {
    const problem = validateCredentials({ name, email, password, confirmPassword, requireName: true });
    if (problem) return { ok: false, error: problem };

    const supabase = getSupabase();
    if (!supabase) return localSignUp(set, { name, email, password });

    const display = String(name).trim();
    const mail = String(email).trim().toLowerCase();
    const { data, error } = await supabase.auth.signUp({
      email: mail,
      password,
      options: {
        data: { full_name: display },
        emailRedirectTo: authRedirectUrl(),
      },
    });
    if (error) return { ok: false, error: friendlyAuthError(error) };

    if (data.user) {
      // The SQL trigger normally writes this row; upserting covers projects
      // where the migration has not run yet, and repairs a blank name.
      try {
        await supabase
          .from("profiles")
          .upsert({ id: data.user.id, full_name: display }, { onConflict: "id" });
      } catch {
        // RLS or a missing table: the auth account still exists.
      }
    }

    // Email confirmation is off for this project, so a successful sign-up
    // returns a session straight away. Without one there is nothing to enter.
    if (!data.session) {
      return { ok: false, error: "Account created, but the sign-in did not start. Try logging in." };
    }
    return { ok: true, user: userFromSession(data.session, display) };
  },

  async signOut() {
    const supabase = getSupabase();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Already signed out, or offline: clear the local state anyway.
      }
    }
    try {
      window.localStorage.removeItem(SESSION_KEY);
    } catch {
      // Nothing to clear.
    }
    set({ user: null, session: null });
    navigate("/");
  },

  /** Send the password-recovery email. */
  async requestPasswordReset(email) {
    if (!isValidEmail(email)) return { ok: false, error: "Enter a valid email address." };
    const supabase = getSupabase();
    if (!supabase) {
      return { ok: false, error: "Password reset needs Supabase to be configured." };
    }
    const { error } = await supabase.auth.resetPasswordForEmail(
      String(email).trim().toLowerCase(),
      { redirectTo: authRedirectUrl() }
    );
    if (error) return { ok: false, error: friendlyAuthError(error) };
    return {
      ok: true,
      message: "If an account exists for that address, a reset link is on its way.",
    };
  },

  /** Set a new password for the recovery session created by the email link. */
  async updatePassword(password, confirmPassword) {
    if (String(password || "").length < 8) {
      return { ok: false, error: "Use a password with at least 8 characters." };
    }
    if (password !== confirmPassword) return { ok: false, error: "The two passwords do not match." };
    const supabase = getSupabase();
    if (!supabase) return { ok: false, error: "Password reset needs Supabase to be configured." };
    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { ok: false, error: friendlyAuthError(error) };
    return { ok: true, message: "Password updated. You can keep working." };
  },

  async updateFullName(fullName) {
    const name = String(fullName || "").trim();
    if (name.length < 2) return { ok: false, error: "Enter your name (at least 2 characters)." };
    const supabase = getSupabase();
    if (supabase) {
      const userId = get().user?.id;
      if (userId) {
        const { error } = await supabase.from("profiles").upsert({ id: userId, full_name: name });
        if (error) return { ok: false, error: friendlyAuthError(error) };
      }
      const { error } = await supabase.auth.updateUser({ data: { full_name: name } });
      if (error) return { ok: false, error: friendlyAuthError(error) };
    } else {
      const current = get().user;
      const users = read(USERS_KEY, []);
      if (current?.email) {
        write(
          USERS_KEY,
          users.map((record) =>
            record.email === current.email ? { ...record, name, initials: initialsFor(name, current.email) } : record
          )
        );
      }
      write(SESSION_KEY, { ...(current || {}), name, initials: initialsFor(name, current?.email) });
    }
    set({ user: { ...(get().user || {}), name, initials: initialsFor(name, get().user?.email) } });
    return { ok: true };
  },
}));

// ------------------------------------------------------- browser fallback --

function localSignIn(set, { email, password }) {
  const normalized = String(email || "").trim().toLowerCase();
  const users = read(USERS_KEY, []);
  const found = users.find((user) => user.email === normalized);
  if (!found) {
    return { ok: false, error: "No account for that email in this browser. Sign up first." };
  }
  if (found.password !== hashPassword(password)) {
    return { ok: false, error: "That password does not match this account." };
  }
  const user = { name: found.name, email: found.email, initials: found.initials };
  write(SESSION_KEY, user);
  set({ user });
  return { ok: true, user };
}

function localSignUp(set, { name, email, password }) {
  const display = String(name || "").trim();
  const normalized = String(email || "").trim().toLowerCase();
  const users = read(USERS_KEY, []);
  if (users.some((user) => user.email === normalized)) {
    return { ok: false, error: "An account with that email already exists. Log in instead." };
  }
  const record = {
    name: display,
    email: normalized,
    password: hashPassword(password),
    initials: initialsFor(display, normalized),
    createdAt: new Date().toISOString(),
  };
  write(USERS_KEY, [...users, record]);
  const user = { name: record.name, email: record.email, initials: record.initials };
  write(SESSION_KEY, user);
  set({ user });
  return { ok: true, user };
}
