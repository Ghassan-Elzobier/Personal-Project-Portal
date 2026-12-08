# Design system

Everything the portal looks like comes from a small set of tokens and shared
components, shown together at `/design`. This file says why they are the way
they are; the code is the source of truth.

## Principles

1. **Phone first.** The owner uses the portal on a Pixel 7, mid-routine: in the
   kitchen, at the gym, on the way to work. Every page is designed at 412 px and
   must hold at 360 px; desktop is the wider case, not the main one.
2. **One tap, and it shows.** A tap that changes data changes the screen at once,
   with the loading bar and `aria-busy` covering the wait. Stale screens read as a
   broken app.
3. **Two spaces that never blur.** Work is the night palette; Life is greens. A
   glance says which space you are in. Today and the Schedule belong to both.
4. **Colour carries meaning, never alone.** Mint is done or on track, sand is due
   or at risk, coral is overdue or an error, aqua is in progress or a link. A word
   always says the same thing.
5. **Calm density.** Cards group one thing; one primary action per view; detail
   sits behind a panel or a link rather than on the page.

## Tokens

In `src/app/globals.css`, under `@theme` (colours, the font) and `@utility`
(composed classes):

| Group | Tokens |
| --- | --- |
| Work surfaces | `primary` (page), `midnight`, `navy`, `indigo`, `storm` (cards) |
| Life surfaces | `moss`, `pine`, `fern` |
| Brand | `royal`, `lavender`, `lilac` (lavender for text on dark) |
| Accents | `aqua`, `mint`, `sand`, `coral`, `orange`, `fuchsia` (`orchid` for its text on dark) |
| Text roles | `text-white` (headings), `bright`, `body`, `muted`, `faint` (as `text-`, `fill-`, `placeholder-`) |
| Type | `text-heading`, `subtext`, `eyebrow`, `field-label`, Tailwind's scale plus `text-2xs` (11 px) and `text-3xs` (10 px) |
| Containers | `card`, `card-special`, `card-link`, `card-life`, `dialog.sheet` |
| Actions | `btn-primary`, `btn-ghost`, `btn-soft`, `btn-life`, `tap` (44 px target), `card-action` (a small grey link beside a card's title, 44 px tall), `link` (in running text) |
| Forms | `field-input` |
| Status | `Chip` in eight tones: `neutral`, `quiet`, `aqua`, `mint`, `sand`, `coral`, `lilac`, `ice` |

Text greys are roles, not steps: `body` for reading text and labels, `muted` for
secondary detail (dates, counts, captions), `faint` for the least important,
`bright` for emphasised detail. Pick the role that says why the text is grey;
the values live in one place.

Figures (the Lab, charts) use four type steps: `text-sm` for box titles,
`text-xs` for labels, `text-2xs` for notes and `text-3xs` for axis ticks. SVG
text takes the same classes as HTML (`fill-body text-xs`), never a `fontSize`.

The linter rejects raw hex colours and one-off pixel font sizes. When the scale
lacks a step, add a token here and in `globals.css`, then use it everywhere it
fits. That is how a new decision becomes part of the system rather than a
one-off.

## Components

`src/components/ui.tsx`: `PageHeader`, `SectionTitle`, `Chip` (and `StagePill`,
`StatusPill` built on it), `DueDate`, `ErrorNote`, `Empty`, `Hours`, `EvidenceLink`,
`TaskLink`, `Tabs`, `Ring`, `ScrollX` (anything wider than a phone), `ToggleChip`. `src/components/daily-bars.tsx`:
`DailyBars`, a count per day (full size with its dates as text, or compact in a
list row). `src/app/life/parts.tsx`: `LifeHeader`, `SetupCard`. `src/app/life/kit.tsx` (client
pieces): `ActionButton`, `Sheet`, `Stars`, and `MoveWhen`, the day-and-time picker that moves a
cook session or a shop.

A chip is a few words in a tone: `<Chip tone="sand">Due Fri</Chip>`. Never write a
chip's colours by hand; a chip that is also a link takes `toneClass(tone)`. The
tones mean what the accents mean, plus `quiet` (present but unimportant), `lilac`
(complete) and `ice` (frozen).

A chip you tap on and off (a filter, a choice) is a `ToggleChip`, never a hand-styled
button: `<ToggleChip pressed={on} onClick={...}>` for a button, `<ToggleChip href={...}
active={on}>` for a filter link. It is 44 px tall, and "on" is lavender in Work and mint
with `space="life"`.

## Brand mark

The portal mark is a portal you look into: a round, lit disc with its night mouth set low
and to the right, so the rim is a thick lip catching the light at the top left and a thin
edge in shade at the bottom right, with a gold four-pointed star inside (the long points up
and down, like ✨), on a transparent background. It follows the usual favicon rules: drawn
for a 16 px tab first, in flat shapes (two blues, night and two golds; no gradients, glows
or outlines), every part at least 2 px wide at 16 px, filling the square, and holding on
light and dark tabs. Detail that a tab would blur (rippling lines and specks of space in
the mouth, light on the lip and the rim, the star's glint, two sparkles) only appears from
48 px.

`src/app/icon.svg` is the favicon: the flat shapes, with the detail switched on by a media
query when it is drawn 48 px or wider. The other icons are rendered from the same drawing
with Chromium, so they look as a browser draws them: `public/favicon.ico` (the flat form at
16 and 32 px, the detailed one at 48) and `public/icons/` at 192 and 512 px. Two icons need
a solid square, so they put the mark on night: the maskable one in `public/icons/`, with
the disc inside the middle 80% for Android's crop, and `src/app/apple-icon.png` at 180 px.
`PortalMark` (`src/components/portal-mark.tsx`) is the detailed drawing inline, so it can
move in the header and on the sign-in page. It is round, so give it a square box: 21 px in
the phone header, so the bar still fits on one line at 360 px. Its colours and motion are
in `globals.css` (the ripples turn, the star shines, the sparkles and specks twinkle) and it
holds still for reduced motion. Change the drawing in both places, then re-render the PNGs
and the ICO from it.

## Known debt

- Lab figures shrink on phones until Chrome clamps their text, so labels crowd
  their boxes (#33).
- Toggle buttons styled as chips still define their own selected state in the
  Lab explorer, Settings food levels, Kitchen staples and filter, Week status and
  the Recipes filters; move them onto `ToggleChip`.
