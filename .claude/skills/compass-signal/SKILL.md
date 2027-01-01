---
name: compass-signal
description: Add a Compass signal - a pure function that turns today's snapshot into at most one suggestion card, with its unit test, cooldown, action and wording, listed in the signal catalogue. Use whenever Compass should notice something new.
argument-hint: "[what Compass should notice, and what it offers]"
---

# Add a Compass signal

Signal: $ARGUMENTS

Read `.claude/rules/compass.md` first: suggest, never act; numbers from code; a
relaxed tone; at most 3 cards a run; Money read-only. Then follow `/ship`.

1. **Name it and check it is new.** Pick a stable kebab-case id (`food-use-today`).
   It never changes once shipped: cooldowns, feedback and R&D's counts key on it.
   Read `docs/compass/signals.md` and `src/lib/compass/signals/`: if a signal already
   notices this, extend it. Reuse the domain's own logic (`src/lib/portal/attention.ts`,
   `src/lib/money/prompts.ts`, `src/lib/life/leftovers.ts`, …) rather than copying it.
2. **Write the test first:** `src/lib/compass/signals/<id>.test.ts`, node:test, on
   made-up snapshots. Cover at least: it fires (and the card's numbers are the
   snapshot's), it stays quiet when there is nothing to say, and the edge that
   decides between the two (the day before, the threshold itself).
3. **Write the module:** `src/lib/compass/signals/<id>.ts`, the same shape as its
   neighbours. One pure function from the snapshot to a card or nothing, plus:
   - `id`: the stable id from step 1.
   - `cooldown`: how long before it may speak again after a card was shown, acted on
     or dismissed. Default to days, not hours; a signal that repeats itself is noise.
   - `action`: one from the fixed list of card actions, never a new write. The owner's
     tap runs the existing server action; Compass code only reads, and the
     `compass/read-only` lint rule refuses a portal write or a Money write. If the
     action the card needs does not exist yet, build it first as an ordinary portal
     operation with its own save test, in its own pull request.
   - `text` and `why`: short, plain and kind, with every number formatted in code from
     the snapshot. One easy next step, phrased as an offer ("Cook it tonight?"). No
     streaks, scores, guilt, urgency or exclamation marks.
   - `reads`: the snapshot parts `propose` needs (`["study"]`). With them, a run settles
     the signal's open card once it no longer proposes it (done from another page),
     but only when every part was read. Leave it out when a needed part can be missing
     without being null (as `job-next-step`'s roles inside `attention`).
   - The space it belongs to (Work or Life). Food cards are checked against the food
     rules in code; study cards never rate or answer a recall card.
   No clock reads (`new Date()`): "today" comes in with the snapshot.
4. **Register it** in the signal list in `src/lib/compass/signals/index.ts`, so
   `collectCards` runs it under the same budget, quiet hours, cooldowns and
   de-duplication as every other signal, and add its row to the catalogue in
   `docs/compass/signals.md`.
5. **Verify.** `npm run check` (the lint rule runs there). If the card shows on a page,
   follow `/ship`'s e2e and screenshot steps; test data stays made up.
