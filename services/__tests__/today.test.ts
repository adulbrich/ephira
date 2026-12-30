import {
  getToday,
  isToday,
  onReturnOnNewDay,
  subscribeToToday,
} from "@/services/today";
import { formatAsISODate } from "@/utils/dates";
import { recordAppState } from "@/__tests__/helpers/appState";

/**
 * Timers are fake here and the clock with them, so the midnight timer runs.
 * A suspended app is a clock that moved while no timer did, which is what
 * `jest.setSystemTime` does.
 */
const EVENING = new Date(2026, 4, 4, 21, 0);
const NEXT_MORNING = new Date(2026, 4, 5, 8, 0);
const HOUR = 60 * 60 * 1000;

let app: ReturnType<typeof recordAppState>;

beforeEach(() => {
  jest.useFakeTimers({ now: EVENING });
  app = recordAppState();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const today = () => formatAsISODate(getToday());

describe("getToday", () => {
  it("is the start of the local day", () => {
    expect(getToday()).toEqual(new Date(2026, 4, 4));
  });

  it("is one value for as long as the day lasts", () => {
    const first = getToday();
    jest.setSystemTime(new Date(2026, 4, 4, 23, 59, 59, 999));
    expect(getToday()).toBe(first);
  });

  it("is the new day once the clock is on it, whether or not anything fired", () => {
    getToday();
    jest.setSystemTime(NEXT_MORNING);
    expect(today()).toBe("2026-05-05");
  });

  it("goes back with a clock that is set back", () => {
    getToday();
    jest.setSystemTime(new Date(2026, 4, 3, 12, 0));
    expect(today()).toBe("2026-05-03");
  });
});

describe("subscribeToToday", () => {
  it("tells every subscriber at midnight, and at the next one", () => {
    const seen: string[] = [];
    const stop = [
      subscribeToToday(() => seen.push(`a ${today()}`)),
      subscribeToToday(() => seen.push(`b ${today()}`)),
    ];

    jest.advanceTimersByTime(3 * HOUR - 1);
    expect(seen).toEqual([]);
    jest.advanceTimersByTime(1);
    expect(seen).toEqual(["a 2026-05-05", "b 2026-05-05"]);

    jest.advanceTimersByTime(24 * HOUR);
    expect(seen.slice(2)).toEqual(["a 2026-05-06", "b 2026-05-06"]);
    for (const unsubscribe of stop) unsubscribe();
  });

  it.each([
    ["23 hours, when clocks go forward", new Date(2026, 2, 29), 23],
    ["25 hours, when clocks go back", new Date(2026, 9, 25), 25],
  ])("waits out a day of %s", (_, midnight, hours) => {
    jest.setSystemTime(midnight);
    const listener = jest.fn();
    const unsubscribe = subscribeToToday(listener);

    jest.advanceTimersByTime(hours * HOUR - 1);
    expect(listener).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("tells subscribers on a return to the foreground, with no timer run", async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToToday(listener);

    await app.leaveUntil(NEXT_MORNING);

    expect(listener).toHaveBeenCalled();
    expect(today()).toBe("2026-05-05");
    unsubscribe();
  });

  it("waits for the midnight after a return, not one counted before it", async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToToday(listener);
    await app.leaveUntil(NEXT_MORNING);
    listener.mockClear();

    // The timer set at 21:00 for three hours on would fire at 11:00.
    jest.advanceTimersByTime(16 * HOUR - 1);
    expect(listener).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });

  it("holds one listener and one timer, and lets go of both", () => {
    const first = subscribeToToday(jest.fn());
    const second = subscribeToToday(jest.fn());
    expect(app.listenerCount()).toBe(1);
    expect(jest.getTimerCount()).toBe(1);

    first();
    expect(app.listenerCount()).toBe(1);
    expect(jest.getTimerCount()).toBe(1);

    second();
    expect(app.listenerCount()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("starts again after the last subscriber left", () => {
    subscribeToToday(jest.fn())();
    const listener = jest.fn();
    const unsubscribe = subscribeToToday(listener);
    jest.advanceTimersByTime(3 * HOUR);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});

describe("onReturnOnNewDay", () => {
  it("tells of a return the next day", async () => {
    const listener = jest.fn();
    const stop = onReturnOnNewDay(listener);

    await app.leaveUntil(NEXT_MORNING);

    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    expect(app.listenerCount()).toBe(0);
  });

  it("tells once for each time the app was left", async () => {
    const listener = jest.fn();
    const stop = onReturnOnNewDay(listener);
    await app.leaveUntil(NEXT_MORNING);

    // The next midnight passes with the app open.
    await app.moveTo("inactive");
    jest.setSystemTime(new Date(2026, 4, 6, 0, 5));
    await app.moveTo("active");

    expect(listener).toHaveBeenCalledTimes(1);
    stop();
  });

  it("is silent on a return the same day", async () => {
    const listener = jest.fn();
    const stop = onReturnOnNewDay(listener);
    await app.leaveUntil(new Date(2026, 4, 4, 23, 0));
    expect(listener).not.toHaveBeenCalled();
    stop();
  });

  it("is silent when midnight passes with the app open", async () => {
    const listener = jest.fn();
    const stop = onReturnOnNewDay(listener);

    // iOS goes inactive and back for Control Center, without leaving.
    await app.moveTo("inactive");
    jest.setSystemTime(NEXT_MORNING);
    await app.moveTo("active");
    // And leaving afterwards is leaving on the new day.
    await app.leaveUntil(new Date(2026, 4, 5, 9, 0));

    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});

it("isToday follows the clock", () => {
  expect(isToday("2026-05-04")).toBe(true);
  jest.setSystemTime(NEXT_MORNING);
  expect(isToday("2026-05-04")).toBe(false);
  expect(isToday("2026-05-05")).toBe(true);
  expect(isToday("")).toBe(false);
});
