import {
  DEFAULT_CALENDAR_FILTERS,
  DEFAULT_THEME_COLOR,
  loadCalendarFilters,
  loadCyclePredictionChoice,
  loadThemeColor,
  loadTrackingMode,
} from "@/db/preferences";
import { getSetting, insertSetting } from "@/db/operations/settings";
import * as settingsOperations from "@/db/operations/settings";
import { PREDICTION_FILTER } from "@/db/selectedFilters";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

beforeEach(() => {
  resetTestDatabase();
});

describe("loadCyclePredictionChoice", () => {
  it("returns what the user chose", async () => {
    await insertSetting(SettingsKeys.cyclePredictions, JSON.stringify(false));

    expect(await loadCyclePredictionChoice()).toBe(false);
  });

  it("defaults to on for a user who has never chosen", async () => {
    expect(await loadCyclePredictionChoice()).toBe(true);
  });

  it("writes the default down, so it is a choice on record", async () => {
    await loadCyclePredictionChoice();

    expect((await getSetting(SettingsKeys.cyclePredictions))?.value).toBe(
      JSON.stringify(true),
    );
  });

  it("does not overwrite an existing choice with the default", async () => {
    await insertSetting(SettingsKeys.cyclePredictions, JSON.stringify(false));

    await loadCyclePredictionChoice();

    expect((await getSetting(SettingsKeys.cyclePredictions))?.value).toBe(
      JSON.stringify(false),
    );
  });

  it("falls back to the default rather than throwing on a corrupt value", async () => {
    await insertSetting(SettingsKeys.cyclePredictions, "not json");

    expect(await loadCyclePredictionChoice()).toBe(true);
  });
});

describe("loadCalendarFilters", () => {
  it("returns what the user chose", async () => {
    await insertSetting(
      SettingsKeys.calendarFilters,
      JSON.stringify(["Flow", "Moods"]),
    );

    expect(await loadCalendarFilters()).toEqual(["Flow", "Moods"]);
  });

  it("defaults for a user who has never chosen, and writes it down", async () => {
    expect(await loadCalendarFilters()).toEqual([...DEFAULT_CALENDAR_FILTERS]);
    expect((await getSetting(SettingsKeys.calendarFilters))?.value).toBe(
      JSON.stringify(DEFAULT_CALENDAR_FILTERS),
    );
  });

  it("has a new install's calendar draw Predictions, on disk as in the store", async () => {
    // Issue #316: the choice was on and the filter was missing, so the
    // calendar drew no forecast until the user found the filter dialog.
    const loaded = await loadCalendarFilters();

    expect(loaded).toEqual(["Flow", "Any Birth Control", PREDICTION_FILTER]);
    expect(
      JSON.parse(
        (await getSetting(SettingsKeys.calendarFilters))?.value ?? "null",
      ),
    ).toEqual(loaded);
  });

  it("keeps an empty selection, which is a choice and not an absence", async () => {
    await insertSetting(SettingsKeys.calendarFilters, JSON.stringify([]));

    expect(await loadCalendarFilters()).toEqual([]);
  });

  it("falls back to the default rather than throwing on a corrupt value", async () => {
    await insertSetting(SettingsKeys.calendarFilters, "{not json");

    expect(await loadCalendarFilters()).toEqual([...DEFAULT_CALENDAR_FILTERS]);
  });
});

describe("loadThemeColor", () => {
  it("returns what the user chose", async () => {
    await insertSetting(SettingsKeys.theme, "pink");

    expect(await loadThemeColor()).toBe("pink");
  });

  it("defaults for a user who has never chosen, or stored nothing", async () => {
    expect(await loadThemeColor()).toBe(DEFAULT_THEME_COLOR);

    await insertSetting(SettingsKeys.theme, "");
    expect(await loadThemeColor()).toBe(DEFAULT_THEME_COLOR);
  });
});

describe("loadTrackingMode", () => {
  it("returns the mode on record", async () => {
    await insertSetting(SettingsKeys.trackingMode, TRACKING_MODES.PREGNANCY);

    expect(await loadTrackingMode()).toBe(TRACKING_MODES.PREGNANCY);
  });

  it("defaults to cycle tracking, for no mode or an empty one", async () => {
    expect(await loadTrackingMode()).toBe(TRACKING_MODES.CYCLE);

    await insertSetting(SettingsKeys.trackingMode, "");
    expect(await loadTrackingMode()).toBe(TRACKING_MODES.CYCLE);
  });
});

describe("when the database cannot be read", () => {
  // The app shell calls these before anything has rendered. A rejection there
  // is an uncaught error with nowhere to go, which is what happened on a fresh
  // install while the tables were still being created.
  const failing = () => {
    jest
      .spyOn(settingsOperations, "getSetting")
      .mockRejectedValue(new Error("no such table: settings"));
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("falls back to the default calendar filters rather than rejecting", async () => {
    failing();

    await expect(loadCalendarFilters()).resolves.toEqual([
      ...DEFAULT_CALENDAR_FILTERS,
    ]);
  });

  it("falls back to the default prediction choice rather than rejecting", async () => {
    failing();

    await expect(loadCyclePredictionChoice()).resolves.toBe(true);
  });

  it("falls back to the default theme and mode rather than rejecting", async () => {
    failing();

    await expect(loadThemeColor()).resolves.toBe(DEFAULT_THEME_COLOR);
    await expect(loadTrackingMode()).resolves.toBe(TRACKING_MODES.CYCLE);
  });
});
