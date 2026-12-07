import "server-only";
import { timeZone } from "../config/env";
import { now } from "./clock";
import { dateIn, weekOf, type Week } from "./week";

// The owner's today and this week, in the portal's time zone, from the portal's clock.

export function today(): string {
  return dateIn(now(), timeZone());
}

export function thisWeek(): Week {
  return weekOf(now(), timeZone());
}
