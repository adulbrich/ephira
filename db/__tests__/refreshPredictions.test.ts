import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import { insertDay } from "@/db/operations/days";
import {
  checkPredictionAccuracy,
  getPredictionAccuracy,
  savePredictions,
} from "@/db/operations/predictionSnapshots";
import * as settings from "@/db/operations/settings";
import { predictionSnapshots } from "@/db/schema";
import { refreshPredictions } from "@/services/cyclePredictions";
import { loadPredictionAvailability } from "@/services/predictionAvailability";
import {
  getTestDatabase,
  resetTestDatabase,
} from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

const mockScheduleNotifications = jest.fn();
const mockClearNotifications = jest.fn();
jest.mock("@/services/notificationService", () => ({
  NotificationService: {
    scheduleAllPredictionNotifications: (...args: unknown[]) =>
      mockScheduleNotifications(...args),
    clearAllPredictionNotifications: () => mockClearNotifications(),
  },
}));

const REFERENCE_DAY = new Date(2026, 2, 15);

const stored = () =>
  getTestDatabase()
    .select()
    .from(predictionSnapshots)
    .orderBy(
      predictionSnapshots.prediction_made_date,
      predictionSnapshots.predicted_date,
    )
    .all();

/** Two clean cycles, enough for a prediction. */
async function logTwoCycles() {
  for (const date of ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]) {
    await insertDay(date, 3, REFERENCE_DAY);
  }
  for (const date of ["2026-01-29", "2026-01-30", "2026-01-31", "2026-02-01"]) {
    await insertDay(date, 3, REFERENCE_DAY);
  }
}

beforeEach(() => {
  resetTestDatabase();
  mockScheduleNotifications.mockReset();
  mockClearNotifications.mockReset();
});

describe("refreshPredictions", () => {
  it("predicts nothing when no flow has been logged", async () => {
    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("predicts nothing from a single incomplete cycle", async () => {
    await insertDay("2026-03-01", 2, new Date(2026, 0, 1));

    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);
  });

  it("predicts nothing until enough complete cycles are logged", async () => {
    // One complete cycle is enough for generatePredictions to forecast, but
    // not for Prediction Availability. The screens gate on the choice, so
    // this is where availability has to hold.
    for (const date of ["2026-03-01", "2026-03-02", "2026-03-03"]) {
      await insertDay(date, 3, REFERENCE_DAY);
    }

    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);
    expect(stored()).toEqual([]);
  });

  it("retracts today's forecast and clears its reminders when the data stops supporting it", async () => {
    await logTwoCycles();
    expect((await refreshPredictions(REFERENCE_DAY)).length).toBeGreaterThan(0);

    // Take the second cycle's flow back off, leaving one complete cycle.
    for (const date of [
      "2026-01-29",
      "2026-01-30",
      "2026-01-31",
      "2026-02-01",
    ]) {
      await insertDay(date, 0, REFERENCE_DAY);
    }

    expect((await loadPredictionAvailability()).hasEnough).toBe(false);
    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);
    expect(stored()).toEqual([]);
    expect(mockScheduleNotifications).toHaveBeenLastCalledWith([]);
  });

  it("returns future predictions and stores them", async () => {
    await logTwoCycles();

    const predictions = await refreshPredictions(REFERENCE_DAY);

    expect(predictions.length).toBeGreaterThan(0);
    expect(stored().length).toBe(predictions.length);
  });

  it("only predicts dates after the reference day", async () => {
    await logTwoCycles();

    const predictions = await refreshPredictions(REFERENCE_DAY);

    for (const prediction of predictions) {
      expect(prediction.date > "2026-03-15").toBe(true);
    }
  });

  it("running it twice changes nothing", async () => {
    await logTwoCycles();

    await refreshPredictions(REFERENCE_DAY);
    const afterFirst = stored();

    await refreshPredictions(REFERENCE_DAY);

    expect(stored()).toEqual(afterFirst);
  });

  it("survives being called on every calendar tap", async () => {
    await logTwoCycles();

    for (let tap = 0; tap < 20; tap++) {
      await refreshPredictions(REFERENCE_DAY);
    }
    const afterMany = stored();

    await refreshPredictions(REFERENCE_DAY);

    expect(stored()).toEqual(afterMany);
  });

  it("stamps the snapshots with the reference day it was given", async () => {
    await logTwoCycles();

    await refreshPredictions(REFERENCE_DAY);

    for (const row of stored()) {
      expect(row.prediction_made_date).toBe("2026-03-15");
    }
  });

  it("writes a new generation on a later day", async () => {
    await logTwoCycles();

    await refreshPredictions(REFERENCE_DAY);
    const firstGeneration = stored().length;

    await refreshPredictions(new Date(2026, 2, 16));

    expect(new Set(stored().map((row) => row.prediction_made_date))).toEqual(
      new Set(["2026-03-15", "2026-03-16"]),
    );
    expect(stored().length).toBeGreaterThan(firstGeneration);
  });

  it("schedules notifications for what it predicted", async () => {
    await logTwoCycles();

    const predictions = await refreshPredictions(REFERENCE_DAY);

    expect(mockScheduleNotifications).toHaveBeenCalledWith(predictions);
  });

  it("clears reminders when there is nothing to predict", async () => {
    await refreshPredictions(REFERENCE_DAY);

    expect(mockScheduleNotifications).toHaveBeenCalledWith([]);
  });

  it("still returns its predictions if scheduling notifications fails", async () => {
    await logTwoCycles();
    mockScheduleNotifications.mockRejectedValueOnce(
      new Error("no notification permission"),
    );

    const predictions = await refreshPredictions(REFERENCE_DAY);

    expect(predictions.length).toBeGreaterThan(0);
  });

  it("stores one forecast when two screens refresh at once", async () => {
    await logTwoCycles();

    const [first, second] = await Promise.all([
      refreshPredictions(REFERENCE_DAY),
      refreshPredictions(REFERENCE_DAY),
    ]);

    expect(second).toEqual(first);
    expect(stored().length).toBe(first.length);
  });

  it("finishes one refresh before the next starts", async () => {
    await logTwoCycles();
    const events: string[] = [];
    mockScheduleNotifications.mockImplementation(async () => {
      events.push("start");
      await new Promise((resolve) => setImmediate(resolve));
      events.push("end");
    });

    await Promise.all([
      refreshPredictions(REFERENCE_DAY),
      refreshPredictions(REFERENCE_DAY),
    ]);

    expect(events).toEqual(["start", "end", "start", "end"]);
  });
});

describe("refreshPredictions over snapshots 1.5.0 dated a day early", () => {
  // What 1.5.0 stored east of UTC for the Cycle these Days predict from the
  // 26th to the 29th.
  const SHIFTED = ["2026-03-25", "2026-03-26", "2026-03-27", "2026-03-28"];
  const YESTERDAY = new Date(2026, 2, 14);

  const datesMadeOn = (madeOn: string) =>
    stored()
      .filter((row) => row.prediction_made_date === madeOn)
      .map((row) => row.predicted_date);

  beforeEach(async () => {
    await logTwoCycles();
    const shifted = SHIFTED.map((date) => ({ date, confidence: 30 }));
    await savePredictions(shifted, YESTERDAY);
    await savePredictions(shifted, REFERENCE_DAY);
  });

  it("redates today's and leaves the earlier ones as they were made", async () => {
    await refreshPredictions(REFERENCE_DAY);

    expect(datesMadeOn("2026-03-15").slice(0, 5)).toEqual([
      "2026-03-26",
      "2026-03-27",
      "2026-03-28",
      "2026-03-29",
      "2026-04-23",
    ]);
    expect(datesMadeOn("2026-03-14")).toEqual(SHIFTED);
  });

  it("counts an earlier one as a miss only once its Day is known to have no flow", async () => {
    await refreshPredictions(REFERENCE_DAY);

    for (const date of ["2026-03-26", "2026-03-27", "2026-03-28"]) {
      await checkPredictionAccuracy(date, true, REFERENCE_DAY);
    }
    expect(await getPredictionAccuracy()).toEqual({
      totalChecked: 6,
      totalCorrect: 6,
      accuracyPercentage: 100,
    });

    await checkPredictionAccuracy("2026-03-25", false, REFERENCE_DAY);
    expect(await getPredictionAccuracy()).toEqual({
      totalChecked: 7,
      totalCorrect: 6,
      accuracyPercentage: 86,
    });
  });
});

describe("refreshPredictions with Predictions turned off", () => {
  beforeEach(async () => {
    await logTwoCycles();
    await settings.insertSetting(SettingsKeys.cyclePredictions, "false");
  });
  afterEach(() => jest.restoreAllMocks());

  it("forecasts nothing, writes no snapshot and clears the reminders", async () => {
    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);

    expect(stored()).toEqual([]);
    expect(mockClearNotifications).toHaveBeenCalled();
    expect(mockScheduleNotifications).not.toHaveBeenCalled();
  });

  it("keeps the snapshots made while they were on", async () => {
    await settings.insertSetting(SettingsKeys.cyclePredictions, "true");
    await refreshPredictions(REFERENCE_DAY);
    const made = stored();
    await settings.insertSetting(SettingsKeys.cyclePredictions, "false");

    await refreshPredictions(REFERENCE_DAY);

    expect(made.length).toBeGreaterThan(0);
    expect(stored()).toEqual(made);
  });

  it("does not take a choice it cannot read for on", async () => {
    jest
      .spyOn(settings, "getSetting")
      .mockRejectedValueOnce(new Error("disk I/O error"));

    await expect(refreshPredictions(REFERENCE_DAY)).rejects.toThrow(
      "disk I/O error",
    );

    expect(stored()).toEqual([]);
    expect(mockScheduleNotifications).not.toHaveBeenCalled();
    expect(mockClearNotifications).not.toHaveBeenCalled();
  });
});

describe("refreshPredictions in pregnancy mode", () => {
  const setMode = (mode: string) =>
    settings.insertSetting(SettingsKeys.trackingMode, mode);

  beforeEach(async () => {
    await logTwoCycles();
    await setMode(TRACKING_MODES.PREGNANCY);
  });

  it("forecasts nothing, writes no snapshot and clears the reminders", async () => {
    expect(await refreshPredictions(REFERENCE_DAY)).toEqual([]);
    expect(stored()).toEqual([]);
    expect(mockScheduleNotifications).not.toHaveBeenCalled();
    expect(mockClearNotifications).toHaveBeenCalledTimes(1);
  });

  it("forecasts and schedules again back in cycle mode", async () => {
    await refreshPredictions(REFERENCE_DAY);
    await setMode(TRACKING_MODES.CYCLE);

    const predictions = await refreshPredictions(REFERENCE_DAY);

    expect(predictions.length).toBeGreaterThan(0);
    expect(mockScheduleNotifications).toHaveBeenCalledWith(predictions);
  });
});
