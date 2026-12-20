# Compass signal catalogue

Every Compass signal, one row each, added by `/compass-signal` with the signal's
module and test. The id never changes once shipped: cooldowns, feedback and R&D's
counts key on it. Rules for all of them: `.claude/rules/compass.md`.

A signal that lists its `reads` has its open card settled by the next run once it no
longer proposes it, so a card done from another page closes by itself and frees its
slot (`settleable` in `src/lib/compass/collect.ts`). Every signal below does but
`job-next-step`. Settled cards are counted apart and left out of the retire rule.

| Id | Space | Notices | Offers (action) | Cooldown | Module |
| --- | --- | --- | --- | --- | --- |
| `food-use-today` | life | Food whose last safe day is today (`src/lib/life/leftovers.ts`) and that the owner's food rules allow (`verdict`, `src/lib/life/nutrition.ts`) | The kitchen, to eat it today or freeze it (`open`) | 1 day | `src/lib/compass/signals/food-use-today.ts` |
| `money-look` | life | Money's first prompt of the day (`src/lib/money/prompts.ts`) | A look at Money (`open`) | 1 day | `src/lib/compass/signals/money-look.ts` |
| `study-missed` | work | A study block that passed with no session, and the next free time Today offers | Moving the block there (`schedule.move-block`) | 1 day | `src/lib/compass/signals/study-missed.ts` |
| `blocked-task` | work | A blocked task (`src/lib/portal/attention.ts`) | The task (`open`) | 3 days | `src/lib/compass/signals/blocked-task.ts` |
| `job-next-step` | work | A job application's next step that is due, from the roles' tracking fields (`claude_job_applications`, readable in a run; never an advert) | The role (`open`) | 2 days | `src/lib/compass/signals/job-next-step.ts` |
| `recall-due` | work | Recall cards due by today (`src/lib/portal/attention.ts`) | A short session on Study (`open`) | 1 day | `src/lib/compass/signals/recall-due.ts` |
| `gym-lighter-week` | life | A lighter gym week is due (`src/lib/life/gym/deload.ts`) | Taking a lighter week (`gym.lighter-week`) | 14 days | `src/lib/compass/signals/gym-lighter-week.ts` |
| `study-gym-overload` | work | A day with 4 h or more of study still ahead and a gym session from the Life plan; Google's sessions and events count (a run reads them through `compass_google_connection`) | Moving that day's last movable study block to the first free time on a lighter day with no gym (`schedule.move-block`) | 2 days | `src/lib/compass/signals/study-gym-overload.ts` |
| `money-payday-purchase` | life | Payday to two days after: a planned purchase that fits by Money's own check (`affordCheck`, the logic behind `money_afford`), checked as if not planned yet | Planned purchases in Money (`open`) | 3 days | `src/lib/compass/signals/money-payday-purchase.ts` |
| `money-subscriptions` | life | A price rise Money's alerts noticed (unless Money's first prompt shows it), else the costliest subscription due Money's 90-day keep-or-cancel question (`src/lib/money/subscriptions.ts`) | Subscriptions in Money (`open`) | 7 days | `src/lib/compass/signals/money-subscriptions.ts` |
| `lab-pmpp-predict` | work | A renderer result recorded in the last 2 days on a milestone that builds on a PMPP chapter (the unit's `needs`) | A prediction first, the chapter as a hint, never the value; opens the milestone's task (`open`) | 3 days | `src/lib/compass/signals/lab-pmpp-predict.ts` |

The composer (`src/lib/compass/compose.ts`) may add one card of its own a run, never
more, with the id below. It rests on at least one work fact and one life fact the code
gave it, opens the first one's page, and is checked like every other card.

| Id | Space | Notices | Offers (action) | Cooldown | Module |
| --- | --- | --- | --- | --- | --- |
| `compass-cross` | either | A link between a work fact and a life fact today, found by the composer | The first fact's page (`open`) | 1 day | `src/lib/compass/compose.ts` |
