import type { DayData, PredictedDate } from "@/constants/Interfaces";
import { CYCLE_PREDICTION_CONSTANTS } from "@/constants/CyclePrediction";
import {
  countCompleteCycles,
  hasEnoughCyclesForPrediction,
} from "@/services/cyclePredictionLogic";
import { refreshPredictions } from "@/services/cyclePredictions";
import { loadFlowDays } from "@/db/flowDays";
import { PREDICTION_FILTER, changeFilters } from "@/db/selectedFilters";
import { getSetting, insertSetting } from "@/db/operations/settings";
import {
  loadCalendarFilters,
  loadCyclePredictionChoice,
  readCyclePredictionChoice,
} from "@/db/preferences";
import { SettingsKeys } from "@/constants/Settings";

/** Whether the logged Days support predicting, and what to tell the user. */
export type PredictionAvailability = {
  cycleCount: number;
  hasEnough: boolean;
  message: string;
};

/**
 * Whether Prediction is available, counted through the one definition.
 *
 * Pure, and takes the Days rather than reading them, so the sentence the user
 * sees can be asserted without a database. CONTEXT.md, Cycle: a Cycle counts
 * towards prediction only once it reaches MIN_CONSECUTIVE_DAYS, and that same
 * count is what gates predictions everywhere they are gated.
 */
export function predictionAvailability(
  flowDays: DayData[],
): PredictionAvailability {
  if (flowDays.length === 0) {
    return {
      cycleCount: 0,
      hasEnough: false,
      message: "No flow data logged yet. Start logging to enable predictions!",
    };
  }

  const cycleCount = countCompleteCycles(flowDays);
  const hasEnough = hasEnoughCyclesForPrediction(flowDays);

  if (hasEnough) {
    return {
      cycleCount,
      hasEnough,
      message: `Great! You have ${cycleCount} complete cycles logged.`,
    };
  }

  const needed =
    CYCLE_PREDICTION_CONSTANTS.MIN_CYCLES_FOR_PREDICTION - cycleCount;

  return {
    cycleCount,
    hasEnough,
    message: `You have ${cycleCount} cycle${cycleCount === 1 ? "" : "s"}. Log ${needed} more complete cycle${needed === 1 ? "" : "s"} for predictions.`,
  };
}

/**
 * Apply the user's choice: the durable preference, the filter list, the
 * forecast and its reminders move together. Turning it off refreshes too,
 * since that is what clears the reminders already scheduled.
 *
 * Only the user writes the choice, `repairRevokedChoice` aside. Data never
 * does: too few complete Cycles makes the forecast empty (see
 * `refreshPredictions`), it does not turn the choice off.
 */
export async function applyPredictionChoice({
  choice,
  filters,
  referenceDay,
}: {
  choice: boolean;
  filters: string[];
  referenceDay: Date;
}): Promise<{
  choice: boolean;
  filters: string[];
  predictions: PredictedDate[];
}> {
  await insertSetting(SettingsKeys.cyclePredictions, JSON.stringify(choice));

  const nextFilters = await changeFilters(
    filters,
    choice ? { add: PREDICTION_FILTER } : { remove: PREDICTION_FILTER },
  );

  const predictions = await refreshPredictions(referenceDay);

  return { choice, filters: nextFilters, predictions };
}

/**
 * Turns Predictions back on where an older version turned them off, once per
 * install.
 *
 * Up to 1.4.0, opening Settings with too few complete Cycles stored the choice
 * as off, and nothing recorded who had written it. The toggle was disabled
 * then too, so "off" with too few Cycles is that write, bar two cases: a user
 * who deleted Days after choosing it, or who chose it on 1.5.0. With enough
 * Cycles it may be the user's own, so it stays.
 *
 * The marker is written on a new install as well, where a later "off" is
 * always the user's, and last, so a repair cut short runs again.
 */
async function repairRevokedChoice(): Promise<void> {
  if (await getSetting(SettingsKeys.revokedPredictionChoiceRepaired)) return;

  if (
    !(await readCyclePredictionChoice()) &&
    !(await loadPredictionAvailability()).hasEnough
  ) {
    await changeFilters(await loadCalendarFilters(), {
      add: PREDICTION_FILTER,
    });
    await insertSetting(SettingsKeys.cyclePredictions, JSON.stringify(true));
  }

  await insertSetting(SettingsKeys.revokedPredictionChoiceRepaired, "true");
}

/**
 * The Prediction choice and the calendar filters, as a launch reads them.
 * Together, because the repair has to come before either. Never rejects.
 */
export async function loadPredictionPreferences(): Promise<{
  choice: boolean;
  filters: string[];
}> {
  try {
    await repairRevokedChoice();
  } catch {
    // Without the error, whose message can carry the query's values.
    console.error("Could not repair the stored Prediction choice");
  }

  const [choice, filters] = await Promise.all([
    loadCyclePredictionChoice(),
    loadCalendarFilters(),
  ]);
  return { choice, filters };
}

/** Prediction Availability for the Days logged now. */
export async function loadPredictionAvailability(): Promise<PredictionAvailability> {
  return predictionAvailability(await loadFlowDays());
}
