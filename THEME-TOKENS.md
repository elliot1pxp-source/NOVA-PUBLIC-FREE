# Theme tokens

*Generated from `app/globals.css`. Do not edit by hand — change the CSS, then
regenerate. The generator fails loudly if this file and the CSS disagree.*

Every colour in `app/` and `components/` is a `--theme-*` custom property read
through a `t-*` class. The dark palette is the shipped product and its values were
derived from the exact literals they replaced, so a token's dark value is the
literal it tokenised. Per-theme palettes now live in `lib/theme.ts` and are
written to `<html>` as inline custom properties; this file and
`app/globals.css` own the shared token vocabulary and the `t-*` utilities, not
the palette values.

**Reading the "Replaces" column.** An arbitrary-value class is written there as
two adjacent code spans — `bg-` `[#0d0d0d]` — the brackets split away from the
utility. That is deliberate: Tailwind scans this `.md` file as if it were source,
so a contiguous background utility with an arbitrary value in prose emits a dead
`.bg-…` rule into the production stylesheet for a colour nothing paints. The
split keeps the utility and the value both readable while leaving no scannable
class name behind.

| | |
|---|---|
| Tokens | 127 |
| `t-*` classes | 186 |
| Themes | 2 (`dark`, `light`) |

## 1. How the `t-*` layer behaves

**The `t-*` block lives inside `@layer utilities`.** Unlayered author CSS outranks
*every* layer, so a top-level `t-*` block silently defeats any Tailwind
`hover:` / `focus:` / `group-hover:` variant on the same element regardless of
specificity. Inside the layer, ordinary specificity applies and the variant wins.

The block also sits *after* Tailwind's generated utilities in the same layer, so
at **equal** specificity a `t-*` class deliberately beats a plain colour utility.
`twMerge` does not know these names — it passes them through untouched — so that
source order is the only thing keeping an element's colour deterministic:

> **Put exactly one `t-*` class per CSS property on an element.**

**Variants do not compose.** A hand-written class is not a Tailwind utility, so
`hover:t-fill-10` and `md:t-surface-glass-90` generate no rules at all. For a
state-dependent colour use an arbitrary value
(`hover:bg-[color-mix(in_srgb,var(--theme-ink)_10%,transparent)]`) or one of the
self-contained state classes below, which carry their own pseudo-class.

| | Before (unlayered) | After (`@layer utilities`) |
|---|---|---|
| `.t-panel` | `background-color`, **unlayered** | `background-color`, `@layer utilities` |
| `.hover\:bg-\[var\(--theme-ink-ghost\)\]:hover` | `@layer utilities`, `(0,2,2)` | `@layer utilities`, `(0,2,2)` |
| Which wins | the unlayered base — **hover dead** | the variant — hover works |

## 2. Tokens

| Token | Role | Dark | Light |
|---|---|---|---|
| `--theme-canvas` | App background, behind everything | `#0d0d0d` | `#f6f7f9` |
| `--theme-canvas-alt` | Slightly lighter canvas band | `#14161a` | `#eceef2` |
| `--theme-canvas-far` | Deepest canvas tier | `#17191d` | `#e5e8ee` |
| `--theme-canvas-deep` | Pure-white inset well | `#09090b` | `#ffffff` |
| `--theme-surface` | Floating panels, cards, sidebar | `#0a0a0c` | `#ffffff` |
| `--theme-panel` | Default panel fill | `#1e1e22` | `#ffffff` |
| `--theme-panel-2` | Raised panel (menus, popovers) | `#121216` | `#fbfbfc` |
| `--theme-panel-3` | Input / interactive panel | `#1e1e1e` | `#eef0f4` |
| `--theme-panel-4` | Tinted card background | `#141418` | `#f5f6f9` |
| `--theme-panel-5` | Overlapping gradient step | `#121215` | `#fafafb` |
| `--theme-elevated` | Overlay above panels | `#0d0d11` | `#ffffff` |
| `--theme-ink` | Primary body text | `#f4f4f5` | `#1c1d21` |
| `--theme-ink-strong` | Emphasised text | `#ffffff` | `#000000` |
| `--theme-ink-muted` | Secondary text | `#8c8f9c` | `#5d6270` |
| `--theme-ink-faint` | Tertiary text, placeholders | `#5e616e` | `#6a7080` |
| `--theme-ink-subtle` | Count badges, disabled labels | `#4a4d5a` | `#848a99` |
| `--theme-ink-ghost` | Dormant dots and fold chevrons — **decorative only, never text** | `#454854` | `#969cab` |
| `--theme-ink-inverse` | Ink on an `ink-strong` fill | `#0d0d0d` | `#ffffff` |
| `--theme-ink-on-accent` | Ink on a saturated fill (accent / danger) | `#ffffff` | `#ffffff` |
| `--theme-rule` | Default border | `#2a2a2a` | `#e0e3e9` |
| `--theme-rule-soft` | Subtle border | `rgb(255 255 255 / 0.10)` | `rgb(16 18 26 / 0.10)` |
| `--theme-rule-strong` | Emphasised border on a control | `#4a4d55` | `#848a99` |
| `--theme-accent` | Solid accent | `#4a6cf7` | `#3a56d0` |
| `--theme-accent-hover` | Accent hover step | `#6a8cf7` | `#2f4bc4` |
| `--theme-accent-ink` | Accent text | `#7a9bff` | `#3552c8` |
| `--theme-accent-soft` | Accent wash | `rgb(74 108 247 / 0.15)` | `rgb(59 91 219 / 0.12)` |
| `--theme-bubble-user` | User bubble fill | `#1e1e1e` | `#ebedf2` |
| `--theme-bubble-ai` | Assistant bubble fill | `#1e1e1e` | `#f4f5f8` |
| `--theme-bubble-rule` | Bubble border | `#2a2a2a` | `#dde1e8` |
| `--theme-bubble-ink` | Bubble text | `#dddddd` | `#1b1c20` |
| `--theme-code` | Code block background | `#111115` | `#f4f5f8` |
| `--theme-code-toolbar` | Code block header | `#18181c` | `#e8ebf0` |
| `--theme-code-rule` | Code block border | `#2a2a2a` | `#dde1e8` |
| `--theme-code-ink` | Code text | `#e8e8e8` | `#1f2024` |
| `--theme-code-ink-muted` | Muted code text | `#777777` | `#636978` |
| `--theme-code-chip` | Inline code chip | `#22232b` | `#e6e9ef` |
| `--theme-code-chip-hover` | Inline code chip hover | `#2c2d38` | `#d9dde6` |
| `--theme-overlay` | Top-level overlay | `rgb(20 20 23 / 0.97)` | `rgb(255 255 255 / 0.97)` |
| `--theme-shadow-soft` | `shadow-md` colour | `rgb(0 0 0 / 0.16)` | `rgb(16 18 26 / 0.08)` |
| `--theme-shadow-sm` | `shadow-lg` colour | `rgb(0 0 0 / 0.40)` | `rgb(16 18 26 / 0.14)` |
| `--theme-shadow` | `shadow-xl` colour | `rgb(0 0 0 / 0.55)` | `rgb(16 18 26 / 0.20)` |
| `--theme-shadow-lg` | `shadow-2xl` colour | `rgb(0 0 0 / 0.80)` | `rgb(16 18 26 / 0.26)` |
| `--theme-shadow-xl` | `shadow-2xl` colour | `rgb(0 0 0 / 0.90)` | `rgb(16 18 26 / 0.32)` |
| `--theme-shadow-2xl` | Heaviest shadow | `rgb(0 0 0 / 0.25)` | `rgb(16 18 26 / 0.10)` |
| `--theme-glow` | `shadow-glow` colour | `rgb(255 255 255 / 0.15)` | `rgb(16 18 26 / 0.10)` |
| `--theme-glow-strong` | `shadow-glow-strong` colour | `rgb(255 255 255 / 0.50)` | `rgb(16 18 26 / 0.18)` |
| `--theme-scrim` | Dialog scrim | `rgb(0 0 0 / 0.70)` | `rgb(28 30 38 / 0.45)` |
| `--theme-scrim-soft` | Light dialog scrim | `rgb(0 0 0 / 0.60)` | `rgb(28 30 38 / 0.32)` |
| `--theme-scrim-top` | Scrim gradient, top edge | `#09090b` | `#ffffff` |
| `--theme-scrim-top-alt` | Scrim gradient, top edge (alt) | `#14161a` | `#eceef2` |
| `--theme-scrim-bottom` | Scrim gradient, bottom edge | `#09090b` | `#ffffff` |
| `--theme-scrim-bottom-alt` | Scrim gradient, bottom edge (alt) | `#17191d` | `#e5e8ee` |
| `--theme-danger` | Solid danger | `#ff5c5c` | `#d92d20` |
| `--theme-danger-hover` | Danger hover step | `#ff4a4a` | `#b42318` |
| `--theme-danger-soft` | Danger card wash | `rgb(244 63 94 / 0.10)` | `rgb(217 45 32 / 0.06)` |
| `--theme-danger-rule` | Danger card hairline | `rgb(244 63 94 / 0.25)` | `rgb(180 35 24 / 0.85)` |
| `--theme-danger-soft-quiet` | Deeper danger wash, for destructive buttons | `rgb(136 19 55 / 0.40)` | `rgb(217 45 32 / 0.06)` |
| `--theme-danger-rule-quiet` | Deep maroon hairline, for destructive buttons | `rgb(159 18 57 / 0.45)` | `#a8201a` |
| `--theme-danger-glow` | Danger glow (shadow colour) | `rgb(239 68 68 / 0.60)` | `rgb(217 45 32 / 0.35)` |
| `--theme-success` | Solid success | `#34d399` | `#0d7049` |
| `--theme-success-soft` | Success wash | `rgb(52 211 153 / 0.10)` | `rgb(15 122 82 / 0.10)` |
| `--theme-success-rule` | Success border | `rgb(16 185 129 / 0.20)` | `rgb(15 122 82 / 0.85)` |
| `--theme-amber` | Solid amber | `#fbbf24` | `#985206` |
| `--theme-amber-soft` | Amber wash | `rgb(251 191 36 / 0.12)` | `rgb(163 91 6 / 0.12)` |
| `--theme-input` | Input field fill | `rgb(255 255 255 / 0.05)` | `rgb(16 18 26 / 0.04)` |
| `--theme-input-rule` | Idle input border | `rgb(255 255 255 / 0.12)` | `rgb(16 18 26 / 0.14)` |
| `--theme-input-ink` | Text typed into an input | `#ffffff` | `#101114` |
| `--theme-placeholder` | Input placeholder | `#787a85` | `#707683` |
| `--theme-tip-bg` | Tooltip background | `rgb(20 20 23 / 0.97)` | `rgb(255 255 255 / 0.98)` |
| `--theme-tip-ink` | Tooltip text | `#f4f4f5` | `#1c1d21` |
| `--theme-tip-rule` | Tooltip border | `rgb(255 255 255 / 0.13)` | `rgb(16 18 26 / 0.12)` |
| `--theme-dot` | Typing-indicator dot | `rgb(255 255 255 / 0.90)` | `rgb(16 18 26 / 0.85)` |
| `--theme-dot-soft` | Typing-indicator dot, thought mode | `rgb(255 255 255 / 0.75)` | `rgb(16 18 26 / 0.70)` |
| `--theme-dot-dim` | Dimmed typing-indicator text | `rgb(255 255 255 / 0.48)` | `rgb(16 18 26 / 0.66)` |
| `--theme-sweep-dim` | Typing-label gradient floor | `rgb(255 255 255 / 0.20)` | `rgb(16 18 26 / 0.20)` |
| `--theme-sweep` | Typing-label gradient peak | `rgb(255 255 255 / 1)` | `rgb(16 18 26 / 1)` |
| `--theme-thought-ink` | Thought-block text | `#888888` | `#5a5f6b` |
| `--theme-diagram-node` | Mermaid primary node fill | `#1a1a1e` | `#ffffff` |
| `--theme-diagram-line` | Mermaid edge / arrow | `#6b7280` | `#828895` |
| `--theme-diagram-cluster` | Mermaid cluster fill | `rgb(255 255 255 / 0.03)` | `rgb(16 18 26 / 0.035)` |
| `--theme-diagram-cluster-line` | Mermaid cluster border | `rgb(255 255 255 / 0.08)` | `rgb(16 18 26 / 0.10)` |
| `--theme-ink-soft` | `#cccccc`-weight body text — between `ink` and `ink-muted` | `#cccccc` | `#3f434d` |
| `--theme-ink-strong-hover` | Hover step of a `bg-white`-style button | `rgb(255 255 255 / 0.90)` | `rgb(16 18 26 / 0.10)` |
| `--theme-danger-ink` | Danger text on a danger wash | `#fda4af` | `#a8201a` |
| `--theme-amber-hover` | Hover ink of an amber label | `#fccb50` | `#824904` |
| `--theme-input-focus` | Focused input border | `rgb(255 255 255 / 0.30)` | `rgb(16 18 26 / 0.55)` |
| `--theme-shadow-xs` | `shadow-sm` colour | `rgb(0 0 0 / 0.10)` | `rgb(16 18 26 / 0.12)` |
| `--theme-code-chip-ink` | Inline code chip text | `#a8d8ff` | `#075985` |
| `--theme-table-head` | Markdown table header surface | `#1a1a1a` | `#eef0f4` |
| `--theme-stroke-ink` | SVG hairline stroke | `rgb(255 255 255 / 0.60)` | `rgb(16 18 26 / 0.55)` |
| `--theme-tint-wash` | Landing gradient, outer red step | `rgb(127 29 29 / 0.10)` | `rgb(217 45 32 / 0.08)` |
| `--theme-tint-wash-strong` | Landing glow, inner red step | `rgb(239 68 68 / 0.10)` | `rgb(217 45 32 / 0.12)` |
| `--theme-selection-soft` | ~30% selection wash | `rgb(239 68 68 / 0.30)` | `rgb(217 45 32 / 0.22)` |
| `--theme-selection-soft-alt` | ~30% selection wash, temporary mode | `rgb(148 163 184 / 0.30)` | `rgb(71 85 105 / 0.25)` |
| `--theme-sky` | The sky hue | `#38bdf8` | `#0284c7` |
| `--theme-sky-ink` | Sky text on a sky wash | `rgb(186 230 253 / 0.90)` | `rgb(3 105 161 / 0.95)` |
| `--theme-sky-ink-strong` | Emphasised sky text on a sky wash | `#e0f2fe` | `#0c4a6e` |
| `--theme-sky-fill` | Sky banner wash | `rgb(8 47 73 / 0.20)` | `rgb(224 242 254 / 0.70)` |
| `--theme-sky-soft` | Sky button fill | `rgb(56 189 248 / 0.15)` | `rgb(2 132 199 / 0.12)` |
| `--theme-sky-soft-hover` | Sky button hover fill | `rgb(56 189 248 / 0.25)` | `rgb(2 132 199 / 0.20)` |
| `--theme-sky-rule` | Sky banner border | `rgb(56 189 248 / 0.15)` | `rgb(2 132 199 / 0.30)` |
| `--theme-sky-rule-strong` | Sky button border | `rgb(125 211 252 / 0.40)` | `rgb(2 132 199 / 0.45)` |
| `--theme-success-deep` | Free-tier banner fill **and** its `shadow-lg` colour — a dark green panel, not a wash | `rgb(6 78 59 / 0.20)` | `rgb(220 252 231 / 0.70)` |
| `--theme-success-deep-rule` | That banner's border | `rgb(16 185 129 / 0.20)` | `rgb(6 95 70 / 0.75)` |
| `--theme-success-deep-ink` | Body text on the deep success wash | `rgb(167 243 208 / 0.90)` | `#065f46` |
| `--theme-success-deep-ink-strong` | Emphasised text on the deep success wash | `#d1fae5` | `#064e3b` |
| `--theme-success-deep-icon` | The check glyph on the deep success wash | `#6ee7b7` | `#047857` |
| `--theme-danger-deep` | Error-banner fill — a dark red panel, not a wash | `rgb(127 29 29 / 0.30)` | `rgb(254 226 226 / 0.70)` |
| `--theme-danger-deep-rule` | Error-banner border | `rgb(127 29 29 / 0.50)` | `rgb(153 27 27 / 0.85)` |
| `--theme-danger-deep-ink` | Error-banner text and glyph | `#f87171` | `#991b1b` |
| `--theme-shadow-banner` | `shadow-lg` colour of a full-width status banner. No `t-*` class — read it as `shadow-[color:var(--theme-shadow-banner)]` | `rgb(0 0 0 / 0.20)` | `rgb(16 18 26 / 0.12)` |
| `--theme-badge-fill` | Floating pill badge fill — deliberately blue-cast | `rgb(30 41 59 / 0.80)` | `rgb(226 232 240 / 0.90)` |
| `--theme-badge-rule` | Floating pill badge border | `rgb(51 65 85 / 0.60)` | `rgb(71 85 105 / 0.80)` |
| `--theme-badge-ink` | Floating pill badge text and glyph | `#cbd5e1` | `#334155` |
| `--theme-rail-active` | The active jump-to-message bar | `#ef4444` | `#dc2626` |
| `--theme-rail-mark` | Inactive bar in the expanded navigator list | `#737373` | `#737373` |
| `--theme-rail-mark-soft` | Inactive bar in the collapsed rail | `rgb(115 115 115 / 0.70)` | `rgb(87 87 87 / 0.70)` |
| `--theme-rail-mark-hover` | Collapsed-bar hover. No `t-*` class — `hover:bg-[var(--theme-rail-mark-hover)]` | `#d4d4d4` | `#525252` |
| `--theme-rail-muted` | Inactive row label, and that same row's bar on `group-hover` | `#a3a3a3` | `#525252` |
| `--theme-rail-muted-hover` | Inactive row label on `group-hover`. No `t-*` class — `group-hover:text-[var(--theme-rail-muted-hover)]` | `#e5e5e5` | `#171717` |
| `--theme-rail-chip` | The `1.2.3` count-chip fill | `#404040` | `#e5e5e5` |
| `--theme-ink-dim` | Pure-grey dimmed text — between `ink-soft` and `ink-muted` | `#aaaaaa` | `#5d6270` |
| `--theme-ink-note` | Pure-grey annotation text (thought-block prose) | `#999999` | `#5f6470` |
| `--theme-ink-quiet` | Pure-grey quiet text (blockquotes, thought header) | `#888888` | `#666b76` |
| `--theme-ink-trace` | Pure-grey trace chrome (hover-action row, branch counter) | `#666666` | `#6a7080` |
| `--theme-ink-cool` | Cool-tinted light grey — the raw-diagram source label | `#c1c5d0` | `#5b6070` |
| `--theme-ink-faint-soft` | One step above `ink-faint` — the composer disclaimer | `#6e717c` | `#585d69` |

## 3. Classes

### Theme switching

| Class | Paints | Replaces |
|---|---|---|
| `t-theme` | `transition-property` → `color, background-color, border-color, box-shadow, fill, stroke` | — (new/structural). **Currently unused**: its last consumer was removed, and the cross-fade now runs on `html[data-theme][data-theme-motion]` instead. Kept as extension surface for future themed surfaces — do not read it as live. |

### Canvas & surfaces

| Class | Paints | Replaces |
|---|---|---|
| `t-canvas` | `background-color` → `var(--theme-canvas)` | `bg-` `[#0d0d0d]` |
| `t-canvas-alt` | `background-color` → `var(--theme-canvas-alt)` | `bg-` `[#14161a]` |
| `t-canvas-far` | `background-color` → `var(--theme-canvas-far)` | `bg-` `[#17191d]` |
| `t-canvas-deep` | `background-color` → `var(--theme-canvas-deep)` | `bg-` `[#09090b]` |
| `t-surface` | `background-color` → `var(--theme-surface)` | `bg-` `[#0a0a0c]` |
| `t-surface-glass` | `background-color` → `color-mix(in srgb, var(--theme-surface) 95%, transparent)` | `bg-` `[#0a0a0c]` `/95` |
| `t-surface-glass-90` | `background-color` → `color-mix(in srgb, var(--theme-surface) 90%, transparent)` | `bg-` `[#0a0a0c]` `/90` |
| `t-panel` | `background-color` → `var(--theme-panel)` | `bg-` `[#1e1e1e]` |
| `t-panel-glass` | `background-color` → `color-mix(in srgb, var(--theme-panel) 95%, transparent)` | `bg-` `[#1e1e1e]` `/95` |
| `t-panel-2` | `background-color` → `var(--theme-panel-2)` | `bg-` `[#232326]` |
| `t-panel-2-glass` | `background-color` → `color-mix(in srgb, var(--theme-panel-2) 95%, transparent)` | `bg-` `[#232326]` `/95` |
| `t-panel-3` | `background-color` → `var(--theme-panel-3)` | `bg-` `[#1e1e1e]` |
| `t-panel-3-glass` | `background-color` → `color-mix(in srgb, var(--theme-panel-3) 95%, transparent)` | `bg-` `[#1e1e1e]` `/95` |
| `t-panel-3-glass-80` | `background-color` → `color-mix(in srgb, var(--theme-panel-3) 80%, transparent)` | `bg-slate-800/80` |
| `t-panel-4` | `background-color` → `var(--theme-panel-4)` | `bg-` `[#26262a]` |
| `t-panel-4-glass-30` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 30%, transparent)` | `bg-` `[#26262a]` `/30` |
| `t-panel-4-glass-40` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 40%, transparent)` | `bg-` `[#26262a]` `/40` |
| `t-panel-4-glass-50` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 50%, transparent)` | `bg-` `[#26262a]` `/50` |
| `t-panel-4-glass-60` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 60%, transparent)` | `bg-` `[#26262a]` `/60` |
| `t-panel-4-glass-70` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 70%, transparent)` | `bg-` `[#26262a]` `/70` |
| `t-panel-4-glass-80` | `background-color` → `color-mix(in srgb, var(--theme-panel-4) 80%, transparent)` | `bg-` `[#26262a]` `/80` |
| `t-panel-5` | `background-color` → `var(--theme-panel-5)` | `bg-` `[#2a2a2f]` |
| `t-panel-5-glass-80` | `background-color` → `color-mix(in srgb, var(--theme-panel-5) 80%, transparent)` | `bg-` `[#2a2a2f]` `/80` |
| `t-elevated` | `background-color` → `var(--theme-elevated)` | `bg-` `[#2a2a2f]` |
| `t-elevated-glass` | `background-color` → `color-mix(in srgb, var(--theme-elevated) 95%, transparent)` | `bg-` `[#2a2a2f]` `/95` |
| `t-transparent` | `background-color` → `transparent` | — (new/structural) |
| `t-overlay` | `background-color` → `var(--theme-overlay)` | `bg-` `[#0a0a0c]` `/97` |
| `t-scrim` | `background-color` → `var(--theme-scrim)` | `bg-black/70` |
| `t-scrim-soft` | `background-color` → `var(--theme-scrim-soft)` | `bg-black/60` |
| `t-input` | `background-color` → `var(--theme-input)` | `bg-white/[0.05]` |

### Text

| Class | Paints | Replaces |
|---|---|---|
| `t-ink` | `text` → `var(--theme-ink)` | `text-white` |
| `t-ink-strong` | `text` → `var(--theme-ink-strong)` | `text-white` |
| `t-ink-soft` | `text` → `var(--theme-ink-soft)` | `text-` `[#ccc]` |
| `t-ink-muted` | `text` → `var(--theme-ink-muted)` | `text-` `[#8c8f9c]` |
| `t-ink-faint` | `text` → `var(--theme-ink-faint)` | `text-` `[#5e616e]` |
| `t-ink-subtle` | `text` → `var(--theme-ink-subtle)` | `text-` `[#4a4d5a]` |
| `t-ink-ghost` | `text` → `var(--theme-ink-ghost)` | `text-` `[#454854]` |
| `t-ink-inverse` | `text` → `var(--theme-ink-inverse)` | `text-black` |
| `t-ink-on-accent` | `text` → `var(--theme-ink-on-accent)` | `text-white` |
| `t-bubble-ink` | `text` → `var(--theme-bubble-ink)` | `text-` `[#ccc]` |
| `t-thought-ink` | `text` → `var(--theme-thought-ink)` | `text-` `[#999]` |
| `t-input-ink` | `text` → `var(--theme-input-ink)` | `text-white` |
| `t-placeholder` | `text` → `var(--theme-placeholder)` (self) | `placeholder-` `[#5e616e]` |
| `t-code-ink` | `text` → `var(--theme-code-ink)` | `text-` `[#e8e8e8]` |
| `t-code-ink-muted` | `text` → `var(--theme-code-ink-muted)` | `text-` `[#777]` |
| `t-code-chip-ink` | `text` → `var(--theme-code-chip-ink)` | `text-` `[#a8d8ff]` |
| `t-accent` | `text` → `var(--theme-accent)` | `text-` `[#4a6cf7]` |
| `t-accent-ink` | `text` → `var(--theme-accent-ink)` | `text-` `[#7a9bff]` |
| `t-danger` | `text` → `var(--theme-danger)` | `text-rose-400` |
| `t-danger-ink` | `text` → `var(--theme-danger-ink)` | `text-rose-300` |
| `t-success` | `text` → `var(--theme-success)` | `text-emerald-400` |
| `t-amber` | `text` → `var(--theme-amber)` | `text-amber-400` / `text-amber-300` |
| `t-amber-hover` | `text` → `var(--theme-amber-hover)` | `hover:text-[color-mix(in_srgb,var(--theme-amber)_80%,var(--theme-ink-strong))]` |
| `t-sky-ink` | `text` → `var(--theme-sky-ink)` | `text-sky-200/90` |
| `t-sky-ink-strong` | `text` → `var(--theme-sky-ink-strong)` | `text-sky-100` |
| `t-ink-dim` | `text` → `var(--ink-dim)` | `text-` `[#aaa]` |
| `t-ink-note` | `text` → `var(--ink-note)` | `text-` `[#999]` |
| `t-ink-quiet` | `text` → `var(--ink-quiet)` | `text-` `[#888]` |
| `t-ink-trace` | `text` → `var(--ink-trace)` | `text-` `[#666]` |
| `t-ink-cool` | `text` → `var(--ink-cool)` | `text-` `[#c1c5d0]` |
| `t-ink-faint-soft` | `text` → `var(--ink-faint-soft)` | `text-` `[#6e717c]` |
| `t-success-deep-ink` | `text` → `var(--success-deep-ink)` | `text-emerald-200/90` |
| `t-success-deep-ink-strong` | `text` → `var(--success-deep-ink-strong)` | `text-emerald-100` |
| `t-success-deep-icon` | `text` → `var(--success-deep-icon)` | `text-emerald-300` |
| `t-danger-deep-ink` | `text` → `var(--danger-deep-ink)` | `text-red-400` |
| `t-badge-ink` | `text` → `var(--badge-ink)` | `text-slate-300` |
| `t-rail-muted` | `text` → `var(--rail-muted)` | `text-neutral-400` / `group-hover:bg-neutral-400` |
| `t-sky` | `text` → `var(--theme-sky)` | `text-sky-400` |

### Accent fills

| Class | Paints | Replaces |
|---|---|---|
| `t-accent-fill` | `background-color` → `var(--theme-accent)` | `bg-` `[#4a6cf7]` |
| `t-accent-soft` | `background-color` → `var(--theme-accent-soft)` | `bg-` `[#4a6cf7]` `/15` |
| `t-accent-soft-hover` | `background-color` → `color-mix(in srgb, var(--theme-accent) 24%, transparent)` | `bg-` `[#4a6cf7]` `/24` |
| `t-success-fill` | `background-color` → `var(--theme-success)` | `bg-emerald-500/10` |
| `t-success-soft` | `background-color` → `var(--theme-success-soft)` | `bg-emerald-500/10` |
| `t-danger-fill` | `background-color` → `var(--theme-danger)` | `bg-` `[#ff5c5c]` |
| `t-danger-soft` | `background-color` → `var(--theme-danger-soft)` | `bg-rose-500/10` |
| `t-danger-soft-quiet` | `background-color` → `var(--theme-danger-soft-quiet)` | `bg-rose-950/40` |
| `t-danger-glow-fill` | `background-color` → `var(--theme-danger-glow)` | `bg-rose-950/30` |
| `t-success-deep` | `background-color` → `var(--success-deep)` | `bg-emerald-950/20` + its `shadow-lg` colour |
| `t-danger-deep` | `background-color` → `var(--danger-deep)` | `bg-red-950/30` |
| `t-badge` | `background-color` → `var(--badge-fill)` | `bg-slate-800/80` |
| `t-rail-active` | `background-color` → `var(--rail-active)` | `bg-red-500` |
| `t-rail-mark` | `background-color` → `var(--rail-mark)` | `bg-neutral-600` |
| `t-rail-mark-soft` | `background-color` → `var(--rail-mark-soft)` | `bg-neutral-600/70` |
| `t-rail-chip` | `background-color` → `var(--rail-chip)` | `bg-neutral-800` |
| `t-amber-fill` | `background-color` → `var(--theme-amber)` | `bg-amber-500/15` |
| `t-amber-soft` | `background-color` → `var(--theme-amber-soft)` | `bg-amber-500/10` |
| `t-amber-soft-15` | `background-color` → `color-mix(in srgb, var(--theme-amber) 15%, transparent)` | `bg-amber-500/15` |
| `t-ink-inverse-fill` | `background-color` → `var(--theme-ink-inverse)` | `bg-transparent` + inverse ink |
| `t-ink-strong-fill` | `background-color` → `var(--theme-ink-strong)` | `bg-white` |
| `t-sky-fill` | `background-color` → `var(--theme-sky-fill)` | `bg-sky-950/20` |
| `t-sky-soft` | `background-color` → `var(--theme-sky-soft)` | `bg-sky-400/15` |
| `t-tint-wash-strong` | `background-color` → `var(--theme-tint-wash-strong)` | `bg-red-500/10` |
| `t-code-chip` | `background-color` → `var(--theme-code-chip)` | `bg-` `[#2a2a2a]` |
| `t-code-chip-hover` | `background-color` → `var(--theme-code-chip-hover)` | `bg-` `[#2c2d38]` |
| `t-bubble-user` | `background-color` → `var(--theme-bubble-user)` | `bg-` `[#1e1e1e]` |
| `t-bubble-ai` | `background-color` → `var(--theme-bubble-ai)` | `bg-` `[#18181c]` |
| `t-code` | `background-color` → `var(--theme-code)` | `bg-` `[#111115]` |
| `t-code-toolbar` | `background-color` → `var(--theme-code-toolbar)` | `bg-` `[#18181c]` |
| `t-tip` | `background-color` → `var(--theme-tip-bg)` | `bg-` `[#1c1c1c]` |

### Hover & active

| Class | Paints | Replaces |
|---|---|---|
| `t-accent-hover` | `background-color` → `var(--theme-accent-hover)` | `bg-` `[#4a6cf7]` |
| `t-danger-hover` | `background-color` → `var(--theme-danger-hover)` | `bg-` `[#ff4a4a]` |
| `t-active` | `background-color` → `color-mix(in srgb, var(--theme-ink) 16%, transparent)` | — (new/structural) |

### Borders

| Class | Paints | Replaces |
|---|---|---|
| `t-rule` | `border` → `var(--theme-rule)` | `border-` `[#2a2a2a]` |
| `t-rule-soft` | `border` → `var(--theme-rule-soft)` | `border-white/10` |
| `t-rule-strong` | `border` → `var(--theme-rule-strong)` | `border-` `[#3a3a3a]` |
| `t-code-rule` | `border` → `var(--theme-code-rule)` | `border-` `[#2a2a2a]` |
| `t-bubble-rule` | `border` → `var(--theme-bubble-rule)` | `border-` `[#2a2a2a]` |
| `t-input-rule` | `border` → `var(--theme-input-rule)` | `border-white/[0.12]` |
| `t-tip-rule` | `border` → `var(--theme-tip-rule)` | `border-white/10` |
| `t-accent-rule` | `border` → `var(--theme-accent)` | `border-l-` `[#4a6cf7]` |
| `t-danger-rule` | `border` → `var(--theme-danger-rule)` | `border-rose-500/20` |
| `t-danger-rule-quiet` | `border` → `var(--theme-danger-rule-quiet)` | `border-rose-800/50` |
| `t-success-rule` | `border` → `var(--theme-success-rule)` | `border-emerald-500/20` |
| `t-sky-rule` | `border` → `var(--theme-sky-rule)` | `border-sky-400/15` |
| `t-sky-rule-strong` | `border` → `var(--theme-sky-rule-strong)` | `border-sky-300/40` |
| `t-success-deep-rule` | `border` → `var(--success-deep-rule)` | `border-emerald-500/20` |
| `t-danger-deep-rule` | `border` → `var(--danger-deep-rule)` | `border-red-900/50` |
| `t-badge-rule` | `border` → `var(--badge-rule)` | `border-slate-700/60` |
| `t-diagram-cluster-line` | `border` → `var(--theme-diagram-cluster-line)` | — (new/structural) |

### Diagram & table

| Class | Paints | Replaces |
|---|---|---|
| `t-diagram-node` | `background-color` → `var(--theme-diagram-node)` | `bg-` `[#1a2744]` |
| `t-diagram-cluster` | `background-color` → `var(--theme-diagram-cluster)` | — (new/structural) |
| `t-table-head` | `background-color` → `var(--theme-table-head)` | `bg-` `[#1a1a1a]` |
| `t-stroke-ink` | `stroke` → `var(--theme-stroke-ink)` | `stroke="rgba(255,255,255,0.6)"` |
| `t-diagram-line-stroke` | `stroke` → `var(--theme-diagram-line)` | — (new/structural) |

### Alpha ramps

| Class | Paints | Replaces |
|---|---|---|
| `t-fill-03` | `background-color` → `color-mix(in srgb, var(--theme-ink) 3%, transparent)` | `bg-white/[0.03]` |
| `t-fill-04` | `background-color` → `color-mix(in srgb, var(--theme-ink) 4%, transparent)` | `bg-white/[0.04]` |
| `t-fill-045` | `background-color` → `color-mix(in srgb, var(--theme-ink) 4.5%, transparent)` | `bg-white/[0.045]` |
| `t-fill-05` | `background-color` → `color-mix(in srgb, var(--theme-ink) 5%, transparent)` | `bg-white/5` |
| `t-fill-08` | `background-color` → `color-mix(in srgb, var(--theme-ink) 8%, transparent)` | `bg-white/[0.08]` |
| `t-fill-10` | `background-color` → `color-mix(in srgb, var(--theme-ink) 10%, transparent)` | `bg-white/10` |
| `t-fill-15` | `background-color` → `color-mix(in srgb, var(--theme-ink) 15%, transparent)` | `bg-white/15` |
| `t-fill-20` | `background-color` → `color-mix(in srgb, var(--theme-ink) 20%, transparent)` | `bg-white/20` |
| `t-fill-25` | `background-color` → `color-mix(in srgb, var(--theme-ink) 25%, transparent)` | `bg-white/25` |
| `t-fill-30` | `background-color` → `color-mix(in srgb, var(--theme-ink) 30%, transparent)` | `bg-white/30` |
| `t-fill-40` | `background-color` → `color-mix(in srgb, var(--theme-ink) 40%, transparent)` | `bg-white/40` |
| `t-fill-60` | `background-color` → `color-mix(in srgb, var(--theme-ink) 60%, transparent)` | `bg-white/60` |
| `t-line-05` | `border` → `color-mix(in srgb, var(--theme-ink) 5%, transparent)` | `border-white/5` |
| `t-line-08` | `border` → `color-mix(in srgb, var(--theme-ink) 8%, transparent)` | `border-white/[0.08]` |
| `t-line-10` | `border` → `color-mix(in srgb, var(--theme-ink) 10%, transparent)` | `border-white/10` |
| `t-line-15` | `border` → `color-mix(in srgb, var(--theme-ink) 15%, transparent)` | `border-white/15` |
| `t-line-20` | `border` → `color-mix(in srgb, var(--theme-ink) 20%, transparent)` | `border-white/20` |
| `t-line-25` | `border` → `color-mix(in srgb, var(--theme-ink) 25%, transparent)` | `border-white/25` |
| `t-line-30` | `border` → `color-mix(in srgb, var(--theme-ink) 30%, transparent)` | `border-white/30` |
| `t-line-40` | `border` → `color-mix(in srgb, var(--theme-ink) 40%, transparent)` | `border-white/40` |
| `t-line-60` | `border` → `color-mix(in srgb, var(--theme-ink) 60%, transparent)` | `border-white/60` |
| `t-ink-30` | `text` → `color-mix(in srgb, var(--theme-ink) 30%, transparent)` | `text-white/30` |
| `t-ink-50` | `text` → `color-mix(in srgb, var(--theme-ink) 50%, transparent)` | `text-white/50` |
| `t-ink-60` | `text` → `color-mix(in srgb, var(--theme-ink) 60%, transparent)` | `text-white/60` |
| `t-ink-70` | `text` → `color-mix(in srgb, var(--theme-ink) 70%, transparent)` | `text-white/70` |
| `t-ink-90` | `text` → `color-mix(in srgb, var(--theme-ink) 90%, transparent)` | `text-white/90` |
| `t-ink-strong-70` | `text` → `color-mix(in srgb, var(--theme-ink-strong) 70%, transparent)` | `text-white/70` |
| `t-ink-strong-90` | `text` → `color-mix(in srgb, var(--theme-ink-strong) 90%, transparent)` | `text-white/90` |

### Shadows & glow

| Class | Paints | Replaces |
|---|---|---|
| `t-shadow-xs` | `shadow` → `0 1px 3px 0 var(--theme-shadow-xs), 0 1px 2px -1px var(--theme-shadow-xs)` | `shadow-sm` |
| `t-shadow-soft` | `shadow` → `0 4px 18px var(--theme-shadow-soft)` | `shadow-md` colour |
| `t-shadow-sm` | `shadow` → `0 12px 30px var(--theme-shadow-sm)` | `shadow-lg` colour |
| `t-shadow` | `shadow` → `0 12px 40px var(--theme-shadow)` | `shadow-xl` colour |
| `t-shadow-lg` | `shadow` → `0 20px 60px var(--theme-shadow-lg)` | `shadow-2xl` colour |
| `t-shadow-xl` | `shadow` → `0 24px 80px var(--theme-shadow-xl)` | `shadow-2xl` colour |
| `t-shadow-2xl` | `shadow` → `0 25px 50px -12px var(--theme-shadow-2xl)` | Heaviest shadow |
| `t-shadow-none` | `shadow` → `none` | — (new/structural) |
| `t-shadow-danger-glow` | `shadow` → `0 0 8px var(--theme-danger-glow)` | `shadow-[0_0_8px_rgba(239,68,68,0.6)]` |
| `t-glow` | `shadow` → `0 2px 12px var(--theme-glow)` | `shadow-glow` |
| `t-glow-strong` | `shadow` → `0 0 10px var(--theme-glow-strong)` | `shadow-glow-strong` |

### Gradients

| Class | Paints | Replaces |
|---|---|---|
| `t-fade-top` | `gradient` → `linear-gradient( to bottom, var(--theme-surface) 0%, color-mix(in srgb, var(--theme-surface) 80%, transparent) 50%, transparent 100% )` | `from-` `#0a0a0c` and `via-` `#0a0a0c` `/80` |
| `t-fade-bottom` | `gradient` → `linear-gradient( to top, var(--theme-surface) 0%, color-mix(in srgb, var(--theme-surface) 80%, transparent) 50%, transparent 100% )` | `from-` `#0a0a0c` and `via-` `#0a0a0c` `/80` |
| `t-grad-top` | `gradient` → `linear-gradient( to bottom, var(--theme-scrim-top) 0%, color-mix(in srgb, var(--theme-scrim-top) 80%, transparent) 50%, transparent 100% )` | — (new/structural) |
| `t-grad-top-alt` | `gradient` → `linear-gradient( to bottom, var(--theme-scrim-top-alt) 0%, color-mix(in srgb, var(--theme-scrim-top-alt) 80%, transparent) 50%, transparent 100% )` | — (new/structural) |
| `t-grad-bottom` | `gradient` → `linear-gradient( to top, var(--theme-scrim-bottom) 0%, color-mix(in srgb, var(--theme-scrim-bottom) 95%, transparent) 50%, transparent 100% )` | — (new/structural) |
| `t-grad-bottom-alt` | `gradient` → `linear-gradient( to top, var(--theme-scrim-bottom-alt) 0%, color-mix(in srgb, var(--theme-scrim-bottom-alt) 95%, transparent) 50%, transparent 100% )` | — (new/structural) |
| `t-grad-accent` | `gradient` → `linear-gradient( to bottom, color-mix(in srgb, var(--theme-accent) 18%, transparent) 0%, transparent 100% )` | — (new/structural) |
| `t-grad-left` | `gradient` → `linear-gradient(to right, var(--theme-panel-4) 0%, transparent 100%)` | — (new/structural) |
| `t-grad-right` | `gradient` → `linear-gradient(to left, var(--theme-panel-4) 0%, transparent 100%)` | — (new/structural) |

### Ring / caret / selection

| Class | Paints | Replaces |
|---|---|---|
| `t-ring` | `--tw-ring-color` → `var(--theme-accent)` | `ring-accent-500` |
| `t-caret` | `caret-color` → `var(--theme-accent)` | `caret-` `[#4a6cf7]` |
| `t-selection` | `background-color` → `var(--theme-accent)` (self) | `selection:bg-` `[#4a6cf7]` |
| `t-selection-soft` | `background-color` → `var(--theme-selection-soft)` (self) | `selection:bg-red-500/30` |
| `t-selection-soft-alt` | `background-color` → `var(--theme-selection-soft-alt)` (self) | `selection:bg-slate-400/30` |

### Swatch previews

| Class | Paints | Replaces |
|---|---|---|
| `t-preview` | `background-color` → `var(--preview-canvas)` | — (new/structural) |
| `t-preview__rail` | `background-color` → `var(--preview-surface)` | — (new/structural) |
| `t-preview__bubble` | `background-color` → `var(--preview-bubble)` | — (new/structural) |
| `t-preview__bubble--ai` | `top` → `52%` | — (new/structural) |
| `t-preview__code` | `background-color` → `var(--preview-code)` | — (new/structural) |
| `t-preview__accent` | `background-color` → `var(--preview-accent)` | — (new/structural) |
| `t-preview__ink` | `background-color` → `var(--preview-ink)` | — (new/structural) |
| `t-preview__muted` | `background-color` → `var(--preview-muted)` | — (new/structural) |

## 4. How to add a new theme

1. Add an entry to `THEMES` in `lib/theme.ts`:

   ```ts
   {
     id: "<id>",
     label: "<Label>",
     scheme: "dark",
     swatch: { canvas, surface, panel, bubble, code, ink, muted, accent, rule },
     tokens: { "--theme-canvas": "#000000" /* …every token you want to change… */ },
   }
   ```

2. **Nothing else changes.** There is no `[data-theme="<id>"]` block to add:
   `applyTheme()` in `lib/theme.ts` writes the `tokens` map onto `<html>` as
   inline custom properties, and the pre-paint script in `app/layout.tsx` does
   the same before first paint, so the theme applies without a flash.
   `components/theme-switcher.tsx` renders `THEMES` rather than a hard-coded
   list, so the new row appears on its own.

   Keys may omit the `--theme-` prefix (`accent: "#fc0"` works). Any token a
   theme does not declare falls back to its `@property` `initial-value` in
   `app/globals.css` — that is the default dark palette and the no-JS baseline.

## 5. Light-palette contrast

`--theme-*` light values are tuned so that every text token clears **4.5:1**
against the surface it is actually painted on, and every load-bearing non-text
colour clears **3:1**. Purely decorative 1px hairlines and surface fills are
exempt (WCAG 1.4.11 excludes decoration and any border that is not the sole means
of identifying a component — every control here also carries a text label).

Two ink steps are deliberately *not* text and must not be used for it:

- `--theme-ink-subtle` — count badges and disabled labels. ≥3:1, below 4.5.
- `--theme-ink-ghost` — dormant thread dots and the fold chevron. **Decorative
  only.** Use `--theme-ink-subtle` if a glyph has to be read.

`--theme-ink-inverse` is painted on the `--theme-ink-strong` fill, and
`--theme-ink-strong` is itself a fill; neither is expected to contrast with the
light `--theme-surface`.

### The deep-wash banner family

`--theme-danger-soft` / `--theme-danger-rule` / `--theme-danger-ink` and
`--theme-success-soft` / `--theme-success-rule` are the **light** washes: a pale
tint of a saturated hue plus a hairline that carries the contrast, for pills and
inline notices. The two full-width status
banners need the opposite — a *dark* `red-950` / `emerald-950` panel with a
saturated border — so they read `success-deep*` / `danger-deep*` instead. The
two families are never interchangeable; do not repoint one onto the other.

In light mode a dark wash has to become a *pale* wash, and the text on it has to
be re-derived rather than inverted. Measured, against each wash composited over
`--theme-canvas`:

| | light fill (composited) | worst measured ratio |
|---|---|---|
| `--theme-success-deep` | `#e4fbec` | ink **7.06:1**, emphasis **8.94:1**, icon **5.04:1**, border **3.99:1** |
| `--theme-danger-deep` | `#fce8e9` | ink **7.07:1**, border **5.37:1** |

### The card-wash family

`--theme-danger-soft` / `--theme-danger-rule` (and the deeper
`--theme-danger-soft-quiet` / `--theme-danger-rule-quiet` pair) exist because the
pre-migration code used **two different** danger treatments, and collapsing them
onto one value was a visible dark-mode regression. `-quiet` is the destructive
*button* treatment — a deep `rose-950` wash with a `rose-800` hairline. It is
deliberately **not** interchangeable with the `danger-deep*` banner family above,
which is a full-width status panel.

Dark values were recovered from the exact classes each site used before
theming: `bg-rose-500/10` + `border-rose-500/20|30` for the card family,
`bg-rose-950/40` + `border-rose-800/50|40` for the quiet family. Within a family
the original alpha varied by one step (`.20` vs `.30`, `.50` vs `.40`); each token
takes the midpoint, which holds every site to within **ΔE 4.4** of its original
composite and cuts the mean error from **10.6** to **3.0**. No site is off by more
than **ΔE 14**, and that one is a deliberate consolidation (see below).

Measured in light mode, against each wash composited over the real surface behind
it — `--theme-canvas-deep` `#ffffff`, `--theme-panel-4` `#f5f6f9`, and the
`-glass-50/60/70/80` steps of it:

| | light wash | hairline vs its own wash | text on the wash |
|---|---|---|---|
| `--theme-danger-soft` / `-rule` | `#fdf2f2`…`#f3e8ea` | **4.35:1** … **4.67:1** | `--theme-danger-ink` **6.07:1** … **6.55:1** |
| `--theme-danger-soft-quiet` / `-rule-quiet` | `#fdf2f2`…`#f3e8ea` | **5.49:1** … **5.92:1** | `--theme-danger-ink` **6.07:1** … **6.55:1** |
| `--theme-success-soft` / `-rule` | `#e7f2ee` | **3.46:1** … **3.60:1** | `--theme-success` **5.07:1** … **5.33:1** |

Every hairline clears **3:1** and every text pairing clears **4.5:1**.

One deliberate consolidation: `--theme-danger-soft` is a single token at the
`0.10` the original used at three of its four sites. The fourth
(`paid-tier-dialog.tsx:404`, "Delete Code") used `0.04` — a bare outline card with
almost no fill. It now renders the same faint fill as its three siblings, which
moves that one card from `#120c12` to `#210e13` (ΔE 14.2, ΔRGB 15/2/1). That is the
price of not carrying a fourth wash token for a single card, and it is noted here
rather than hidden.

**Known shortfall.** `--theme-danger` is `#d92d20` in light, which is 4.86:1 on
white. Any red tint under it eats into that, so `t-danger` text on a danger wash
measures **4.03:1** … **4.35:1** — just under the 4.5:1 text bar. This is a
property of the light `--theme-danger` value, not of these four tokens, and it
predates them (the previous 0.10 wash measured 3.91:1 … 4.15:1). Clearing it means
darkening `--theme-danger` globally, which repaints every other danger site and is
out of scope for this layer. The three `rose-300` sites use `--theme-danger-ink`
(`#a8201a`) instead and clear it comfortably.

Note that a
4.5:1 floor on a near-white surface compresses the whole recessive-text range
into a narrow slice — the four pure greys below span `#5d6270`…`#6a7080` in light
mode, against `#aaaaaa`…`#666666` in dark.

## 6. Reading the palette from JavaScript

Two consumers read `--theme-*` values with `getComputedStyle` rather than
painting a class. Both have to know one thing: **the tokens are registered with
`@property`, and `html[data-theme][data-theme-motion]` transitions them for
180ms.** `getComputedStyle` during a transition returns the *interpolated*
value, so any read taken in the same tick that `data-theme` flips sees mostly
the old palette.

* `body` is painted by an unlayered `background-color: var(--theme-canvas)` rule
  rather than by `@layer base`'s `@apply bg-background`. The shadcn
  `--background` is pinned to `oklch(0.145 0 0)` by the `.dark` class that is
  never removed from `<html>`, so light mode would otherwise be dark grey beneath
  the app.
* `components/mermaid-diagram.tsx` defers its `readThemeToken` calls until the
  running `--theme-*` transitions on `<html>` have finished
  (`whenThemeSettled()`). Mermaid bakes `themeVariables` into the SVG at
  `initialize()` and only re-reads them when the theme *signature* changes, so a
  single interpolated read would leave the diagram permanently dark in light
  mode. With no transitions in flight — reduced motion, before hydration, or a
  no-op switch — the helper resolves on the next tick.

