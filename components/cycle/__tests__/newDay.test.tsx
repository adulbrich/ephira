/**
 * Home and Cycle reopened on another day than they were left on (#422). The
 * source of the day has its own tests in `services/__tests__/today.test.ts`.
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Profiler } from "react";
import { PaperProvider } from "react-native-paper";
import CycleScreen from "@/app/(tabs)/cycle";
import HomeScreen from "@/app/(tabs)/index";
import { SettingsKeys } from "@/constants/Settings";
import { seedCatalogueOnce } from "@/db/database";
import * as days from "@/db/operations/days";
import { insertSetting } from "@/db/operations/settings";
import { refreshPredictions } from "@/services/cyclePredictions";
import {
  useData,
  useDatabaseChangeNotifier,
  usePredictedCycle,
  usePredictionChoice,
} from "@/stores/calendar-storage";
import { addDays, formatAsISODate } from "@/utils/dates";
import { recordAppState, setClock, settle } from "@/__tests__/helpers/appState";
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
jest.mock("@/services/cyclePredictions", () => ({
  refreshPredictions: jest.fn(
    jest.requireActual("@/services/cyclePredictions").refreshPredictions,
  ),
}));

// The flow ring needs a navigator, the fade needs Reanimated's native side and
// the tour needs its provider. The ring has its own test.
jest.mock("@/components/FlowChart", () => () => null);
jest.mock(
  "@/components/animations/FadeInView",
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);
jest.mock("@/assets/src/tour/TourAnchor", () => ({
  TourAnchor: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("expo-router", () => {
  const router = { push: jest.fn() };
  return { useRouter: () => router };
});

const EVENING = new Date(2026, 4, 4, 21, 0);
const LATER_THAT_EVENING = new Date(2026, 4, 4, 22, 30);
const NEXT_MORNING = new Date(2026, 4, 5, 8, 0);

const referenceDays = () =>
  jest
    .mocked(refreshPredictions)
    .mock.calls.map(([referenceDay]) => formatAsISODate(referenceDay));

let app: ReturnType<typeof recordAppState>;

beforeEach(async () => {
  resetTestDatabase();
  useData.getState().setData([]);
  usePredictedCycle.getState().setPredictedCycle([]);
  usePredictionChoice.getState().setPredictionChoice(true);
  useDatabaseChangeNotifier.getState().setDatabaseChange("");
  jest.mocked(refreshPredictions).mockClear();
  app = recordAppState();
  setClock(EVENING);
  // Two complete Cycles, the last starting on 20 April: the evening is its
  // fifteenth day.
  for (const start of [new Date(2026, 2, 23), new Date(2026, 3, 20)]) {
    for (const day of [0, 1, 2, 3]) {
      await days.insertDay(formatAsISODate(addDays(start, day)), 3, start);
    }
  }
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe("Quick Birth Control", () => {
  // The only Paper button Home renders once birth control is set up.
  const button = () => screen.getByTestId("button");

  beforeEach(async () => {
    await seedCatalogueOnce();
    await insertSetting(SettingsKeys.activeBirthControlType, "Pill");
  });

  it("is ready again on the next day", async () => {
    await render(<HomeScreen />, { wrapper: PaperProvider });
    await screen.findByText("Quick Birth Control");
    await fireEvent.press(button());
    expect(await screen.findByText("Pill logged today!")).toBeOnTheScreen();
    expect(button()).toBeDisabled();

    await app.leaveUntil(NEXT_MORNING);

    await waitFor(() =>
      expect(screen.queryByText("Pill logged today!")).toBeNull(),
    );
    expect(button()).toBeEnabled();
  });

  it("stays logged on a return the same evening", async () => {
    await render(<HomeScreen />, { wrapper: PaperProvider });
    await screen.findByText("Quick Birth Control");
    await fireEvent.press(button());
    await screen.findByText("Pill logged today!");

    await app.leaveUntil(LATER_THAT_EVENING);
    await settle();

    expect(screen.getByText("Pill logged today!")).toBeOnTheScreen();
    expect(button()).toBeDisabled();
  });
});

it("does not take a late answer about yesterday for today's", async () => {
  await seedCatalogueOnce();
  await insertSetting(SettingsKeys.activeBirthControlType, "Pill");
  await render(<HomeScreen />, { wrapper: PaperProvider });
  await screen.findByText("Quick Birth Control");
  await fireEvent.press(screen.getByTestId("button"));
  await screen.findByText("Pill logged today!");

  // A read for the evening that is still open when the morning one lands.
  const read = days.getDay;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  jest.spyOn(days, "getDay").mockImplementationOnce(async (date) => {
    await held;
    return read(date);
  });
  await act(async () =>
    useDatabaseChangeNotifier.getState().setDatabaseChange("another save"),
  );
  await app.leaveUntil(NEXT_MORNING);
  await waitFor(() =>
    expect(screen.queryByText("Pill logged today!")).toBeNull(),
  );

  release();
  await settle();

  expect(screen.queryByText("Pill logged today!")).toBeNull();
});

describe.each([
  ["Home", HomeScreen],
  ["Cycle", CycleScreen],
])("%s", (_, Screen) => {
  it("forecasts for the new day", async () => {
    await render(<Screen />, { wrapper: PaperProvider });
    await settle();
    expect(new Set(referenceDays())).toEqual(new Set(["2026-05-04"]));

    await app.leaveUntil(NEXT_MORNING);
    await settle();

    expect(referenceDays().at(-1)).toBe("2026-05-05");
    expect(referenceDays().filter((day) => day === "2026-05-05")).toHaveLength(
      1,
    );
  });

  it("does nothing on a return the same day", async () => {
    const onRender = jest.fn();
    await render(
      <Profiler id="screen" onRender={onRender}>
        <Screen />
      </Profiler>,
      { wrapper: PaperProvider },
    );
    await settle();
    onRender.mockClear();
    jest.mocked(refreshPredictions).mockClear();

    await app.leaveUntil(LATER_THAT_EVENING);
    await settle();

    expect(onRender).not.toHaveBeenCalled();
    expect(refreshPredictions).not.toHaveBeenCalled();
  });
});

it("moves on at midnight with the app open", async () => {
  // Timers are real here: this one has a tenth of a second to run.
  jest.setSystemTime(new Date(2026, 4, 4, 23, 59, 59, 900));
  await render(<CycleScreen />, { wrapper: PaperProvider });
  expect(await screen.findByText("Day 15")).toBeOnTheScreen();

  jest.setSystemTime(new Date(2026, 4, 5));

  expect(await screen.findByText("Day 16")).toBeOnTheScreen();
});

it("moves the Cycle day and the upcoming week on", async () => {
  await render(<CycleScreen />, { wrapper: PaperProvider });
  expect(await screen.findByText("Day 15")).toBeOnTheScreen();
  // The week starts today, so 4 to 10 May, then 5 to 11.
  expect(screen.getByText("4")).toBeOnTheScreen();
  expect(screen.queryByText("11")).toBeNull();

  await app.leaveUntil(NEXT_MORNING);

  expect(await screen.findByText("Day 16")).toBeOnTheScreen();
  expect(screen.queryByText("4")).toBeNull();
  expect(screen.getByText("11")).toBeOnTheScreen();
});
