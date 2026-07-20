---
version: 1
name: DevSignal-design-system
description: "DevSignal's product UI: an Attio-calm dashboard with Raycast-snap. Clean, warm, airy. A warm cream canvas (#EDE7DC) with white cards floating on soft hairline borders and a single low drop shadow. One brand accent, burnt clay #C2410C, carries every primary action and the one move; everything else is a warm neutral ramp. Hierarchy comes from size and weight (Inter 400/500/600/700 + mono for numbers), not colour. Status colours (green/amber/red) appear only to mean something and stay distinct from the clay accent. Generous whitespace, 0.5 to 1px hairlines, 12 to 14px card corners, motion that conveys information and never decorates. app/globals.css is the runtime source of truth; keep this in sync with it. NOTE: TWO light themes now: marketing (/, /analyze) uses `.theme-light` = WARM clay (cream canvas #EDE7DC); the signed-in cockpit (/signal) uses `.theme-app` = a clean ClickUp-style COOL light (canvas #F7F8FA, white cards, near-black ink #1A1A22) with the SAME clay accent #C2410C. Font is Inter globally (was Satoshi)."

colors:
  accent: "#C2410C"
  accent-hover: "#9C330A"
  accent-muted: "#FBEADE"
  accent-border: "#EFCDB4"
  on-accent: "#FFFFFF"
  canvas: "#EDE7DC"
  surface-1: "#FFFFFF"
  surface-2: "#FBF7F0"
  surface-3: "#F3EDE2"
  surface-4: "#EBE3D5"
  border-subtle: "#ECE5D9"
  border: "#DFD7C8"
  border-strong: "#D0C7B4"
  ink: "#1E1A15"
  ink-muted: "#6B6457"
  ink-subtle: "#9C9484"
  ink-placeholder: "#BBB3A2"
  success: "#157347"
  success-muted: "#E7F2EC"
  warning: "#9A6B12"
  warning-muted: "#F4EBD3"
  danger: "#B5302A"
  danger-muted: "#F7E5E2"
  attention: "#9A6B12"

typography:
  h1:
    fontFamily: Geist Sans
    fontSize: 30px
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: -0.03em
  h2:
    fontFamily: Geist Sans
    fontSize: 20px
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: -0.02em
  h3:
    fontFamily: Geist Sans
    fontSize: 15px
    fontWeight: 600
    lineHeight: 1.4
    letterSpacing: -0.01em
  lead:
    fontFamily: Geist Sans
    fontSize: 16px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: -0.01em
  body:
    fontFamily: Geist Sans
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  body-sm:
    fontFamily: Geist Sans
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: 0
  label:
    fontFamily: Geist Sans
    fontSize: 12px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0.03em
    textTransform: uppercase
  kicker:
    fontFamily: Geist Mono
    fontSize: 11px
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: 0.1em
    textTransform: uppercase
  button:
    fontFamily: Geist Sans
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: -0.01em
  caption:
    fontFamily: Geist Mono
    fontSize: 11px
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: 0
  metric-lg:
    fontFamily: Geist Mono
    fontSize: 38px
    fontWeight: 500
    lineHeight: 1.0
    letterSpacing: -0.04em
  metric:
    fontFamily: Geist Mono
    fontSize: 20px
    fontWeight: 500
    lineHeight: 1.0
    letterSpacing: -0.03em

rounded:
  xs: 4px
  sm: 7px
  md: 8px
  lg: 12px
  xl: 16px
  pill: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 20px
  xl: 24px
  xxl: 32px
  section: 48px

shadow:
  card: "0 1px 2px rgba(16,24,40,0.04), 0 1px 3px rgba(16,24,40,0.05)"
  pop: "0 4px 16px rgba(16,24,40,0.10), 0 1px 3px rgba(16,24,40,0.06)"

components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.on-accent}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 18px
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: transparent
    textColor: "{colors.ink-muted}"
    border: "1px solid {colors.border-strong}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 14px
  button-toggle:
    backgroundColor: transparent
    textColor: "{colors.ink-muted}"
    border: "1px solid {colors.border-strong}"
    typography: "{typography.button}"
    rounded: "{rounded.md}"
    height: 30px
    padding: 0 11px
  button-toggle-active:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.surface-1}"
    border: "1px solid {colors.ink}"
  card:
    backgroundColor: "{colors.surface-1}"
    border: "1px solid {colors.border}"
    boxShadow: "{shadow.card}"
    rounded: "{rounded.lg}"
    padding: 20px
  input:
    backgroundColor: "{colors.surface-1}"
    textColor: "{colors.ink}"
    placeholderColor: "{colors.ink-placeholder}"
    border: "1px solid {colors.border-strong}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    height: 40px
    padding: 0 12px
  input-focused:
    border: "1px solid {colors.accent}"
  tag:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-subtle}"
    border: "1px solid {colors.border}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    padding: 0 7px
    height: 20px
  status-pill-neutral:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink-muted}"
    border: "1px solid {colors.border}"
    typography: "{typography.caption}"
    rounded: "{rounded.sm}"
    padding: 0 7px
  status-pill-positive:
    backgroundColor: "{colors.success-muted}"
    textColor: "{colors.success}"
    border: "1px solid rgba(22,163,74,0.30)"
  status-pill-accent:
    backgroundColor: "{colors.accent-muted}"
    textColor: "{colors.accent}"
    border: "1px solid {colors.accent-border}"
  data-row:
    backgroundColor: transparent
    labelColor: "{colors.ink-muted}"
    valueColor: "{colors.ink}"
    valueFont: "{typography.body-sm}"
    borderTop: "0.5px solid {colors.border}"
    padding: 12px 0
  top-nav:
    backgroundColor: "rgba(255,255,255,0.8)"
    backdropFilter: "blur(12px)"
    borderBottom: "0.5px solid {colors.border}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.caption}"
    height: 48px
  kicker:
    textColor: "{colors.ink-subtle}"
    typography: "{typography.kicker}"
  empty-state:
    backgroundColor: "{colors.surface-1}"
    border: "1px solid {colors.border}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: 28px 24px
---

## Overview

DevSignal's product UI is a **light, calm, dense dashboard** — the visual language of Attio's record view crossed with Raycast's crispness. The page sits on a soft cool-gray canvas (`{colors.canvas}` #F6F7F9). Content lives on **white cards** (`{colors.surface-1}`) that lift off the canvas with a single low drop shadow (`{shadow.card}`) plus a 1px hairline border — the one intentional border-plus-shadow pairing in the system. A four-step surface ladder (canvas → surface-1 → surface-2 → surface-3 → surface-4) handles nesting, hover, and active states without ever getting darker than a light gray.

There is **one brand accent**: electric blue `{colors.accent}` (#2563EB). It carries primary buttons, focus borders, links, and the "new"/active flags — nothing decorative. Everything structural is a neutral gray ramp: ink (`{colors.ink}` #16191D) for primary text, `{colors.ink-muted}` for secondary, `{colors.ink-subtle}` for meta. The status colors — `{colors.success}`, `{colors.warning}`, `{colors.danger}` — appear **only to convey meaning** (a won deal, a gap, an error), each as a soft `-muted` tint behind saturated text. A reserved amber `{colors.attention}` (#B45309) is the lone "alarm" accent used to flag a single most-important item (e.g. the weakest module in a scorecard) — at most one per screen.

Type is **Geist Sans** for everything and **Geist Mono** for numbers, IDs, and kickers. Hierarchy is built from **size + weight only** — three weights: 400 (body), 500 (labels, buttons, emphasis), 600 (headings). Numbers are tabular and tracked tight.

The rhythm is **airy**: generous padding inside cards, real gaps between sections, and a strong preference for whitespace over rules. Borders are hairlines (0.5px for dividers and tables, 1px for cards and controls). Motion is informational — counters count up, chart paths draw in, progress bars fill with a stagger — and is always gated on `prefers-reduced-motion`.

**Key Characteristics:**
- **Light Attio-calm canvas** — `{colors.canvas}` #F6F7F9 with white cards on `{shadow.card}` + 1px hairline.
- **One accent** — electric blue `{colors.accent}` for every primary action; no second brand color.
- **Neutral by default, color only for meaning** — status colors appear solely on status pills, never as decoration.
- **Hierarchy from size + weight** — Geist Sans 400/500/600; no reliance on color to rank content.
- **Geist Mono for every number** — tabular-nums, tight tracking, large display metrics for scores.
- **Hairline borders** — 0.5px for tables/dividers, 1px for cards and controls. Cards top out at `{rounded.lg}` 12px.
- **Generous whitespace** — do not cram; let data breathe.
- **Informational motion** — count-up, path draw, staggered bar fill, 180ms cross-fade; reduced-motion respected.

## Colors

> Derived from the `.theme-light` token block in `app/globals.css`, as used by the live `/signal` and `/report` workspaces.

### Brand & Accent
- **Accent Blue** (`{colors.accent}` #2563EB): The single brand accent — primary buttons, focus borders, links, "new"/active flags.
- **Accent Hover** (`{colors.accent-hover}` #1D4ED8): Hover state of the primary button.
- **Accent Muted** (`{colors.accent-muted}`): 7% blue wash — accent status-pill background, soft highlight.
- **Accent Border** (`{colors.accent-border}`): 18% blue — border on accent pills and icon tiles.

### Surface
- **Canvas** (`{colors.canvas}` #F6F7F9): Page background — a soft cool gray, never pure white.
- **Surface 1** (`{colors.surface-1}` #FFFFFF): Cards, panels, inputs, nav — the floating white plane.
- **Surface 2** (`{colors.surface-2}` #F1F3F5): Hover, nested fills, tags, selected rail rows.
- **Surface 3** (`{colors.surface-3}` #E9ECF0): Progress-bar tracks, tooltips, subtle wells.
- **Surface 4** (`{colors.surface-4}` #DFE3E8): Pressed / deepest light fill (rare).
- **Border Subtle** (`{colors.border-subtle}` #EDF0F3): The faintest divider.
- **Border** (`{colors.border}` #E3E7EC): Default card and control border.
- **Border Strong** (`{colors.border-strong}` #CCD2DA): Inputs, secondary buttons, focusable edges.

### Text
- **Ink** (`{colors.ink}` #16191D): Primary text and headings — a soft near-black, never #000.
- **Ink Muted** (`{colors.ink-muted}` #565D67): Secondary body, labels, descriptions.
- **Ink Subtle** (`{colors.ink-subtle}` #767D88): Meta, captions, kickers, deselected states.
- **Ink Placeholder** (`{colors.ink-placeholder}` #A0A6AE): Input placeholders only.

### Semantic (status only — never decorative)
- **Success** (`{colors.success}` #16A34A) on `{colors.success-muted}`: Won, complete, healthy.
- **Warning** (`{colors.warning}` #D97706) on `{colors.warning-muted}`: A gap, a caution, an unmet check.
- **Danger** (`{colors.danger}` #DC2626) on `{colors.danger-muted}`: Errors, destructive, failed.
- **Attention** (`{colors.attention}` #B45309): The one "biggest gap / focus here" flag. At most one element per screen.

### Contrast
All body text uses `{colors.ink}` or `{colors.ink-muted}` on white/canvas (≥7:1). `{colors.ink-subtle}` is reserved for ≥12px meta and labels. Semantic text colors are the darker, text-safe shades (e.g. `{colors.success}` #16A34A) on their `-muted` tints — never light status colors on white for body text.

## Typography

### Font Family
- **Geist Sans** (`var(--font-geist-sans)`) — everything: headings, body, labels, buttons. Fallback `-apple-system, system-ui, sans-serif`.
- **Geist Mono** (`var(--font-geist-mono)`) — every number, score, ID, kicker, and caption. Always `font-variant-numeric: tabular-nums`. Fallback `ui-monospace, SF Mono, Menlo`.

Two families, one voice. The family switch is silent and always tied to "is this a number / code / taxonomy token?".

### Hierarchy

| Token | Family | Size | Weight | Line | Tracking | Use |
|---|---|---|---|---|---|---|
| `{typography.h1}` | Geist Sans | 30px | 600 | 1.1 | -0.03em | Page title ("Score the accounts worth your time") |
| `{typography.h2}` | Geist Sans | 20px | 600 | 1.25 | -0.02em | Section heading ("37 accounts matched your ICP") |
| `{typography.h3}` | Geist Sans | 15px | 600 | 1.4 | -0.01em | Card / sub-section title |
| `{typography.lead}` | Geist Sans | 16px | 400 | 1.5 | -0.01em | Lead sentence, insight digest |
| `{typography.body}` | Geist Sans | 14px | 400 | 1.5 | 0 | Default body |
| `{typography.body-sm}` | Geist Sans | 13px | 400 | 1.5 | 0 | Secondary body, row text, descriptions |
| `{typography.label}` | Geist Sans | 12px | 500 | 1.3 | 0.03em ·UPPER | Field labels |
| `{typography.kicker}` | Geist Mono | 11px | 500 | 1.3 | 0.1em ·UPPER | Section eyebrow / kicker (sparingly) |
| `{typography.button}` | Geist Sans | 14px | 500 | 1.2 | -0.01em | Button labels |
| `{typography.caption}` | Geist Mono | 11px | 400 | 1.4 | 0 | Captions, meta, tags |
| `{typography.metric}` | Geist Mono | 20px | 500 | 1.0 | -0.03em | Inline metric / row score |
| `{typography.metric-lg}` | Geist Mono | 38px | 500 | 1.0 | -0.04em | Hero score number (count-up target) |

### Principles
- **Three weights only**: 400 / 500 / 600. Never 700+. Emphasis is 500; headings are 600.
- **Numbers are always mono + tabular.** Scores, counts, dates, IDs.
- **Tighten display, relax body.** Headings track -0.02 to -0.04em; body is 0.
- **`text-wrap: balance` on h1–h2, `pretty` on long prose.** Cap measure at ~65ch.
- **Kickers are mono, uppercase, +0.1em** — and rare. One per section at most; never an eyebrow on every block.
- **Use proper typographic quotes/apostrophes** in copy.

### Substitutes
Geist is the committed family (Vercel's open font, via `next/font` / the `geist` package). If unavailable, **Inter** (sans) and **JetBrains Mono** (mono) are the closest free substitutes at the same weights.

## Layout

### Spacing System
- **Base unit 4px.** `{spacing.xxs}` 4 · `{spacing.xs}` 8 · `{spacing.sm}` 12 · `{spacing.md}` 16 · `{spacing.lg}` 20 · `{spacing.xl}` 24 · `{spacing.xxl}` 32 · `{spacing.section}` 48.
- **Card padding**: `{spacing.lg}`–`{spacing.xl}` (20–24px); compact rows 16px.
- **Gap between stacked cards / sections**: `{spacing.lg}`–`{spacing.xl}` (18–24px).
- **Page top padding**: `{spacing.section}` 48px under the nav.
- **Inline control gaps**: `{spacing.xs}` 8px; tight chip rows 5–6px.

### Container & Grid
- Content columns center with `margin: 0 auto`. Common widths: **680px** (forms / single column), **820px** (account / list views), **1000px** (report workspace). The nav reaches full width.
- Two-pane workspace (report): fixed left rail ~234px + fluid main panel.
- Responsive grids without breakpoints: `repeat(auto-fit, minmax(280px, 1fr))`. Flexbox for 1-D, Grid for 2-D.

### Whitespace Philosophy
White space is the primary separator — prefer a gap over a divider line. Inside a card, let one idea breathe before the next. Don't fill the panel; an airy module reads as calm and confident. "Data should breathe."

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| 0 (flat) | No border, no shadow | Body text, inline content, nav links |
| 1 (card) | `{colors.surface-1}` + 1px `{colors.border}` + `{shadow.card}` | All cards and panels |
| 2 (nested) | `{colors.surface-2}` fill, no shadow | Hover rows, nested wells, tags |
| pop | `{colors.surface-1}` + 1px `{colors.border}` + `{shadow.pop}` | Dropdowns, popovers, share panel |
| focus | 1px `{colors.accent}` border (inputs) / 2px accent outline (a11y) | Focused input / keyboard focus ring |

Depth is carried by the surface ladder + hairlines + **one soft shadow**. `{shadow.card}` and `{shadow.pop}` never exceed 16px blur. The 1px-border-plus-soft-shadow card is the single sanctioned pairing — never stack a 1px border with a ≥16px shadow elsewhere (no "ghost cards").

## Shapes

### Border Radius

| Token | Value | Use |
|---|---|---|
| `{rounded.xs}` | 4px | Inner micro-elements |
| `{rounded.sm}` | 7px | Tags, chips, status pills, small toggles |
| `{rounded.md}` | 8px | Buttons, inputs, segmented controls |
| `{rounded.lg}` | 12px | Cards, panels, popovers — the default card corner |
| `{rounded.xl}` | 16px | Large feature panels (rare) |
| `{rounded.pill}` | 9999px | Count badges, dots, fully-round chips |

Cards never exceed 16px. No 24px+ corners on cards/inputs. Dots, status dots, and count badges are full-pill.

### Borders
- **0.5px hairline** (`{colors.border}` / `{colors.border-subtle}`): table rows, list dividers, nav bottom, fine separators.
- **1px** (`{colors.border}` / `{colors.border-strong}`): cards, buttons, inputs.
- No colored side-stripe borders. No `border-left` accents.

## Components

### Buttons
**`button-primary`** — the one accent action. `{colors.accent}` bg, `{colors.on-accent}` text, `{typography.button}`, `{rounded.md}`, height 40–46px, padding 0 18–26px. Hover → `{colors.accent-hover}`. Disabled → `{colors.surface-4}` bg + `{colors.ink-subtle}` text. Global press feedback: `scale(0.96)` on `:active`.

**`button-secondary`** — neutral. Transparent bg, 1px `{colors.border-strong}`, `{colors.ink-muted}` text, `{rounded.md}`, height 40px. Hover → border `{colors.ink-subtle}`, text `{colors.ink}`.

**`button-toggle`** — segmented option (e.g. account status). Transparent, 1px `{colors.border-strong}`, height 30px, `{rounded.md}`. **Active → `{colors.ink}` bg + `{colors.surface-1}` text** (filled dark), via `button-toggle-active`. Clicking the active option clears it.

### Cards
**`card`** (`.ds-soft-card`) — `{colors.surface-1}`, 1px `{colors.border}`, `{shadow.card}`, `{rounded.lg}` 12px, padding 20–24px. The default container. **Never nest a card inside a card.** A selected list row tints to `{colors.surface-2}` (subtle gray), never a colored border.

### Inputs & Forms
**`input` / textarea / select** — `{colors.surface-1}` bg, 1px `{colors.border-strong}`, `{colors.ink}` text, `{colors.ink-placeholder}` placeholder, `{rounded.md}`, height 40px, padding 0 12px. **Focus → 1px `{colors.accent}` border** (`input-focused`). Field label above is `{typography.label}` in `{colors.ink-subtle}`.

**Keyword / tag input** — chips render as `tag`; an input below accepts Enter / comma to add. Removable chips show a `×` in `{colors.ink-subtle}`.

### Tables / Data rows
**`data-row`** — a key/value line, not a gridded table. Label left in `{typography.body-sm}` `{colors.ink-muted}`; value right in `{typography.body-sm}` weight 500, mono if numeric, `tabular-nums`. Rows separated by a 0.5px `{colors.border}` top rule (none on the first). Row padding ~12px vertical. No vertical rules, no zebra.

### Status pills & tags
Small, `{rounded.sm}`, `{typography.caption}` (mono 11px), height 20–26px. **Neutral by default** (`status-pill-neutral`: `{colors.surface-2}` + `{colors.ink-subtle}`). Semantic variants only when they mean something: `status-pill-positive` (won / healthy), `status-pill-accent` ("new" / active), warning / danger analogues. A pill is the only place status color appears.

### Navigation
**`top-nav`** — sticky, height 48px, `rgba(255,255,255,0.8)` + `backdrop-filter: blur(12px)`, 0.5px `{colors.border}` bottom. Left: back-arrow + wordmark in Geist Mono 13px `{colors.ink-muted}`. Right: contextual label or actions (sign-out, share). The report uses a 234px **left rail** as both summary and nav: rows tint to `{colors.surface-2}` when selected, with a 3px fill bar per module.

### Kicker / eyebrow
`{typography.kicker}` in `{colors.ink-subtle}` — a small mono uppercase label above a section ("DEFINE YOUR ICP", "SINCE LAST TIME"). Use sparingly: one per panel, never on every block.

### Empty states
**`empty-state`** — a soft `card` with centered `{colors.ink-muted}` text and a clear next action. Always motivate ("Run a scan to…"), never leave a blank panel. No sad illustrations.

### Loading states
- **Skeleton**: mirror the final layout with shimmer blocks — `linear-gradient(90deg, surface-2, surface-3, surface-2)` animated by the `shimmer` keyframe. No spinners-as-default, no layout shift when data lands.
- **In-flight work**: a pure-CSS pulse dot (the `ds-ping` keyframe — a solid `{colors.accent}` dot with an expanding fading ring) beside a label. **Never the word "Loading"** — describe the actual work ("Reading the latest hiring signals…").

### Insight / memory banner (pattern)
A `card` led by a `kicker`, then a single prominent `{typography.lead}` sentence (the takeaway), then a row of neutral chips for supporting detail. One headline insight, calmly stated — "a gentle tap on the shoulder, not a spreadsheet."

## Motion

Motion conveys information; it is never decoration. Every animation is wrapped so it only runs under `@media (prefers-reduced-motion: no-preference)` — under `reduce`, jump straight to the final state.

| Motion | Spec | Where |
|---|---|---|
| Count-up | 0 → value, easeOutExpo, ~1.1–1.5s | Hero score numbers |
| Path draw | ~600ms ease-out | Radar / chart paths on load |
| Bar fill | width 0→n, `cubic-bezier(0.16,1,0.3,1)` 600ms, **60ms stagger** | Rail score bars |
| Cross-fade | ~180ms (`ws-fade`) | Switching the main panel / view |
| Pulse | `ds-ping` 1.4–1.6s infinite | Active / loading dots |
| Row reveal | `ds-row-in` 260ms cubic-bezier(0.16,1,0.3,1) | Streamed list items |
| Press | `scale(0.96)`, 90ms | Every button `:active` |
| Hover | 150ms ease-out (color / border) | All interactive elements |

Available keyframes in `globals.css`: `shimmer`, `card-enter`, `ds-ping`, `ds-row-in`, `ds-check-in`, `ws-fade`, `bar-grow`, `spin-slow`, `share-pop`. Ease out with exponential curves — no bounce, no elastic. Don't animate layout properties unless necessary.

## Do's and Don'ts

### Do
- Keep the base neutral: white cards on `{colors.canvas}`, gray text, hairline borders.
- Use `{colors.accent}` blue for the one primary action per view, links, and focus — nothing else.
- Reserve status color for status pills; reserve `{colors.attention}` amber for the single most-important flag.
- Build hierarchy from size + weight (400/500/600), not color.
- Give content room — generous padding, real gaps, airy panels.
- Use Geist Mono + tabular-nums for every number.
- Make motion mean something, and gate it on reduced-motion.
- Round cards to `{rounded.lg}` 12px; buttons / inputs to `{rounded.md}` 8px.

### Don't
- Don't add a second brand accent or color a card / section fill for decoration.
- Don't use colored badges by default — neutral until something is true.
- Don't nest cards, or pair a 1px border with a ≥16px shadow (no ghost cards).
- Don't use side-stripe (`border-left`) accents.
- Don't round cards past 16px.
- Don't reach for 700+ weight or rely on color to rank content.
- Don't write "Loading" — describe the work.
- Don't cram. If it feels dense, add space before adding a divider.
- Don't apply this light system to the marketing landing (`/`) — that surface is intentionally dark.

## Iteration Guide
1. Build one component at a time; reference it by its `components:` token name.
2. Start from a `card` on `{colors.canvas}`; decide the surface level before the color.
3. Default text to `{typography.body}` 400 in `{colors.ink}` / `{colors.ink-muted}`.
4. Add color only when it means something; ask "what status is this?" before choosing a hue.
5. Every number is `{typography.metric}` / mono with `tabular-nums`.
6. Add the motion that explains the change (count-up, draw, fill) — then gate it on reduced-motion.
7. Match the live `/signal` workspace as the reference implementation when in doubt.

## Known Gaps
- This documents the **light product** register. The marketing landing (`/`) runs a separate dark theme with a blue gradient hero — deliberately not covered here.
- Tokens are sourced from the `.theme-light` block in `app/globals.css`; treat that file as the runtime source of truth and keep the two in sync.
- The report's two-pane workspace adds the `{colors.attention}` amber accent and a 234px rail — documented above under Navigation; reuse those patterns rather than inventing new ones.
- Dense data tables (multi-column, sortable) aren't yet in the product; extend `data-row` rules when one is needed.
