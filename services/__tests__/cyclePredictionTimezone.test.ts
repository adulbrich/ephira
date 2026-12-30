/**
 * @jest-environment ./__tests__/helpers/timeZoneEnvironment.js
 */
import type { DayData } from "@/constants/Interfaces";
import { generatePredictions } from "@/services/cyclePredictionLogic";

/**
 * Predicted dates are calendar days, the same ones in every zone. Formatting a
 * local midnight with toISOString dated them all a day early east of UTC. West
 * of UTC that formatting happened to be right, so those cases hold the line
 * against a fix that only moves the error.
 *
 * Each block first asserts that its zone took, so no case can pass by running
 * in another one.
 */

declare const setTimeZone: (zone: string) => void;

/** Whole days on from an ISO date, counted in UTC so no zone can move them. */
const daysAfter = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

/** Three Cycles of four flow Days, 28 days apart, the last on `lastStart`. */
const threeCycles = (lastStart: string): DayData[] =>
  [-56, -28, 0].flatMap((cycle) =>
    [0, 1, 2, 3].map((flowDay) => ({
      id: cycle + flowDay,
      date: daysAfter(lastStart, cycle + flowDay),
      flow_intensity: 3,
    })),
  );

const datesOf = (predictions: { date: string }[]) =>
  predictions.map((prediction) => prediction.date);

describe.each([
  ["Pacific/Kiritimati", "2026-03-14T10:00:00.000Z"],
  ["Europe/Berlin", "2026-03-14T23:00:00.000Z"],
  ["UTC", "2026-03-15T00:00:00.000Z"],
  ["America/Los_Angeles", "2026-03-15T07:00:00.000Z"],
])("predicted dates in %s", (zone, midnightOnMarch15) => {
  beforeAll(() => setTimeZone(zone));

  it("is running in that zone, or the rest proves nothing", () => {
    expect(new Date(2026, 2, 15).toISOString()).toBe(midnightOnMarch15);
  });

  it("start 28 days after the last Cycle did", () => {
    const predictions = generatePredictions(threeCycles("2026-02-26"), {
      referenceDate: new Date(2026, 2, 15),
    });

    expect(datesOf(predictions)).toEqual([
      "2026-03-26",
      "2026-03-27",
      "2026-03-28",
      "2026-03-29",
      "2026-04-23",
      "2026-04-24",
      "2026-04-25",
      "2026-04-26",
      "2026-05-21",
      "2026-05-22",
      "2026-05-23",
      "2026-05-24",
    ]);
  });
});

// Beirut and Santiago change at midnight, so the changed day has no 00:00.
describe.each([
  {
    zone: "Europe/Berlin",
    changesOn: [2026, 9, 25] as const,
    noon: "2026-10-25T11:00:00.000Z",
    hours: 25,
    lastStart: "2026-09-26",
    predicted: ["2026-10-24", "2026-10-25", "2026-10-26", "2026-10-27"],
  },
  {
    zone: "Asia/Beirut",
    changesOn: [2026, 2, 29] as const,
    noon: "2026-03-29T09:00:00.000Z",
    hours: 23,
    lastStart: "2026-02-27",
    predicted: ["2026-03-27", "2026-03-28", "2026-03-29", "2026-03-30"],
  },
  {
    zone: "America/Los_Angeles",
    changesOn: [2026, 2, 8] as const,
    noon: "2026-03-08T19:00:00.000Z",
    hours: 23,
    lastStart: "2026-02-06",
    predicted: ["2026-03-06", "2026-03-07", "2026-03-08", "2026-03-09"],
  },
  {
    zone: "America/Santiago",
    changesOn: [2026, 8, 6] as const,
    noon: "2026-09-06T15:00:00.000Z",
    hours: 23,
    lastStart: "2026-08-07",
    predicted: ["2026-09-04", "2026-09-05", "2026-09-06", "2026-09-07"],
  },
])("a predicted Cycle over the $hours hour day in $zone", (example) => {
  const [year, month, date] = example.changesOn;

  beforeAll(() => setTimeZone(example.zone));

  it("is in that zone, over a day of that length, or the rest proves nothing", () => {
    const start = new Date(year, month, date).getTime();
    const end = new Date(year, month, date + 1).getTime();

    // Berlin's day is 23 hours long on Beirut's date too, so length alone
    // does not tell the zones apart.
    expect(new Date(year, month, date, 12).toISOString()).toBe(example.noon);
    expect((end - start) / (60 * 60 * 1000)).toBe(example.hours);
  });

  it("neither skips nor repeats a day", () => {
    const predictions = generatePredictions(threeCycles(example.lastStart), {
      referenceDate: new Date(year, month, date - 7),
      maxFutureCycles: 1,
    });

    expect(datesOf(predictions)).toEqual(example.predicted);
  });
});
