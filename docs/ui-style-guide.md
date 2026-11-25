# NOVA UI style guide

This note records the UI patterns currently used across NOVA. It covers the main chat app, settings and paid access overlays, and the separate admin control room. It is a guide to the existing implementation, not a component API: most main-app controls are styled where they are rendered rather than through one shared Button component.

## Sources of truth

- [`app/globals.css`](../app/globals.css) loads Tailwind CSS, motion utilities, the shared theme variables, and the `t-*` utility classes. It also contains the admin console's independent CSS system.
- [`THEME-TOKENS.md`](../THEME-TOKENS.md) is the detailed reference for theme token roles and `t-*` classes. Its summary currently lists only dark and light; use `lib/theme.ts` for the complete palette registry.
- [`lib/theme.ts`](../lib/theme.ts) owns the theme registry and palette values. Components should consume tokens rather than hard-code a palette.
- [`app/layout.tsx`](../app/layout.tsx) initializes the theme before paint and wraps the app with tooltip dismissal, theme setup, and the maintenance gate.
- [`lib/utils.ts`](../lib/utils.ts) provides `cn` for composing class names.

## Visual language

The primary product UI is a compact, dark-first chat workspace with multiple palettes. It uses translucent surfaces, thin low-contrast borders, rounded cards and pills, small Lucide icons, and restrained accent colors. Light palettes are supported by the same theme tokens. The interface font can be changed in Settings → Site appearance; code and shell output retain their monospaced face, and the admin console keeps its own typography.

Use semantic theme classes for the main product:

| UI role | Common classes |
|---|---|
| Page and deep backgrounds | `t-canvas`, `t-canvas-deep`, `t-canvas-alt` |
| Cards, menus, and inputs | `t-surface`, `t-panel`, `t-panel-2`, `t-panel-3`, `t-panel-4` and their glass variants |
| Text hierarchy | `t-ink-strong`, `t-ink`, `t-ink-muted`, `t-ink-faint` |
| Borders | `t-rule`, `t-rule-soft`, `t-rule-strong` |
| Selection and status | `t-accent-*`, `t-success-*`, `t-danger-*`, `t-amber-*`, `t-sky-*` |

The shared `t-*` utilities live inside Tailwind's utilities layer. Put only one `t-*` class for a given CSS property on an element. A `t-*` class is not a Tailwind variant, so do not prefix one with `hover:`, `focus:`, or a breakpoint; use a CSS-variable color utility or an existing state class for interactive states. See the cascade notes in [`THEME-TOKENS.md`](../THEME-TOKENS.md) before changing token utilities.

## Layout patterns

### Main workspace

- The app is a viewport-filling shell. Global CSS applies the saved text and interface scales and hides scrollbars; app chrome is not selectable, while message content is.
- The history sidebar is adjustable and collapsible on desktop. On mobile it becomes a fixed drawer capped at 90vw with a scrim behind it. When collapsed, a small floating pill provides the main sidebar, search, and new-chat actions.
- The conversation column is centered and generally capped around `max-w-3xl`. The model picker floats near the top, message navigation sits on the right edge, and the composer stays fixed at the bottom over a fade gradient.
- The composer is a large rounded translucent panel. Attachments appear as removable preview chips above the textarea; mode and feature controls sit in a compact row below it.

### Full-page overlays and panels

- Settings and Paid Tier have real URLs but render as full-screen overlays over the mounted chat shell. Their headers stay visible while the centered content scrolls.
- Settings uses a constrained content column, section-anchor pills, and bordered setting cards. Paid Tier uses wider centered content, larger offer cards, status panels, and a comparison table.
- Confirmation dialogs use a scrim and a centered rounded panel. File previews use a right-side drawer; the theme picker is a portal-positioned floating panel.
- Use safe-area-aware offsets for controls fixed against mobile viewport edges, as seen in the chat toolbar and landing content. The composer uses responsive bottom padding over its gradient.

### Admin control room

The hidden admin route is intentionally visually distinct. It uses a compact mono-led control surface with a fixed-width rail, flat squared-off panes, uppercase labels, sage/amber/red status colors, and serif section headings. Its styles use `--admin-*` variables and `.admin-*` classes, not the main app's `--theme-*` tokens. Keep admin styling scoped to the admin system.

## Buttons and interactive controls

Main-app button styles are composed locally with Tailwind classes, theme utilities, `cn`, and Lucide icons. Follow the nearest existing component pattern and preserve its state behavior.

| Pattern | Current treatment |
|---|---|
| Primary action | Strong light/ink fill with inverse text, usually rounded-lg or rounded-xl; icon and label share a row. Used for send, confirm, and key actions. |
| Secondary action | Panel fill or transparent fill with a subtle border and regular text. Used for cancel, settings actions, and less prominent choices. |
| Quiet/icon action | Small transparent button with muted icon/text; hover adds a light ink wash and stronger text. Often rounded-full or rounded-lg. Supply an accessible name for icon-only buttons; a tooltip may add context. |
| Selected option | Stronger fill and border/text, often with an inset shadow or check mark. Keep the selection visible without relying on color alone where a semantic selected state exists. |
| Destructive action | Danger-colored text or soft danger wash for the initial action; use a solid danger button for the final confirmation. |
| Disabled/busy | Lower opacity plus a not-allowed or wait cursor. Keep the control's label or status text informative while work is in progress. |

Small main-app actions commonly use rounded corners, compact 10–13px labels, and short hover/active transitions. Some actions use a slight active scale. The admin buttons are a separate variant: 2px corners, uppercase mono labels, and explicit primary/quiet/plain/danger tones.

## Switchers, selectors, and toggles

- **Model switcher:** `ModelSwitcher` in [`components/chat-view.tsx`](../components/chat-view.tsx) is reused on the landing view and as a floating conversation control. It is a rounded segmented pill for General, Expert, and Coding. The compact prop changes sizing; selected state uses `aria-pressed`. Locked paid models keep a visible locked treatment and open the Paid Tier overlay.
- **Theme switcher:** [`components/theme-switcher.tsx`](../components/theme-switcher.tsx) reads the registry from `lib/theme.ts`, renders as a fixed portal panel anchored to its trigger, and presents themes as a radio group with miniature palette previews. Arrow keys move through options; Home/End jump to the ends; Enter/click applies. Paid-only themes show a locked state. The backlight control is a switch in the panel footer.
- **Ask / Agent:** the composer uses a two-option segmented pill. DeepThink and Search are separate compact pill toggles; their active, unavailable, and required states are styled distinctly.
- **Settings selections:** model profiles and agent modes use selected cards rather than native dropdowns. The inactivity period uses a custom listbox popover with selected and paid-locked rows. Numeric sliders use the browser range input with theme-colored tracks/thumbs and visible endpoint labels.
- **Boolean settings:** most settings switches are buttons with `role="switch"`, `aria-checked`, a rounded track, and a moving thumb. Keep the full row label and switch state synchronized.
- **Interface font:** Settings offers System, Serif, Rounded, and Monospace choices as a native radio group with live type samples. Rounded uses the locally bundled Nunito variable font; other choices use system font stacks. The choice applies immediately and persists in this browser.
- **Conversation width:** Settings provides a narrow-to-wide range control. It sets a shared maximum width for the message column, composer, and related conversation notices; the default remains 48rem.

When adding a selector, keep the trigger, current value, keyboard/focus behavior, and selected state clear. Prefer reusing the existing selector component when it represents the same choice; the ModelSwitcher was consolidated specifically to keep its landing and conversation versions consistent.

## Cards, forms, and content

- Setting and feature cards typically use a thin theme border, translucent `t-panel-4` fill, rounded-xl/2xl corners, and 14–20px padding that increases at the `sm` breakpoint.
- Inputs use a theme panel/surface, subtle idle border, typed-text and placeholder tokens, and a stronger border on focus. The chat composer textarea is transparent inside its outer shell; standalone fields use their own panel fill.
- Labels and section kickers are often 9–11px, uppercase, semibold, and letter-spaced. Supporting descriptions are usually 11–13px with relaxed line-height. Page and dialog headings step up to 20–36px depending on screen size.
- Success, error, warning, and upgrade notices use semantic token families with a wash, border, matching text/icon, and concise copy. Destructive operations and account changes add confirmation steps.
- Chat content is prose-first. Markdown, code blocks, tables, diagrams, attachments, search results, and agent actions have specialized renderers; code and diagram colors come from theme tokens. Message action buttons are small icon controls revealed around message content.

## Motion, responsiveness, and accessibility

- Layouts use responsive Tailwind breakpoints, generally keeping controls compact on narrow screens and expanding gaps, card padding, and type sizes at `sm` and above. The floating chat toolbar and landing content account for safe-area insets.
- Common motion is brief: color/opacity transitions, short popover or dialog entrances, and staggered landing/conversation entrances. The global `data-reduce-motion` rule reduces most animation, transition, and smooth-scroll durations while preserving the typing indicator.
- Use native buttons for actions. Add `aria-label` or visible text to icon-only controls; use `aria-pressed` for pressed/toggle buttons, `role="switch"` plus `aria-checked` for switches, and radio/listbox semantics for custom selectors.
- Dialogs should expose `role="dialog"` and `aria-modal`, trap focus, close on Escape where appropriate, and return focus to a usable element. Popovers should close on outside interaction and keep keyboard navigation visible.
- The conversation container is a polite live log so streamed responses are announced without interrupting screen readers on every token. Tooltips appear on hover and keyboard focus; do not make them the only accessible name.
- Preserve visible focus indicators. Avoid `outline-none` unless a replacement focus-visible ring is present.

## Component map

| Area | Main files |
|---|---|
| App shell and route overlays | [`app/page.tsx`](../app/page.tsx), [`app/settings/page.tsx`](../app/settings/page.tsx), [`lib/settings-nav.ts`](../lib/settings-nav.ts) |
| Sidebar, history, menus, and confirmation modal | [`components/nova-sidebar.tsx`](../components/nova-sidebar.tsx) |
| Conversation, model picker, and message controls | [`components/chat-view.tsx`](../components/chat-view.tsx), [`components/chat-message.tsx`](../components/chat-message.tsx), [`app/message-navigator.tsx`](../app/message-navigator.tsx) |
| Composer and attachment preview drawer | [`components/chat-input.tsx`](../components/chat-input.tsx) |
| Settings and paid-access screens | [`components/settings-dialog.tsx`](../components/settings-dialog.tsx), [`components/paid-tier-dialog.tsx`](../components/paid-tier-dialog.tsx) |
| Theme picker and palette registry | [`components/theme-switcher.tsx`](../components/theme-switcher.tsx), [`lib/theme.ts`](../lib/theme.ts) |
| Maintenance and diagrams | [`components/maintenance-gate.tsx`](../components/maintenance-gate.tsx), [`components/mermaid-diagram.tsx`](../components/mermaid-diagram.tsx), [`components/chat-flow-diagram.tsx`](../components/chat-flow-diagram.tsx), [`components/neural-network-diagram.tsx`](../components/neural-network-diagram.tsx) |
| Admin UI | [`app/gihreheiedjvdkvhdkjpp1/admin-console-client.tsx`](../app/gihreheiedjvdkvhdkjpp1/admin-console-client.tsx), `.admin-*` rules in [`app/globals.css`](../app/globals.css) |

## Practical checklist for UI changes

1. Use semantic theme tokens for color and surfaces; keep palette values in the theme registry.
2. Match the nearest existing control's radius, density, spacing, selected/disabled states, and responsive behavior.
3. Keep one source of truth for a repeated selector or control where it appears in multiple places.
4. Include accessible names, semantic states, keyboard access, and visible focus behavior.
5. Keep destructive or irreversible actions visually clear and require confirmation where the surrounding flow does.
6. Keep `.admin-*` styling separate from the customer-facing NOVA UI.
