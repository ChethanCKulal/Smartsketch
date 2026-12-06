/**
 * A ~60-line hash router. The project has no routing dependency and the editor
 * is served from a single HTML file, so hash routes keep deep links working in
 * dev, in `vite build` output and behind the Flask static server without any
 * server-side rewrite rules. Route links are plain `<a href="#/editor">`.
 *
 * `#/editor`          → { path: "/editor" }
 * `#/editor?type=er`  → { path: "/editor", query: { type: "er" } }
 * `#features`         → { path: "/", section: "features" }  (in-page anchor)
 */

import { useSyncExternalStore } from "react";

const listeners = new Set();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener("hashchange", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("hashchange", listener);
  };
}

export function parseHash(hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw) return { path: "/", query: {}, section: null, key: "/" };
  if (!raw.startsWith("/")) {
    return { path: "/", query: {}, section: raw, key: `#${raw}` };
  }
  const [path, queryString = ""] = raw.split("?");
  const query = {};
  for (const [key, value] of new URLSearchParams(queryString)) query[key] = value;
  return { path: path || "/", query, section: null, key: raw };
}

function snapshot() {
  return window.location.hash;
}

export function useRoute() {
  const hash = useSyncExternalStore(subscribe, snapshot, () => "");
  return parseHash(hash);
}

/** Navigate to a route. `to` is a hash path such as "/editor" or "/login". */
export function navigate(to, { replace = false } = {}) {
  const next = `#${to}`;
  if (window.location.hash === next) {
    emit();
    return;
  }
  if (replace) {
    window.history.replaceState(null, "", next);
    emit();
    return;
  }
  window.location.hash = next;
}

/** Scroll a landing-page section into view from anywhere in the app. */
export function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return false;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  return true;
}
