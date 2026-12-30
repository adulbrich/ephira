import { loadFlowDays } from "@/db/flowDays";
import { savePredictions } from "@/db/operations/predictionSnapshots";
import { readCyclePredictionChoice, readTrackingMode } from "@/db/preferences";
import { TRACKING_MODES } from "@/constants/Settings";
import type { PredictedDate } from "@/constants/Interfaces";
import {
  generatePredictions,
  hasEnoughCyclesForPrediction,
} from "@/services/cyclePredictionLogic";
import { NotificationService } from "@/services/notificationService";
import { createTaskQueue } from "@/utils/taskQueue";

const enqueue = createTaskQueue();

/**
 * Generates predictions and reconciles them against what is already stored,
 * so that running it twice changes nothing.
 *
 * generatePredictions was extracted as pure and is well tested; the write
 * amplification defect lived entirely in how its result was persisted at the
 * call site, where no test reached. Predict and persist are one operation
 * here, with a name, so there is somewhere for that test to go.
 *
 * `referenceDay` is a required parameter. It is both what counts as "today"
 * for the prediction and the date the resulting snapshots are stamped with,
 * which keeps those two from disagreeing across a timezone boundary.
 *
 * Three things gate it, and every screen gets its forecast here, so this is
 * the one place they have to hold. With Predictions turned off, or in
 * pregnancy mode, it forecasts nothing, clears the reminders and leaves the
 * snapshots alone: those already made still measure accuracy. With fewer
 * complete Cycles than prediction needs it forecasts nothing, whatever the
 * user chose.
 *
 * That last empty forecast is reconciled like any other: today's unmeasured
 * snapshots are retracted and the reminders scheduled from an earlier
 * forecast are cleared. Returning early instead left both behind when the
 * data stopped supporting them.
 *
 * Notification scheduling is best effort: a user who declined the permission
 * still gets their predictions.
 *
 * One runs at a time. Several mounted screens refresh on the same
 * database-change signal, and two at once both inserted the same snapshot, so
 * one failed. In order, the last to finish is also the one that read last.
 */
export function refreshPredictions(
  referenceDay: Date,
): Promise<PredictedDate[]> {
  return enqueue(() => refresh(referenceDay));
}

async function refresh(referenceDay: Date): Promise<PredictedDate[]> {
  if (
    !(await readCyclePredictionChoice()) ||
    (await readTrackingMode()) === TRACKING_MODES.PREGNANCY
  ) {
    // Not an empty schedule, which would leave them when the permission or the
    // reminder settings stand in the way.
    await NotificationService.clearAllPredictionNotifications();
    return [];
  }

  const flowDays = await loadFlowDays();

  const predictions = hasEnoughCyclesForPrediction(flowDays)
    ? generatePredictions(flowDays, { referenceDate: referenceDay })
    : [];

  await savePredictions(predictions, referenceDay);

  try {
    await NotificationService.scheduleAllPredictionNotifications(predictions);
  } catch (error) {
    console.error("Error scheduling prediction notifications:", error);
  }

  return predictions;
}
