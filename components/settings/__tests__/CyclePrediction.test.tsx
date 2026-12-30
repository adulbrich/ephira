import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import CyclePredictions from "@/components/settings/CyclePrediction";
import { loadFlowDays } from "@/db/flowDays";
import { insertDay } from "@/db/operations/days";
import {
  DEFAULT_CALENDAR_FILTERS,
  loadCalendarFilters,
  loadCyclePredictionChoice,
} from "@/db/preferences";
import {
  useCalendarFilters,
  useData,
  useDatabaseChangeNotifier,
  usePredictedCycle,
  usePredictionChoice,
} from "@/stores/calendar-storage";
import { addDays, formatAsISODate, startOfLocalDay } from "@/utils/dates";
import { recordAppState, setClock } from "@/__tests__/helpers/appState";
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

/** Two complete cycles, before today so the forecast lies ahead of it. */
async function logTwoCycles() {
  const today = startOfLocalDay();
  for (const back of [60, 59, 58, 57, 32, 31, 30, 29]) {
    await insertDay(formatAsISODate(addDays(today, -back)), 3, today);
  }
}

beforeEach(async () => {
  resetTestDatabase();
  // What app/_layout.tsx hydrates the stores with on a new install.
  usePredictionChoice
    .getState()
    .setPredictionChoice(await loadCyclePredictionChoice());
  useCalendarFilters.getState().setSelectedFilters(await loadCalendarFilters());
  usePredictedCycle.getState().setPredictedCycle([]);
});

it("keeps predictions on for a new install that opens Settings, and shows them once two cycles exist", async () => {
  // Issue #305: Settings mounts this section whether or not it is expanded,
  // and with nothing logged it used to save the choice as off.
  await render(<CyclePredictions />, { wrapper: PaperProvider });
  await fireEvent.press(screen.getByText(/^Cycle Predictions/));
  await screen.findByText(
    "No flow data logged yet. Start logging to enable predictions!",
  );

  expect(await loadCyclePredictionChoice()).toBe(true);
  expect(usePredictionChoice.getState().predictionChoice).toBe(true);
  expect(useCalendarFilters.getState().selectedFilters).toEqual([
    ...DEFAULT_CALENDAR_FILTERS,
  ]);

  await logTwoCycles();
  await act(async () => {
    useDatabaseChangeNotifier.getState().setDatabaseChange("logged");
  });

  await screen.findByText("Great! You have 2 complete cycles logged.");
  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle.length).toBeGreaterThan(
      0,
    ),
  );
});

it("counts the Cycles again when a saved Day changes the flow Days", async () => {
  await render(<CyclePredictions />, { wrapper: PaperProvider });
  await fireEvent.press(screen.getByText(/^Cycle Predictions/));
  await screen.findByText(/^No flow data logged yet/);

  await logTwoCycles();
  await act(async () => {
    useData.getState().setData(await loadFlowDays());
  });

  await screen.findByText("Great! You have 2 complete cycles logged.");
});

it("forecasts again on a new day, with no other screen open", async () => {
  // A tapped reminder opens the calendar, so Home may never have mounted.
  const app = recordAppState();
  const evening = new Date(2026, 4, 4, 21, 0);
  setClock(evening);
  await logTwoCycles();
  await render(<CyclePredictions />, { wrapper: PaperProvider });
  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).not.toEqual([]),
  );
  await act(async () => usePredictedCycle.getState().setPredictedCycle([]));

  await app.leaveUntil(new Date(2026, 4, 5, 8, 0));

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).not.toEqual([]),
  );
  jest.useRealTimers();
  jest.restoreAllMocks();
});
