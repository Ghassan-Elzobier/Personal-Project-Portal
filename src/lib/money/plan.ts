import { budgetView, type BudgetData, type BudgetView } from "./budget.ts";
import { FORECAST_DAYS, forecast, type Forecast } from "./forecast.ts";
import { paydayMoves } from "./moves.ts";

// What every screen and Claude work out from the budget: the week's view and the forecast
// with each payday's moves to savers and lenders. Worked out here once, so the Money page,
// Today, Compass and Claude can't drift apart. The read itself is readPlan in load.ts.

export type PlanNumbers = { view: BudgetView; forecast: Forecast | null };

/** The week's view and the forecast, from the budget with its regular costs counted (budgetData). */
export function planNumbers(data: BudgetData, today: string): PlanNumbers {
  return {
    view: budgetView(data, today),
    forecast: forecast(data, today, FORECAST_DAYS, paydayMoves(data, today)),
  };
}
