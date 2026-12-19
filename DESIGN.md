# AdvisorPrep — Design System (`Quiet Instrument`)

## Direction & character
Chosen direction: **Quiet Instrument** (radical understatement). Calm paper-and-ink wealth operations tool instead of a dark, noisy fintech dashboard. Tone separates space; lines are reserved strictly for real data tables and form fields.

## Palette (`Bone, green, chocolate` + functional oxblood)
- `--bg`: `#e5e1d8` (warm bone ground)
- `--surface`: `#dad5ca` (one-step darker flat surface for split hero control pane, review slabs, tonal blocks)
- `--surface-deep`: `#cfc9bc` (subtle secondary tonal block for visual separation inside sections)
- `--ink`: `#2a1d17` (chocolate primary ink)
- `--muted`: `#6b5b51` (softened warm brown metadata ink; >= 4.5:1 on `#e5e1d8`, check `#dad5ca` contrast)
- `--accent`: `#456f3a` (primary forest green for the hero status slab and primary buttons)
- `--accent-hover`: `#385b2f`
- `--accent-ink`: `#ffffff`
- `--alert`: `#8f3224` (functional oxblood used ONLY for real shortfalls, wash-sale locks, and blocked approvals)
- `--alert-ink`: `#ffffff`

## Typography (`Albert Sans` only, tabular numerals)
- Single typeface family: **Albert Sans** (`400`, `500`, `600`) loaded from Google Fonts with `tabular-nums`.
- Monospace (`ui-monospace, Menlo, Consolas, monospace`) is strictly forbidden outside literal `<pre>` / `<code>` JSON payloads inside the collapsed technical inspector.
- Five clean size steps (`min 13px`, body `16px+`):
  - `--step-small`: `0.8125rem` (`13px`)
  - `--step-ui`: `0.9375rem` (`15px`)
  - `--step-body`: `1.0625rem` (`17px`)
  - `--step-head`: `clamp(1.75rem, 2.6vw, 2.375rem)` (`28px–38px`, weight `600`, tracking `-0.03em`, leading `1.08`)
  - `--step-display`: `clamp(2.25rem, 3.8vw, 3.5rem)` (`36px–56px`, weight `600`, tracking `-0.035em`, leading `1.02`)

## Geometry & composition rules
- **Hero:** Full-width 50/50 split (`min-height: 100svh` on desktop) separated purely by tone (`#e5e1d8` left | `#dad5ca` right). Bottom-left holds the 2-line verdict headline, one sentence, primary green action, and underlined secondary link. Right half (`data-ui`) holds the live cash-raise instrument immediately usable on load.
- **Below the fold:** Single continuous editorial workbook separated by generous vertical rhythm (`96px–120px`), with anchor jump links (`Agenda`, `Holdings`, `Review`) in the quiet top row. Zero tabs hiding the math.
- **Single radius:** `2px` across buttons, slabs, inputs, and modal card.
- **Zero banned tells:** No eyebrow/kicker labels, no `01/02/03` decorative numbering, no `1px` hairline dividers between prose sections, no gradients, no box-shadows at rest, no emojis, no `Inter`, no monospace UI chrome, and at most 1–2 em dashes in visible copy.

## Motion
- Subtle masked headline rise on initial load (`cubic-bezier(0.22, 1, 0.36, 1)`).
- Smooth tone transition (`220ms`) when the reconciliation slab switches between balanced green (`#456f3a`) and shortfall oxblood (`#8f3224`).
- Smooth bar-width updates on drift/overlap changes when toggling portfolio model presets.
- Gentle scroll reveal on below-the-fold sections (gracefully bypassed under `prefers-reduced-motion` and `@media print`).
