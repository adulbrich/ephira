import { AppState } from "react-native";
import { formatAsISODate, startOfLocalDay } from "@/utils/dates";

/**
 * Today's date, shared by every screen that depends on it (#422).
 *
 * Without an app lock nothing unmounts when the app goes to the background, so
 * a screen that reads the day when it mounts keeps it for as long as the
 * process lives. Screens read it here instead, through `hooks/useToday.ts`.
 */

let today = startOfLocalDay();

/**
 * The start of today, and the same Date for as long as that is unchanged, so a
 * reader can tell by identity that nothing moved.
 *
 * Reads the clock on every call rather than trusting an event to have fired.
 * It compares instants, not dates: after a change of time zone the old
 * midnight can read as another day even though the date did not change.
 */
export function getToday(): Date {
  const now = startOfLocalDay();
  if (now.getTime() !== today.getTime()) today = now;
  return today;
}

export const isToday = (date: string): boolean =>
  date === formatAsISODate(getToday());

const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

/**
 * Calls `listener` whenever the day may have changed: at midnight, and on
 * every return to the foreground. `getToday` says whether it did.
 *
 * All subscribers share one timer and one AppState listener, which go when the
 * last of them does.
 */
export function subscribeToToday(listener: () => void): () => void {
  listeners.add(listener);
  stopWatching ??= watchTheDay();

  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    stopWatching?.();
    stopWatching = null;
  };
}

function watchTheDay(): () => void {
  let timer: ReturnType<typeof setTimeout>;

  // From the date, not 24 hours on: a day on which the clocks change is 23 or
  // 25 hours long.
  const waitForMidnight = () => {
    const now = new Date();
    const midnight = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + 1,
    );
    timer = setTimeout(check, midnight.getTime() - now.getTime());
  };

  const check = () => {
    clearTimeout(timer);
    waitForMidnight();
    for (const listener of [...listeners]) listener();
  };

  // No timer runs while the app is suspended, and one set before it was counts
  // to the wrong moment after it. So a return checks for itself and starts the
  // wait again.
  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "active") check();
  });
  waitForMidnight();

  return () => {
    clearTimeout(timer);
    subscription.remove();
  };
}

/**
 * Calls `listener` when the app comes back from the background on another day
 * than it was left on.
 *
 * For what should follow the day only when the user was away. Midnight passing
 * with the app open is not that, and neither is `inactive`, which iOS reports
 * for Control Center without the app being left.
 */
export function onReturnOnNewDay(listener: () => void): () => void {
  // Written down on the way out: a Date for that midnight can read as another
  // day once the time zone has changed.
  let leftOn: string | null = null;

  const subscription = AppState.addEventListener("change", (state) => {
    if (state === "background") {
      leftOn = formatAsISODate(getToday());
    } else if (state === "active" && leftOn) {
      const returnedOnNewDay = formatAsISODate(getToday()) !== leftOn;
      leftOn = null;
      if (returnedOnNewDay) listener();
    }
  });

  return () => subscription.remove();
}
