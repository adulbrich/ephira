import {
  acknowledgeRestoredPredictions,
  applyPredictionChoice,
  loadPredictionAvailability,
  loadPredictionPreferences,
  predictionAvailability,
  predictionsWereRestored,
} from "@/services/predictionAvailability";
import { SettingsKeys } from "@/constants/Settings";
import { insertDay } from "@/db/operations/days";
import * as settings from "@/db/operations/settings";
import { getAllDays } from "@/db/database";
import {
  DEFAULT_CALENDAR_FILTERS,
  loadCalendarFilters,
  loadCyclePredictionChoice,
} from "@/db/preferences";
import { PREDICTION_FILTER, changeFilters } from "@/db/selectedFilters";
import type { DayData } from "@/constants/Interfaces";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

jest.mock("@/services/notificationService", () => ({
  NotificationService: {
    scheduleAllPredictionNotifications: jest.fn(),
    clearAllPredictionNotifications: jest.fn(),
  },
}));

const REFERENCE_DAY = new Date(2026, 2, 15);

/** Two clean cycles, enough for a Prediction. */
async function logTwoCycles() {
  for (const date of ["2026-01-01", "2026-01-02", "2026-01-03", "2026-01-04"]) {
    await insertDay(date, 3, REFERENCE_DAY);
  }
  for (const date of ["2026-01-29", "2026-01-30", "2026-01-31", "2026-02-01"]) {
    await insertDay(date, 3, REFERENCE_DAY);
  }
}

/** Take the flow back off every Day, leaving the rows in place. */
async function clearAllFlow() {
  for (const day of await getAllDays()) {
    await insertDay(day.date, 0, REFERENCE_DAY);
  }
}

const flowDays = async (): Promise<DayData[]> =>
  (await getAllDays()).filter((day) => day.flow_intensity) as DayData[];

beforeEach(() => {
  resetTestDatabase();
});

describe("predictionAvailability", () => {
  it("says nothing is logged yet when there is no flow", () => {
    expect(predictionAvailability([])).toEqual({
      cycleCount: 0,
      hasEnough: false,
      message: "No flow data logged yet. Start logging to enable predictions!",
    });
  });

  it("counts complete cycles and says how many more are needed", async () => {
    for (const date of [
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
    ]) {
      await insertDay(date, 3, REFERENCE_DAY);
    }

    expect(predictionAvailability(await flowDays())).toEqual({
      cycleCount: 1,
      hasEnough: false,
      message: "You have 1 cycle. Log 1 more complete cycle for predictions.",
    });
  });

  it("pluralises both counts", async () => {
    // Two flow days is below MIN_CONSECUTIVE_DAYS, so it is not a Cycle yet.
    for (const date of ["2026-01-01", "2026-01-02"]) {
      await insertDay(date, 3, REFERENCE_DAY);
    }

    expect(predictionAvailability(await flowDays()).message).toBe(
      "You have 0 cycles. Log 2 more complete cycles for predictions.",
    );
  });

  it("is available once two complete cycles are logged", async () => {
    await logTwoCycles();

    expect(predictionAvailability(await flowDays())).toEqual({
      cycleCount: 2,
      hasEnough: true,
      message: "Great! You have 2 complete cycles logged.",
    });
  });

  it("counts through the one definition of a Cycle, markers included", async () => {
    // One eight-day run, split in two by a cycle start the user marked. Gap
    // detection alone sees one Cycle; the shared definition sees two.
    for (const date of [
      "2026-01-01",
      "2026-01-02",
      "2026-01-03",
      "2026-01-04",
      "2026-01-05",
      "2026-01-06",
      "2026-01-07",
      "2026-01-08",
    ]) {
      await insertDay(date, 3, REFERENCE_DAY);
    }
    await insertDay("2026-01-05", 3, REFERENCE_DAY, undefined, true, false);

    expect(predictionAvailability(await flowDays()).cycleCount).toBe(2);
  });
});

describe("applyPredictionChoice", () => {
  it("turning it on records the choice and adds the filter", async () => {
    await logTwoCycles();

    const result = await applyPredictionChoice({
      choice: true,
      filters: ["Flow"],
      referenceDay: REFERENCE_DAY,
    });

    expect(result.filters).toEqual(["Flow", PREDICTION_FILTER]);
    expect(await loadCyclePredictionChoice()).toBe(true);
    expect(await loadCalendarFilters()).toEqual(["Flow", PREDICTION_FILTER]);
    expect(result.predictions.length).toBeGreaterThan(0);
  });

  it("turning it off records the choice, drops the filter and clears the forecast", async () => {
    await logTwoCycles();
    const on = await changeFilters(["Flow"], { add: PREDICTION_FILTER });

    const result = await applyPredictionChoice({
      choice: false,
      filters: on,
      referenceDay: REFERENCE_DAY,
    });

    expect(result.filters).toEqual(["Flow"]);
    expect(result.predictions).toEqual([]);
    expect(await loadCyclePredictionChoice()).toBe(false);
    expect(await loadCalendarFilters()).toEqual(["Flow"]);
  });

  it("takes the filter out of a new install's list and puts it back once", async () => {
    const loaded = await loadCalendarFilters();
    expect(loaded).toContain(PREDICTION_FILTER);

    const off = await applyPredictionChoice({
      choice: false,
      filters: loaded,
      referenceDay: REFERENCE_DAY,
    });
    expect(off.filters).toEqual(["Flow", "Any Birth Control"]);
    expect(await loadCalendarFilters()).toEqual(off.filters);

    const on = await applyPredictionChoice({
      choice: true,
      filters: off.filters,
      referenceDay: REFERENCE_DAY,
    });
    expect(on.filters).toEqual([
      "Flow",
      "Any Birth Control",
      PREDICTION_FILTER,
    ]);
    expect(await loadCalendarFilters()).toEqual(on.filters);
  });
});

describe("loadPredictionAvailability", () => {
  it("reads availability without touching the choice or the filters", async () => {
    // Issue #305: a new install has nothing logged, and reading availability
    // used to save the choice as off.
    const availability = await loadPredictionAvailability();

    expect(availability.hasEnough).toBe(false);
    expect(await loadCyclePredictionChoice()).toBe(true);
    expect(await loadCalendarFilters()).toEqual([...DEFAULT_CALENDAR_FILTERS]);
  });

  it("leaves a choice the user made when the data stops supporting it", async () => {
    await logTwoCycles();
    await applyPredictionChoice({
      choice: true,
      filters: ["Flow"],
      referenceDay: REFERENCE_DAY,
    });

    await clearAllFlow();

    expect((await loadPredictionAvailability()).hasEnough).toBe(false);
    // Too little data gates what is shown; the choice is the user's.
    expect(await loadCyclePredictionChoice()).toBe(true);
    expect(await loadCalendarFilters()).toEqual(["Flow", PREDICTION_FILTER]);
  });
});

/** Issue #314: 1.4.0 stored "off" itself, when Settings opened with too few Cycles. */
describe("loading the preferences an older version left", () => {
  const storeRevoked = async () => {
    await settings.insertSetting(SettingsKeys.cyclePredictions, "false");
    await changeFilters(["Flow"], { remove: PREDICTION_FILTER });
  };

  it("turns Predictions back on, filter included, when too few Cycles are logged", async () => {
    await storeRevoked();

    expect(await loadPredictionPreferences()).toEqual({
      choice: true,
      filters: ["Flow", PREDICTION_FILTER],
    });
    expect(await loadCyclePredictionChoice()).toBe(true);
    expect(await loadCalendarFilters()).toEqual(["Flow", PREDICTION_FILTER]);
  });

  it("leaves them off once two Cycles exist, where the user could have chosen it", async () => {
    await logTwoCycles();
    await storeRevoked();

    expect(await loadPredictionPreferences()).toEqual({
      choice: false,
      filters: ["Flow"],
    });
  });

  it("leaves a choice made after the first launch", async () => {
    await loadPredictionPreferences();
    await storeRevoked();

    expect((await loadPredictionPreferences()).choice).toBe(false);
  });

  it("says nothing of it where it turned nothing back on", async () => {
    await loadPredictionPreferences();

    expect(await predictionsWereRestored()).toBe(false);
  });

  it("gives a new install the defaults and no filter it did not have", async () => {
    expect(await loadPredictionPreferences()).toEqual({
      choice: true,
      filters: [...DEFAULT_CALENDAR_FILTERS],
    });
  });

  it("leaves a stored list without the Prediction filter as it is", async () => {
    // What 1.5.0 wrote down for a new install, and what someone who turned
    // the filter off in the dialog has: the two look the same.
    await loadPredictionPreferences();
    await changeFilters(["Flow", "Any Birth Control"], {
      remove: PREDICTION_FILTER,
    });

    expect(await loadPredictionPreferences()).toEqual({
      choice: true,
      filters: ["Flow", "Any Birth Control"],
    });
    expect(await loadCalendarFilters()).toEqual(["Flow", "Any Birth Control"]);
  });

  it("says it turned them back on at every launch until the user has read it", async () => {
    await storeRevoked();
    await loadPredictionPreferences();
    await loadPredictionPreferences();
    expect(await predictionsWereRestored()).toBe(true);

    await acknowledgeRestoredPredictions();
    await loadPredictionPreferences();

    expect(await predictionsWereRestored()).toBe(false);
  });

  it("leaves them off when the user turns them off before reading it", async () => {
    await storeRevoked();
    await loadPredictionPreferences();
    await storeRevoked();

    expect((await loadPredictionPreferences()).choice).toBe(false);
  });

  it("counts one Cycle as too few", async () => {
    for (const date of ["2026-01-01", "2026-01-02", "2026-01-03"]) {
      await insertDay(date, 3, REFERENCE_DAY);
    }
    await storeRevoked();

    expect((await loadPredictionPreferences()).choice).toBe(true);
  });

  it("keeps the user's filters when the repair cannot read them", async () => {
    await storeRevoked();
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const { getSetting } = settings;
    let failed = false;
    const read = jest
      .spyOn(settings, "getSetting")
      .mockImplementation(async (name) => {
        if (name === SettingsKeys.calendarFilters && !failed) {
          failed = true;
          throw new Error("disk I/O error");
        }
        return getSetting(name);
      });

    expect((await loadPredictionPreferences()).filters).toEqual(["Flow"]);

    read.mockRestore();
    logged.mockRestore();
  });

  it("still says so when the first launch stopped before the last write", async () => {
    await storeRevoked();
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const { insertSetting } = settings;
    let choiceStored = false;
    const write = jest
      .spyOn(settings, "insertSetting")
      .mockImplementation(async (name, value) => {
        if (choiceStored) throw new Error("disk I/O error");
        await insertSetting(name, value);
        choiceStored = name === SettingsKeys.cyclePredictions;
      });
    await loadPredictionPreferences();
    write.mockRestore();
    logged.mockRestore();

    await loadPredictionPreferences();

    expect(await loadCyclePredictionChoice()).toBe(true);
    expect(await predictionsWereRestored()).toBe(true);
  });

  it("says nothing once the user has set the choice again", async () => {
    await storeRevoked();
    await loadPredictionPreferences();

    await applyPredictionChoice({
      choice: false,
      filters: ["Flow"],
      referenceDay: REFERENCE_DAY,
    });

    expect(await predictionsWereRestored()).toBe(false);
  });

  it("tries again at the next launch when the first one could not read", async () => {
    await storeRevoked();
    const logged = jest.spyOn(console, "error").mockImplementation(() => {});
    const read = jest
      .spyOn(settings, "getSetting")
      .mockRejectedValueOnce(new Error("disk I/O error"));

    expect((await loadPredictionPreferences()).choice).toBe(false);
    expect((await loadPredictionPreferences()).choice).toBe(true);

    read.mockRestore();
    logged.mockRestore();
  });
});
