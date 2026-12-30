import { loadFlowDays } from "@/db/flowDays";
import { refreshPredictions } from "@/services/cyclePredictions";
import { useData, usePredictedCycle } from "@/stores/calendar-storage";
import { startOfLocalDay } from "@/utils/dates";

/**
 * Brings the flow Days, the forecast and its reminders up to date after a
 * saved Day moved the flow.
 *
 * Not the database-change signal: the day view reloads its open Day on that
 * one, which would race the edit in progress.
 */
export async function followSavedFlow(): Promise<void> {
  try {
    useData.getState().setData(await loadFlowDays());
    usePredictedCycle
      .getState()
      .setPredictedCycle(await refreshPredictions(startOfLocalDay()));
  } catch {
    // Without the error, whose message can carry the query's values.
    console.error("Could not refresh the forecast");
  }
}
