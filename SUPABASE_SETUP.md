# SmartSketch — Supabase accounts, cloud projects and version history

This guide covers everything needed to turn on the accounts and cloud saving that
now sit around the existing editor. The diagram editor, the Flask recognition
pipeline, YOLO detection, the chatbot, import/export and the JSON file format are
unchanged.

---

## 1. What was added

| Area | Behaviour |
| --- | --- |
| Auth | Supabase Auth: register (full name, email, password, confirm), login, logout, forgot password, password recovery, persistent sessions. Passwords are stored by Supabase (hashed) in `auth.users`, never in the app's tables. |
| Routes | `#/login`, `#/register` (and `#/signup` as an alias), `#/reset-password`, `#/dashboard`, `#/projects/:projectId`. `#/editor` still opens the anonymous editor. |
| Dashboard | Welcome header, Create New Diagram, Recent projects, All projects, search, sort by last modified / name / newest, grid and list view, profile menu and logout. Cards show name, diagram type, thumbnail, last modified and Open / Rename / Delete / Duplicate. |
| Persistence | Projects, pages and versions in PostgreSQL; thumbnails and uploaded sketches in Supabase Storage. `diagram_json` stores the canonical React Flow diagram untouched. |
| Autosave | Saves ~1.4 s after editing stops; one request in flight, coalesced follow-up, optimistic `updated_at` locking so an older tab cannot overwrite newer data. Saving / Saved / Save failed / Save conflict states in the status bar. Manual Save and Ctrl+S save to the account. |
| Versions | "Versions" in the toolbar lists snapshots of the open page, saves one on demand, restores any snapshot (current state is versioned first, and Ctrl+Z still undoes). Automatic versions are throttled to one per five minutes. |
| Security | Row Level Security on every table; storage objects are namespaced by `auth.uid()`. Only the publishable/anon key reaches the browser. |

---

## 2. Environment variables

The repository root `.env` is already read by both the backend and Vite
(`envDir: ".."` in `frontend/vite.config.js`). Add:

```env
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable / anon key>
```

`VITE_SUPABASE_ANON_KEY` is accepted as an alternative name for the same value.

Get both from **Supabase Dashboard → Project Settings → API**:
- **Project URL** → `VITE_SUPABASE_URL`
- **Project API keys → publishable / anon** → `VITE_SUPABASE_PUBLISHABLE_KEY`

Restart `npm run dev` (or rebuild) after changing them: Vite inlines `VITE_`
variables at build time.

> **Never** put the `service_role` key in `.env`, in a `VITE_` variable, or
> anywhere in the frontend. It bypasses RLS, and every `VITE_` value is compiled
> into the JavaScript the browser downloads. The frontend uses only the public
> key; RLS does the access control.

`.env.example` lists the variables with placeholders.

---

## 3. Create the database objects

Two options, both using the same file: `frontend/supabase/migrations/0001_init.sql`.

**Supabase Dashboard (simplest)**

1. Open the project → **SQL Editor** → **New query**.
2. Paste the whole migration file and press **Run**.
3. Check **Table Editor**: `profiles`, `projects`, `diagrams`,
   `diagram_versions` now exist.
4. Check **Storage**: the `diagram-thumbnails` (public) and `diagram-images`
   (private) buckets exist.

**Supabase CLI**

```bash
supabase link --project-ref <project-ref>
supabase db push          # applies frontend/supabase/migrations
```

The migration is idempotent and creates:

- `profiles (id uuid PK → auth.users, full_name, created_at)`
- `projects (id uuid PK, user_id uuid → profiles, project_name, description, created_at, updated_at)`
- `diagrams (id uuid PK, project_id → projects, diagram_name, diagram_type, diagram_json jsonb, thumbnail_url, original_image_url, sort_order, created_at, updated_at)`
- `diagram_versions (id uuid PK, diagram_id → diagrams, version_number, diagram_json jsonb, created_at)` with `unique (diagram_id, version_number)`
- foreign keys with `on delete cascade`, `set_updated_at` triggers, a
  `handle_new_user` trigger that fills `profiles.full_name` from the sign-up
  metadata, indexes on `projects(user_id, updated_at)`,
  `diagrams(project_id, sort_order)` and `diagram_versions(diagram_id, version_number)`
- RLS policies: profiles by `id = auth.uid()`; projects by `user_id = auth.uid()`;
  diagrams and versions through a project the user owns (`select`, `insert`,
  `update`, `delete` as appropriate)
- table grants for `authenticated` only (no `anon` access to project data)
- storage policies that restrict writes to the `<auth.uid()>/<project id>/…`
  folder

---

## 4. Auth settings in Supabase

**Authentication → Providers → Email**: enabled (email + password).

**Authentication → Providers → Email → Confirm email**: **off**. The app has no
confirmation step: registering signs the user in immediately. If this is turned
back on, new accounts stay unconfirmed and Supabase refuses their sign-ins until
they are confirmed from the dashboard.

**Authentication → URL Configuration**:

| Setting | Value |
| --- | --- |
| Site URL | `http://localhost:5173/` in development, the deployed origin in production |
| Redirect URLs | `http://localhost:5173/`, `http://localhost:5173/**`, and the same for your deployed origin |

Password recovery sends the user back to the app root; the app detects the
recovery session and routes to `#/reset-password`, where the new password is set
with `supabase.auth.updateUser`. Password-reset emails use Supabase's own mailer
unless you configure custom SMTP.

---

## 5. How saving and opening work

The editor is a **multi-page document**. Each page maps to one `diagrams` row:

- `diagram_json` = the canonical diagram object exactly as the editor produces
  it (nodes with `position`, `size`, `style`, `locked`, `autoSize`, `parentId`,
  `attributes`, `methods`; edges with handles, routing, markers, multiplicities;
  `groups`; `meta`). Nothing is flattened to labels and arrows, so reopening
  restores the full editor state.
- `sort_order` = page order; `diagram_name` = page name; `diagram_type` = the
  page's diagram family.
- `projects.project_name` mirrors the document name: renaming in the dashboard or
  in the editor's page bar updates it.
- `thumbnail_url` = a public Storage URL (`…/thumb.png?v=<timestamp>`), captured
  from the live canvas with html-to-image at most every 20 s per save.
- `original_image_url` = the Storage *path* of the sketch uploaded for
  recognition (private bucket; read back with a signed URL).

Opening `#/projects/:projectId`:

1. fetches the project and its pages;
2. converts rows into the same document shape a JSON file produces and passes it
   through the existing `parseDocument` sanitiser;
3. loads it into the existing `diagramStore`, so undo history, pages, the shape
   panel, properties, chat and export all behave as before;
4. renders the original `App` component.

Saving writes the open document back to the same rows (`update` for known pages,
`insert` for new pages, `delete` for removed pages) — never a new project.

### Autosave and data safety

- Debounced ~1.4 s after the last document change; selection, zoom and
  page-switching never trigger a save.
- Only one save request is in flight; edits made during a save schedule one
  follow-up, so requests cannot land out of order.
- Each row update carries the `updated_at` value the page was read with. If
  another tab saved first, the update matches zero rows and the editor reports
  **Save conflict** instead of overwriting the newer work. Reload to pick up the
  other version.
- A failed save keeps the document open and dirty; the next edit retries.
- Ctrl+S and the toolbar Save write to the account for cloud projects, and keep
  their previous "download the JSON file" behaviour for free documents.

### Version history

- **Save version** in the Versions dialog snapshots the open page.
- An automatic snapshot is written at most once every five minutes of editing,
  never per canvas interaction.
- **Restore** versions the current state first, then replaces the page (undoable
  with Ctrl+Z).

---

## 6. Testing

### Local checks (no database needed)

```bash
cd frontend
npm run build      # production build
npm run check      # 23 document/import checks + PlantUML/placement checks
```

### Database checks (after running the migration)

In the Supabase SQL editor:

```sql
-- tables, policies and buckets
select table_name from information_schema.tables
where table_schema = 'public' order by 1;

select tablename, policyname, cmd from pg_policies
where schemaname = 'public' order by 1, 2;

select id, public from storage.buckets where id like 'diagram-%';
```

### End-to-end in the browser

1. `cd frontend && npm run dev` → http://127.0.0.1:5173/
2. `#/register` — create an account with a full name, email and matching
   passwords. Try a short password and mismatched confirmation: both are
   rejected with a readable message.
3. After registering you land on `#/dashboard` straight away.
4. **Create New Diagram** → name it, choose a type → the existing editor opens on
   `#/projects/<id>`.
5. Add/move/resize a few shapes, wait ~2 s: the status bar shows *Saving…* then
   *Saved*. Open `#/dashboard`: the card shows the name, type and timestamp.
6. Reopen the project: shapes, connectors, positions, sizes, styles and every
   page come back. Keep editing — it updates the same project, not a new one.
7. Rename / Duplicate / Delete from the card menu. Duplicates include all pages.
8. Toolbar **Versions** → Save version, then edit, then Restore: the page returns
   to the snapshot and Ctrl+Z undoes the restore.
9. Log out, then open `#/dashboard` directly: you are redirected to
   `#/login?next=/dashboard`; signing in returns you there.
10. Sign in as a second account: the first account's projects are invisible.
11. Upload a photo (Upload → Start recognition) inside a project, then check
    Storage → `diagram-images` for the saved sketch and
    `diagram-thumbnails` for the card image.
12. Forgot password → receive the email → the link returns to
    `#/reset-password` → set a new password → log in with it.

Without Supabase credentials the app still runs: `#/editor` works as before,
auth pages use the browser-local demo accounts, and `#/dashboard` explains what
to configure instead of failing.

---

## 7. Files

### Added

- `frontend/supabase/migrations/0001_init.sql` — tables, indexes, triggers, RLS, storage buckets/policies, grants
- `frontend/src/lib/supabase.js` — shared browser client and env detection
- `frontend/src/services/projects.js` — project/page/storage/version persistence, project → editor document mapping
- `frontend/src/services/thumbnail.js` — canvas thumbnail capture
- `frontend/src/state/projectStore.js` — save queue, autosave state, conflict guard, versions
- `frontend/src/hooks/useProjectAutosave.js` — debounced autosave + save on tab hide
- `frontend/src/pages/DashboardPage.jsx`, `frontend/src/pages/dashboard.css` — workspace dashboard
- `frontend/src/pages/ProjectEditor.jsx` — protected route that mounts the existing editor on a project
- `frontend/src/components/VersionHistory/VersionHistory.jsx` — version list / save / restore
- `SUPABASE_SETUP.md` — this document

### Modified

- `frontend/src/state/authStore.js` — Supabase Auth (with browser-local fallback when unconfigured)
- `frontend/src/pages/AuthPage.jsx` — register, login, forgot/reset password, validation, errors
- `frontend/src/Root.jsx` — new routes and auth guards
- `frontend/src/App.jsx` — autosave, cloud save status, version dialog, source-image hand-off
- `frontend/src/components/Toolbar/Toolbar.jsx` — cloud Save, Projects link, Versions button
- `frontend/src/components/Upload/UploadModal.jsx` — reports the prepared upload for storage
- `frontend/src/hooks/useKeyboardShortcuts.js` — Ctrl+S saves the cloud project when one is open
- `frontend/src/state/diagramStore.js` — `markSaved()` used after a successful cloud save
- `frontend/src/pages/HomePage.jsx` — avatar → dashboard, `#/register` links
- `frontend/src/pages/landing.css`, `frontend/src/styles.css` — auth hints, save chip, version panel
- `frontend/vite.config.js` — `envDir: ".."` so the root `.env` reaches Vite
- `.env.example` — Supabase variables
- `frontend/package.json` / `package-lock.json` — `@supabase/supabase-js`

### Unchanged

The React Flow editor and its stores, the canonical JSON schema, the Flask
recognition routes, YOLO models, reconciliation and the rule-based chatbot, and
PNG/SVG/JSON import-export.

---

## 8. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `PGRST205 … Could not find the table 'public.profiles'` | The SQL migration has not been run on that project. Run `0001_init.sql`. |
| Auth pages show "credentials are missing" | `VITE_SUPABASE_URL` / key not set, or the dev server was not restarted after editing `.env`. |
| `new row violates row-level security policy` | The row's `user_id` / `project_id` does not belong to the signed-in user, or the `profiles` row is missing (re-run the migration). |
| Thumbnail 403 / missing | Storage buckets or policies were not created by the migration; re-run it. |
| Save conflict | Another tab saved later. Reload the page before continuing. |
| Email link returns to the homepage | Add the app origin to Supabase **Authentication → URL Configuration → Redirect URLs**. |
