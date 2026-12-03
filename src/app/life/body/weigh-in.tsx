import { WeighForm } from "../weigh-form";

/** Today's weigh-in: one number, one tap. Starts from yesterday's so it is usually a nudge. */
export function WeighIn({ today, todays, last }: { today: string; todays: number | null; last: number | null }) {
  return (
    <section className="space-y-3 card-life" aria-labelledby="weigh-title">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="weigh-title" className="text-lg font-semibold">
          {todays !== null ? "Today's weigh-in" : "Weigh in"}
        </h2>
        {todays !== null && <span className="text-sm text-mint">Logged</span>}
      </div>
      <WeighForm day={today} start={todays ?? last} last={last} saveLabel={todays !== null ? "Update" : "Save"} />
    </section>
  );
}
