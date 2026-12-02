// Today's line for a Google Calendar connection that has stopped working, so a
// lapsed token is seen on the page opened most, not only on Schedule. Fixed
// wording: Google's own error text stays on Schedule, beside its Reconnect button.

import type { GoogleState } from "./schedule.ts";

export type CalendarAttention = { text: string; href: "/schedule"; tone: "coral" };

export function calendarAttention(google: GoogleState): CalendarAttention | null {
  if (typeof google === "string" || !("error" in google)) return null;
  return {
    text: "Google Calendar isn't connected any more, so today's events and the plan's calendar copy are missing. Reconnect on Schedule.",
    href: "/schedule",
    tone: "coral",
  };
}
