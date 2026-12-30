import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Calendar } from "react-native-calendars";
import { PaperProvider } from "react-native-paper";
import CalendarScreen from "@/app/(tabs)/calendar";
import type { MarkedDates } from "@/constants/Interfaces";
import { invalidateCatalogue } from "@/db/catalogue";
import { insertDay } from "@/db/operations/days";
import { PREDICTION_FILTER } from "@/db/selectedFilters";
import { loadPredictionPreferences } from "@/services/predictionAvailability";
import {
  useCalendarFilters,
  usePredictedCycle,
  usePredictionChoice,
} from "@/stores/calendar-storage";
import { addDays, formatAsISODate, startOfLocalDay } from "@/utils/dates";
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

// The live query needs expo-sqlite. The forecast reads the Days itself.
const mockNoDays: never[] = [];
jest.mock("@/hooks/useLoggedDaysLive", () => ({
  useLoggedDaysLive: () => mockNoDays,
}));

// The month grid is the library's; what this screen decides is what it is given.
jest.mock("react-native-calendars", () => ({ Calendar: jest.fn(() => null) }));
jest.mock("@/components/dayView/DayView", () => () => null);
jest.mock(
  "@/components/animations/FadeInView",
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual("react").useEffect(effect, [effect]),
}));

const NOTE = /^Showing predicted cycles/;

/** A four-day Cycle for each entry, starting that many days before today. */
async function logCycles(...daysAgo: number[]) {
  const today = startOfLocalDay();
  for (const start of daysAgo) {
    for (const day of [0, 1, 2, 3]) {
      await insertDay(formatAsISODate(addDays(today, day - start)), 3, today);
    }
  }
}

/**
 * The dates the calendar was last told to draw a bar on. With no logged Days
 * from the live query, each one is a Prediction.
 */
function predictedDates() {
  const marked = jest.mocked(Calendar).mock.lastCall?.[0]
    .markedDates as MarkedDates;
  return Object.keys(marked).filter((date) => marked[date].periods?.length);
}

/** The Calendar tab, after a launch on whatever the database holds. */
async function openCalendar() {
  const { choice, filters } = await loadPredictionPreferences();
  usePredictionChoice.getState().setPredictionChoice(choice);
  useCalendarFilters.getState().setSelectedFilters(filters);
  await render(<CalendarScreen />, { wrapper: PaperProvider });
  await act(async () => {});
}

beforeEach(() => {
  resetTestDatabase();
  invalidateCatalogue();
  usePredictedCycle.getState().setPredictedCycle([]);
  jest.mocked(Calendar).mockClear();
});

it("draws the forecast on a new install once two Cycles are logged", async () => {
  // Issue #316, start to finish: nobody has opened the filter dialog.
  await logCycles(60, 32);

  await openCalendar();

  await waitFor(() => expect(predictedDates()).not.toEqual([]));
  expect(screen.getByText(PREDICTION_FILTER)).toBeOnTheScreen();
  expect(screen.getByText(NOTE)).toBeOnTheScreen();
});

it("names the filter and draws no forecast with one Cycle logged", async () => {
  // The legend is a key to the Selected Filters, logged or not, as it is for
  // Flow. The note shows only once there is a forecast.
  await logCycles(32);

  await openCalendar();

  expect(screen.getByText(PREDICTION_FILTER)).toBeOnTheScreen();
  expect(predictedDates()).toEqual([]);
  expect(screen.queryByText(NOTE)).toBeNull();
});
