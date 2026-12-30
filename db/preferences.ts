import { getSetting, insertSetting } from "@/db/operations/settings";
import { PREDICTION_FILTER } from "@/db/selectedFilters";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";

/**
 * Durable preferences, with their defaults.
 *
 * These loaders exist because a Zustand store's initial value is a lie until
 * something hydrates it, and a store that is only hydrated by one screen is
 * not safe to read from any other. `predictionChoice` initialised to `false`
 * and was loaded by the Calendar tab alone, so a user who cold-started into
 * the Cycle tab was told predictions were off while their stored setting said
 * on. Hydration belongs in the app shell; the default belongs here, where it
 * can be tested.
 */

/** Predictions are on unless the user has turned them off. */
export const DEFAULT_CYCLE_PREDICTION_CHOICE = true;

/**
 * What a new user sees on the calendar before they choose. The Prediction
 * filter is in it because the choice above is on: the calendar draws a forecast
 * only with both.
 */
export const DEFAULT_CALENDAR_FILTERS = [
  "Flow",
  "Any Birth Control",
  PREDICTION_FILTER,
] as const;

/** The colour a new user starts with. */
export const DEFAULT_THEME_COLOR = "purple";

/**
 * Reads a stored string setting, or the fallback when there is none, it is
 * empty, or it cannot be read.
 *
 * Unlike the JSON preferences below, the default is not written down. These
 * never have been, and every reader already takes a missing theme or mode to
 * mean the default, so there is no second reader to disagree with.
 */
async function loadStringSetting(
  key: string,
  fallback: string,
): Promise<string> {
  try {
    return (await getSetting(key))?.value || fallback;
  } catch (error) {
    console.error(`Could not load the ${key} preference:`, error);
    return fallback;
  }
}

/** The theme colour the user chose, or the one a new user starts with. */
export function loadThemeColor(): Promise<string> {
  return loadStringSetting(SettingsKeys.theme, DEFAULT_THEME_COLOR);
}

/**
 * The tracking mode, for the forecast. It rejects when the mode cannot be
 * read: taking the default would schedule period reminders in pregnancy mode.
 */
export async function readTrackingMode(): Promise<string> {
  return (
    (await getSetting(SettingsKeys.trackingMode))?.value || TRACKING_MODES.CYCLE
  );
}

/** The tracking mode on record, which is cycle tracking until chosen. */
export function loadTrackingMode(): Promise<string> {
  return loadStringSetting(SettingsKeys.trackingMode, TRACKING_MODES.CYCLE);
}

/**
 * The stored value, or `undefined` when there is none or it will not parse.
 * Rejects when it cannot be read.
 */
async function readJsonSetting<T>(
  key: string,
  isValid: (value: unknown) => value is T,
): Promise<T | undefined> {
  const stored = await getSetting(key);
  if (stored?.value === undefined || stored?.value === null) return undefined;

  try {
    const parsed: unknown = JSON.parse(stored.value);
    return isValid(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Reads a stored JSON setting, writing the default down if there is none.
 *
 * A default that is never persisted is not a choice on record: every read has
 * to re-derive it, and two readers can disagree about what it is.
 *
 * A stored value that will not parse falls back to the default rather than
 * throwing. It is a corrupt preference, not a reason to fail a screen, and
 * the previous inline versions of this would have rejected inside an effect.
 *
 * So does a value that cannot be read at all. The caller is the app shell,
 * which has no useful way to handle a rejection from a preference read.
 */
async function loadJsonSetting<T>(
  key: string,
  fallback: T,
  isValid: (value: unknown) => value is T,
): Promise<T> {
  try {
    const stored = await readJsonSetting(key, isValid);
    if (stored !== undefined) return stored;

    await insertSetting(key, JSON.stringify(fallback));
    return fallback;
  } catch (error) {
    // A preference that cannot be read is not a reason to leave a promise
    // unhandled. These are called from the app shell, so a rejection surfaced
    // as an uncaught error before anything had rendered. Same view this
    // already took of a value that will not parse.
    console.error(`Could not load the ${key} preference:`, error);
    return fallback;
  }
}

export function loadCyclePredictionChoice(): Promise<boolean> {
  return loadJsonSetting(
    SettingsKeys.cyclePredictions,
    DEFAULT_CYCLE_PREDICTION_CHOICE,
    (value): value is boolean => typeof value === "boolean",
  );
}

/**
 * The same choice, for the forecast rather than for a screen. It rejects when
 * the choice cannot be read: taking the default would schedule reminders for
 * someone who turned Predictions off.
 */
export async function readCyclePredictionChoice(): Promise<boolean> {
  const stored = await getSetting(SettingsKeys.cyclePredictions);
  // Only a stored "false" is off, as in loadCyclePredictionChoice.
  return stored?.value !== JSON.stringify(false);
}

const isFilterList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export function loadCalendarFilters(): Promise<string[]> {
  return loadJsonSetting<string[]>(
    SettingsKeys.calendarFilters,
    [...DEFAULT_CALENDAR_FILTERS],
    isFilterList,
  );
}

/**
 * The same list, for a caller that writes it back. It rejects when the list
 * cannot be read: the default would replace what the user selected.
 */
export async function readCalendarFilters(): Promise<string[]> {
  return (
    (await readJsonSetting(SettingsKeys.calendarFilters, isFilterList)) ?? [
      ...DEFAULT_CALENDAR_FILTERS,
    ]
  );
}
