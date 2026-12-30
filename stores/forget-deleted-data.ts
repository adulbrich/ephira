import { loadThemeColor, loadTrackingMode } from "@/db/preferences";
import { loadPredictionPreferences } from "@/services/predictionAvailability";
import {
  useCalendarFilters,
  useData,
  useDatabaseChangeNotifier,
  usePredictedCycle,
  usePredictionChoice,
  useSelectedDate,
  useThemeColor,
  useTrackingMode,
} from "@/stores/calendar-storage";
import {
  useContractionTimerStore,
  usePregnancyAppointments,
  usePregnancySelectedDate,
} from "@/stores/pregnancy-storage";

/**
 * Empties what the stores drew from the data Delete Data has deleted. Its
 * callers run it unless the failure says the database step rolled back: the
 * step runs even when another failed. The stores outlive every screen, so
 * remounting the screens does not reach them.
 *
 * Preferences are read back as a launch reads them. Left as they were,
 * Settings would write them whole into the emptied table on the next change,
 * and a calendar filter can name a custom symptom. The shell hydrates these
 * stores only once, when migrations finish; neither the restart nor the
 * remount after the lock runs that again.
 */
export async function forgetDeletedData() {
  useSelectedDate.getState().setDate("");
  useData.getState().setData([]);
  usePredictedCycle.getState().setPredictedCycle([]);
  usePredictedCycle.getState().setPredictedMarkedDates({});

  const pregnancyDay = usePregnancySelectedDate.getState();
  pregnancyDay.setDate("");
  pregnancyDay.setKicks(0);
  pregnancyDay.setSymptoms([]);
  pregnancyDay.setMoods([]);
  pregnancyDay.setNotes("");
  usePregnancyAppointments.getState().setAppointments([]);
  useContractionTimerStore.setState({
    isRunning: false,
    startAt: null,
    lastDurationMs: null,
  });

  // The loaders a launch uses, which fall back to the default on a failed
  // read and write the JSON defaults down as a launch does.
  const [mode, theme, predictions] = await Promise.all([
    loadTrackingMode(),
    loadThemeColor(),
    loadPredictionPreferences(),
  ]);
  useTrackingMode.getState().setTrackingMode(mode);
  useThemeColor.getState().setThemeColor(theme);
  usePredictionChoice.getState().setPredictionChoice(predictions.choice);
  useCalendarFilters.getState().setSelectedFilters(predictions.filters);

  useDatabaseChangeNotifier.getState().setDatabaseChange(Date.now().toString());
}
