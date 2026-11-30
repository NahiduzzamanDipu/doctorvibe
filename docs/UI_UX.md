# UI / UX

## Direction: "clinical paper"

A calm, paper-like workspace: a warm off-white ground, white surfaces, hairline rules and one deep
medical teal. The signature element is the **℞ sheet**: the live prescription preview is drawn in real
millimetres, so the page the doctor sees is the page that prints.

## Tokens (`frontend/src/app/globals.css`)

| Role | Token | Value |
|---|---|---|
| Ground | `paper` | `#F7F6F2` |
| Surface / sunken | `surface` / `sunken` | `#FFFFFF` / `#F0EFEA` |
| Lines | `line` / `line-strong` | `#E3E1DA` / `#CFCCC2` |
| Text | `ink` / `ink-2` / `muted` | `#17201F` / `#3D4847` / `#6B7574` |
| Brand | `brand` (+600/700/50/100) | `#0F5C5C` |
| Accent | `mint` | `#3FB8A4` |
| Status | `success` / `warning` / `danger` | `#2F7D4F` / `#A2620B` / `#B23B3B` |

- **Type:** Inter for the UI; Hind Siliguri for Bangla (loaded with `next/font`, so Bangla also
  renders in print). The scale runs 12.5, 13.5, 15, 22–24 and 26–54 px. Numbers use `tabular-nums`.
- **Spacing:** an 8 px rhythm (Tailwind 2, 3, 4, 5, 6). Cards use a 14 px radius and a 1 px border with a very soft shadow.
- **Motion:** colour and opacity transitions only. Every animation is off under `prefers-reduced-motion`.
- **Dark mode:** not shipped. All colours are tokens, so a dark theme only needs a second token set.

## Navigation

- **Desktop:** a collapsible sidebar with the 14 doctor sections (the collapsed state is remembered).
  The top bar shows the doctor's name, verification badge, BMDC number, an offline pill and notifications.
- **Mobile (<768 px):** a bottom bar with Home, Patients, a raised **New Rx** button, History and More
  (a drawer). The builder hides the bottom bar and uses its own sticky Preview / Finalize bar.

## Prescription builder

1. Patient picker: one search box for phone (any BD format), name, ID or Rx number. Matches show visit
   counts. "Add as new patient" pre-fills the typed phone.
2. Builder sections: complaints (with duration), vitals grid, history and examination (collapsible),
   diagnosis chips, medicines, investigations (with common suggestions), advice (Bangla supported), and
   follow-up (+7 days / +14 days / +1 month).
3. Medicine composer: a combobox with ↑/↓/Enter, matched-text highlighting, form, generic, company and
   group, and an "unverified data" flag. A free-text fallback prints the name exactly as typed. Focus
   jumps to the frequency field; dose, frequency, duration and timing come from datalists of common
   Bangladeshi shorthands (1+0+1 and so on; free text is always allowed). Rows can be reordered, removed with undo, and
   take the doctor's own last-used instructions.
4. The right rail (≥1280 px) shows the live sheet preview and previous prescriptions with "Reuse these medicines".
5. Review dialog: the full sheet plus a design picker; **Finalize** is enabled only when the server has
   confirmed the latest save and the doctor is online.

## State coverage

Every data view has loading skeletons, an empty state with a next action, an error state with retry,
an offline variant and a 403 "no access" variant (`components/ui.tsx`). Toasts confirm every mutation.

## Verified widths

Checked in a real browser at 375 px (dashboard, builder: no horizontal overflow), 800 px and 1024 px
(landing, register, onboarding, builder, admin pages). The 320, 360, 390, 430, 768 and 1440 px widths
have not been checked in a browser yet (see TESTING.md).
