# Plan: Give Settings and Paid Tier their own URL routes

## Goal
Make the Settings overlay and Paid Tier overlay reachable at real, reload-safe URLs:
- `/settings` → Settings page
- `/paid-tier` → Paid Tier page

Both become standalone full-screen pages (no chat shell/sidebar behind them). The existing dialog components are reused as-is; only their mounting/triggering changes.

## Current state (key facts)
- Settings is a modal rendered by `components/nova-sidebar.tsx` (`settingsOpen` state, lines 392, 1051, 1126-1135), lazy-imported at lines 31-34.
- Paid Tier is a modal rendered by `app/page.tsx` (`paidTierOpen` state + `PAID_TIER_DIALOG_EVENT` listener, lines 38-41, 234, 237-244, 466-471).
- `openPaidTierDialog()` (`lib/paid-tier.ts:81`) dispatches `PAID_TIER_DIALOG_EVENT` and is called from 5 places: `lib/theme.ts:2102`, `components/settings-dialog.tsx:453,811`, `components/theme-switcher.tsx:283`, `components/nova-sidebar.tsx:1041`, `components/chat-view.tsx:137`.
- Both dialogs are already full-screen (`fixed inset-0 z-50`) and take `isOpen`/`onClose`. `SettingsDialog` also needs `settings`, `onUpdateSettings`, `agentModePreference`, `onAgentModeChange`, `onDeleteAllChats`, `onDeleteAllFiles` (`components/settings-dialog.tsx:38-47`).
- No middleware; `next.config.mjs` has no redirects/basePath. App Router root layout wraps all routes (`app/layout.tsx`).
- Repo pattern: `/chat/[id]` is a real route that renders `<Home/>`; state persists in `localStorage` via `lib/storage.ts`.

## Approach
Real Next.js App Router pages that render the existing dialog components with storage-backed props. `openPaidTierDialog()` stays unchanged; a layout-level client listener converts the event into `router.push("/paid-tier")` so all existing callers keep working.

## Changes

### 1. New page: `app/settings/page.tsx` (`"use client"`)
- Render `<SettingsDialog isOpen ... />` (direct import, not dynamic).
- Local state from `lib/storage.ts`: `loadModelSettings`, `loadAgentModePreference`.
- `onUpdateSettings` → setState + `saveModelSettings`; `onAgentModeChange` → setState + `saveAgentModePreference`.
- `onDeleteAllChats` → `clearAllChats()` then go home.
- `onDeleteAllFiles` → `clearClientCaches()`.
- `onClose` → `closeOverlay()` helper: `router.back()` if `window.history.length > 1`, else `router.push("/")`.
- Add a `mounted` guard (render `null` until mounted) to avoid SSR/hydration mismatch from localStorage-derived initial values (mirrors `Home`'s `isReady` gate).

### 2. New page: `app/paid-tier/page.tsx` (`"use client"`)
- Render `<PaidTierDialog isOpen onClose={closeOverlay} />`.
- If `DEVELOPER_MODE`, redirect to `/` (dialog already returns `null` in that mode).
- Same `closeOverlay()` helper (return to previous page, fallback `/`).

### 3. New client component: `components/paid-tier-redirect.tsx`
- `"use client"`; uses `useRouter`; listens for `PAID_TIER_DIALOG_EVENT` and calls `router.push("/paid-tier")`.
- Mounted once in `app/layout.tsx` (inside `<body>`, alongside `ThemeBoot`/`TooltipDismissal`) so the listener exists on every route (chat, settings, paid-tier).

### 4. `components/nova-sidebar.tsx`
- Add `useRouter` from `next/navigation`.
- Remove `settingsOpen` state (392), the dynamic `SettingsDialog` import (31-34), and the inline `<SettingsDialog>` block (1126-1135).
- Settings button (1051) and the agent-setup "Open Settings" confirm (1179) → `router.push("/settings")`.
- Paid Tier button (1041) can stay `onClick={openPaidTierDialog}` (handled by the layout listener).
- Remove now-unused destructured props (`modelSettings`, `onUpdateModelSettings`, `onAgentModeChange`, `onDeleteAllChats`) and their `Props` entries, plus the now-unused `clearClientCaches` import, to keep `eslint` clean.

### 5. `app/page.tsx` (Home)
- Remove `PaidTierDialog` dynamic import (38-41), `paidTierOpen` state (234), the `PAID_TIER_DIALOG_EVENT` effect (237-244), and the `<PaidTierDialog>` render (466-471).
- Keep `refreshPaidTierStatus`.
- Stop passing the removed sidebar props; drop `handleDeleteAllChats` if it becomes unused (or keep if referenced elsewhere).

### 6. Unchanged (intentionally)
- `components/settings-dialog.tsx`, `components/paid-tier-dialog.tsx`, `lib/paid-tier.ts`, `lib/theme.ts`, `components/theme-switcher.tsx`, `components/chat-view.tsx` — `openPaidTierDialog()` callers need no edits.

## Notes / edge cases
- State sync: Home holds `modelSettings` in React state, but navigating Home → `/settings` → back re-mounts Home, which reloads from `localStorage`; appearance CSS vars set on `document.documentElement` persist across SPA navigation.
- Direct load / reload of `/settings` and `/paid-tier` works because real route files exist.
- `resetAllClientSettings()` reloads the page (stays on `/settings`, showing defaults) — acceptable.
- `MaintenanceGate` in the root layout still wraps these pages (consistent with the rest of the app).

## Validation
1. `npm run lint` (no unused-var/import errors from the prop/import cleanup).
2. `npm run build` (routes compile; `/settings`, `/paid-tier` appear).
3. Manual with `npm run dev`:
   - Sidebar Settings → URL becomes `/settings`; Back returns to prior page.
   - Direct open/reload of `/settings` and `/paid-tier`.
   - Locked theme/model/privacy click → navigates to `/paid-tier`; Back returns.
   - Paid Tier sidebar button → `/paid-tier`.
   - Change a setting, go back to chat, confirm it applied (e.g., text size, hide titles).
   - `DEVELOPER_MODE` build: `/paid-tier` redirects home.

## Open items
None blocking. Route names confirmed (`/settings`, `/paid-tier`); Back = previous page with `/` fallback.