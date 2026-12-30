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
  readCalendarFilters,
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
  // Whoever sets it has seen where it stands, and no repair may undo it.
  await acknowledgeRestoredPredictions();

  const nextFilters = await changeFilters(
    filters,
    choice ? { add: PREDICTION_FILTER } : { remove: PREDICTION_FILTER },
  );

  const predictions = await refreshPredictions(referenceDay);

  return { choice, filters: nextFilters, predictions };
}

const RESTORING = "restoring";
const NOTICE_PENDING = "notice-pending";
const REPAIR_DONE = "true";

/**
 * Turns Predictions back on where an older version turned them off, once per
 * install.
 *
 * From late 2025 up to 1.4.0, opening Settings with too few complete Cycles
 * stored the choice as off, and nothing recorded who had written it. "Off"
 * with too few Cycles is nearly always that write, and with enough it may be
 * the user's own, so only the first is turned back on. It can still have been
 * chosen, on 1.5.0 above all, so the user is told
 * (`hooks/useRestoredPredictionsNotice.ts`).
 *
 * The marker says a restore has begun before anything changes, so one cut short
 * is finished, and told, at the next launch. A new install gets the marker too:
 * a later "off" there is the user's.
 */
async function repairRevokedChoice(): Promise<void> {
  const marker = await getSetting(SettingsKeys.revokedPredictionChoiceRepaired);
  if (marker && marker.value !== RESTORING) return;

  const restore =
    marker?.value === RESTORING ||
    (!(await readCyclePredictionChoice()) &&
      !(await loadPredictionAvailability()).hasEnough);

  if (restore) {
    await insertSetting(
      SettingsKeys.revokedPredictionChoiceRepaired,
      RESTORING,
    );
    await changeFilters(await readCalendarFilters(), {
      add: PREDICTION_FILTER,
    });
    await insertSetting(SettingsKeys.cyclePredictions, JSON.stringify(true));
  }

  await insertSetting(
    SettingsKeys.revokedPredictionChoiceRepaired,
    restore ? NOTICE_PENDING : REPAIR_DONE,
  );
}

/** Whether the repair turned Predictions back on and the user has yet to know. */
export async function predictionsWereRestored(): Promise<boolean> {
  try {
    const marker = await getSetting(
      SettingsKeys.revokedPredictionChoiceRepaired,
    );
    return marker?.value === NOTICE_PENDING;
  } catch {
    return false; // still pending at the next launch
  }
}

/** The user knows that Predictions were turned back on. */
export async function acknowledgeRestoredPredictions(): Promise<void> {
  try {
    await insertSetting(
      SettingsKeys.revokedPredictionChoiceRepaired,
      REPAIR_DONE,
    );
  } catch {
    // Said again at the next launch, which beats never having been said.
    console.error("Could not record that the notice was read");
  }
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
