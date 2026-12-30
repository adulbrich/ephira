/**
 * @jest-environment ./__tests__/helpers/timeZoneEnvironment.js
 */
import { getToday, onReturnOnNewDay, subscribeToToday } from "@/services/today";
import { formatAsISODate, startOfLocalDay } from "@/utils/dates";
import { recordAppState } from "@/__tests__/helpers/appState";

/**
 * A phone that changes zone while the app is open or in the background. The
 * day can move either way, and even when it does not, midnight does: a Date
 * for the old one reads as another day in the new zone.
 */

declare const setTimeZone: (zone: string) => void;

const at = (instant: string) => jest.useFakeTimers({ now: new Date(instant) });
const today = () => formatAsISODate(getToday());

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("goes back a day flying west", () => {
  setTimeZone("Europe/Berlin");
  at("2026-05-05T01:00:00Z");
  expect(new Date().getHours()).toBe(3);
  expect(today()).toBe("2026-05-05");

  setTimeZone("America/Los_Angeles");
  expect(new Date().getHours()).toBe(18);
  expect(today()).toBe("2026-05-04");
});

it("goes on a day flying east", () => {
  setTimeZone("America/Los_Angeles");
  at("2026-05-05T01:00:00Z");
  expect(new Date().getHours()).toBe(18);
  expect(today()).toBe("2026-05-04");

  setTimeZone("Asia/Tokyo");
  expect(new Date().getHours()).toBe(10);
  expect(today()).toBe("2026-05-05");
});

it.each([
  ["Europe/Berlin", 18, "America/New_York", 12],
  ["America/New_York", 12, "Europe/Berlin", 18],
])(
  "moves midnight when the zone goes from %s (%i:00) to %s and the date stays",
  (from, hourBefore, to, hourAfter) => {
    setTimeZone(from);
    at("2026-05-04T16:00:00Z");
    expect(new Date().getHours()).toBe(hourBefore);
    expect(today()).toBe("2026-05-04");

    setTimeZone(to);
    expect(new Date().getHours()).toBe(hourAfter);
    expect(today()).toBe("2026-05-04");
    expect(getToday()).toEqual(startOfLocalDay());
  },
);

it("takes a return in a zone where the date is another for a new day", async () => {
  setTimeZone("Europe/Berlin");
  at("2026-05-05T01:00:00Z");
  expect(new Date().getHours()).toBe(3);
  const app = recordAppState();
  const listener = jest.fn();
  const stop = onReturnOnNewDay(listener);

  await app.moveTo("background");
  setTimeZone("America/Los_Angeles");
  expect(new Date().getHours()).toBe(18);
  await app.moveTo("active");

  expect(listener).toHaveBeenCalledTimes(1);
  stop();
});

it("finds midnight the day after a day that had none", () => {
  // Beirut skips from 00:00 to 01:00 on 29 March 2026, so that day starts at
  // 01:00. Counting on from its start would put every later midnight there.
  setTimeZone("Asia/Beirut");
  at("2026-03-28T22:00:00Z");
  expect(new Date().getHours()).toBe(1);
  const listener = jest.fn();
  const unsubscribe = subscribeToToday(listener);

  jest.advanceTimersByTime(23 * 60 * 60 * 1000 - 1);
  expect(listener).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);

  expect(listener).toHaveBeenCalledTimes(1);
  expect(new Date().getHours()).toBe(0);
  unsubscribe();
});
