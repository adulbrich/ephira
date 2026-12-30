import { act, render, screen, waitFor } from "@testing-library/react-native";
import { Calendar } from "react-native-calendars";
import { PaperProvider } from "react-native-paper";
import PregnancyCalendarScreen from "@/app/(pregnancy-tabs)/calendar";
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
  useSelectedDate,
  useThemeColor,
} from "@/stores/calendar-storage";
import { usePregnancySelectedDate } from "@/stores/pregnancy-storage";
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

// The live query needs expo-sqlite. The forecast reads the Days itself.
const mockNoDays: never[] = [];
jest.mock("@/hooks/useLoggedDaysLive", () => ({
  useLoggedDaysLive: () => mockNoDays,
}));

// The month grid is the library's; what this screen decides is what it is given.
const mockMounts = { count: 0 };
jest.mock("react-native-calendars", () => ({
  Calendar: jest.fn(() => {
    jest.requireActual("react").useEffect(() => {
      mockMounts.count++;
    }, []);
    return null;
  }),
}));
jest.mock("@/hooks/usePregnancyMarkedDates", () => ({
  usePregnancyMarkedDates: () => ({ markedDates: {} }),
}));
jest.mock("@/components/dayView/DayView", () => () => null);
jest.mock("@/components/pregnancyDayView/PregnancyDayView", () => () => null);
jest.mock(
  "@/components/animations/FadeInView",
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);
const mockFocus = { count: 0 };
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual("react").useEffect(effect, [effect, mockFocus.count]),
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

describe("on a new day (#422)", () => {
  const EVENING = new Date(2026, 4, 4, 21, 0);
  const AFTER_MIDNIGHT = new Date(2026, 4, 5, 0, 5);
  const NEXT_MORNING = new Date(2026, 4, 5, 8, 0);

  const calendar = () => {
    const props = jest.mocked(Calendar).mock.lastCall?.[0];
    if (!props) throw new Error("The calendar was not rendered");
    return props;
  };
  const press = (dateString: string) =>
    act(async () =>
      calendar().onDayPress?.({ dateString } as Parameters<
        NonNullable<ReturnType<typeof calendar>["onDayPress"]>
      >[0]),
    );
  /**
   * Renders the open screen again with nothing about the day passed to it. A
   * saved flow does that in cycle mode, through the forecast; the theme is what
   * both screens read.
   */
  const renderAgain = () =>
    act(async () =>
      useThemeColor.setState(({ themeColor }) => ({
        themeColor: themeColor === "pink" ? "blue" : "pink",
      })),
    );

  let app: ReturnType<typeof recordAppState>;

  beforeEach(() => {
    app = recordAppState();
    setClock(EVENING);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("lets the new day be picked and forecasts from it", async () => {
    // Due on the 5th, which a forecast made on the 5th no longer predicts.
    await logCycles(83, 55, 27);
    await openCalendar();
    await waitFor(() => expect(predictedDates()).toContain("2026-05-05"));
    expect(calendar().maxDate).toBe("2026-05-04");

    await app.leaveUntil(NEXT_MORNING);

    expect(calendar().maxDate).toBe("2026-05-05");
    await waitFor(() => expect(predictedDates()).not.toContain("2026-05-05"));
    expect(predictedDates()).not.toEqual([]);
  });

  describe.each([
    ["cycle", CalendarScreen, () => useSelectedDate.getState().date],
    [
      "pregnancy",
      PregnancyCalendarScreen,
      () => usePregnancySelectedDate.getState().date,
    ],
  ])("the Selected Date in %s mode", (_, Screen, selectedDate) => {
    beforeEach(async () => {
      await render(<Screen />, { wrapper: PaperProvider });
      await act(async () => {});
      expect(selectedDate()).toBe("2026-05-04");
    });

    it("moves to the new day if it was on today when the app was left", async () => {
      const mounts = mockMounts.count;
      await app.leaveUntil(NEXT_MORNING);
      expect(selectedDate()).toBe("2026-05-05");
      // The library picks the month it shows as it mounts.
      expect(mockMounts.count).toBe(mounts + 1);
    });

    it("stays on another day the user picked", async () => {
      await press("2026-04-20");
      await app.leaveUntil(NEXT_MORNING);
      expect(selectedDate()).toBe("2026-04-20");
    });

    it("stays put when midnight passes while logging", async () => {
      jest.setSystemTime(AFTER_MIDNIGHT);
      await renderAgain();
      expect(selectedDate()).toBe("2026-05-04");

      // Nor does a trip to another app after midnight move it.
      await app.leaveUntil(new Date(2026, 4, 5, 0, 10));
      expect(selectedDate()).toBe("2026-05-04");
    });

    it("moves on after a day away, even if midnight had passed before", async () => {
      jest.setSystemTime(AFTER_MIDNIGHT);
      await renderAgain();
      await app.leaveUntil(new Date(2026, 4, 6, 8, 0));
      expect(selectedDate()).toBe("2026-05-06");
    });

    it("stays on yesterday if the user picked it as yesterday", async () => {
      await press("2026-05-03");
      await app.leaveUntil(NEXT_MORNING);
      expect(selectedDate()).toBe("2026-05-03");
    });

    it("moves on from a day picked ahead and picked again once it was today", async () => {
      await press("2026-05-05");
      await app.leaveUntil(NEXT_MORNING);
      await press("2026-05-05");
      await app.leaveUntil(new Date(2026, 4, 6, 8, 0));
      expect(selectedDate()).toBe("2026-05-06");
    });

    it("stays on a day picked again after midnight, as yesterday", async () => {
      jest.setSystemTime(AFTER_MIDNIGHT);
      await press("2026-05-04");
      await app.leaveUntil(new Date(2026, 4, 6, 8, 0));
      expect(selectedDate()).toBe("2026-05-04");
    });

    it("is the new day when the tab is opened again", async () => {
      jest.setSystemTime(AFTER_MIDNIGHT);
      mockFocus.count++;
      await renderAgain();
      expect(selectedDate()).toBe("2026-05-05");
    });

    it("stays put on a return the same day", async () => {
      await press("2026-04-20");
      jest.mocked(Calendar).mockClear();
      await app.leaveUntil(new Date(2026, 4, 4, 22, 30));
      expect(selectedDate()).toBe("2026-04-20");
      expect(Calendar).not.toHaveBeenCalled();
    });
  });
});
