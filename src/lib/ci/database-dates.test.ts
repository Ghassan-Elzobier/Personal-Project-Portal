import { test } from "node:test";
import assert from "node:assert/strict";
import { databaseDates, newMigrationDates } from "./database-dates.ts";

// A new migration must take "today" from the page (the portal's clock), never from
// the database's own date, except as the fallback for a caller that passes none.

test("a due date worked out from current_date is flagged, with its line", () => {
  const sql = ["declare", "  v_due date;", "begin", "  v_due := current_date + 1;", "end;"].join("\n");
  assert.deepEqual(databaseDates(sql), ["line 4: v_due := current_date + 1;"]);
});

test("now() and current_timestamp cast to a date are flagged, in any case", () => {
  assert.equal(databaseDates("select now()::date;\nselect CURRENT_TIMESTAMP :: DATE;\nselect Current_Date;").length, 3);
});

test("the fallback coalesce(p_today, current_date) passes", () => {
  assert.deepEqual(databaseDates("  v_due := coalesce(p_today, current_date) + 1;"), []);
  assert.deepEqual(databaseDates("  v_month date := date_trunc('month', coalesce(p_month, current_date))::date;"), []);
});

test("current_date beside an allowed fallback on the same line is still flagged", () => {
  assert.equal(databaseDates("select coalesce(p_today, current_date), current_date - 1;").length, 1);
});

test("comments, and instants that are not cast to a date, pass", () => {
  assert.deepEqual(
    databaseDates(
      [
        "-- This used current_date, which is UTC.",
        "  update t set updated_at = now(); -- not current_date",
        "  select current_dates from example;",
      ].join("\n"),
    ),
    [],
  );
});

test("only migrations the branch adds are checked", () => {
  const sql: Record<string, string> = {
    "supabase/migrations/20990101000000_new.sql": "select current_date + 1;",
    "supabase/migrations/20200101000000_old.sql": "select current_date + 2;",
    "supabase/tests/database/99_example.test.sql": "select current_date;",
  };
  const found = newMigrationDates(
    [
      { status: "A", to: "supabase/migrations/20990101000000_new.sql" },
      { status: "M", to: "supabase/migrations/20200101000000_old.sql" },
      { status: "A", to: "supabase/tests/database/99_example.test.sql" },
    ],
    (path) => sql[path],
  );
  assert.deepEqual(found, ["supabase/migrations/20990101000000_new.sql line 1: select current_date + 1;"]);
});
