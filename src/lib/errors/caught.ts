// Errors the portal catches itself and turns into a polite message ("That didn't
// save. Try again."). The page renders and the action answers, so Next never sees
// them and onRequestError never fires: a bug behind one would go unheard. These
// two pure pieces decide which caught errors are worth a report and send it
// without ever becoming a second error. The server wiring is in report-caught.ts.

/** An error class a domain throws on purpose, with a message meant for the owner. */
export type ErrorClass = abstract new (...args: never[]) => Error;

/**
 * Whether a caught error is a bug worth reporting: anything but the domain's own
 * expected errors (the classes given) and a `Life: ` message, which the database
 * raises for the owner to read.
 */
export function worthReporting(error: unknown, expected: readonly ErrorClass[] = []): boolean {
  if (expected.some((kind) => error instanceof kind)) return false;
  return !(error instanceof Error && error.message.startsWith("Life: "));
}

/**
 * Hands `send` to `later` (Next's after(), so the reply does not wait on it), or
 * runs it at once if `later` cannot take it. Never throws, and a send that fails
 * is only logged: failing to report an error must not become a second error.
 */
export function reportQuietly(send: () => Promise<unknown>, later: (task: () => Promise<void>) => void): void {
  const task = async () => {
    try {
      await send();
    } catch (err) {
      console.error("Could not report a caught error", err);
    }
  };
  try {
    later(task);
  } catch {
    void task();
  }
}
