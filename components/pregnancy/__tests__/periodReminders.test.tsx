import { act, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { PaperProvider } from "react-native-paper";
import PregnancyTabLayout from "@/app/(pregnancy-tabs)/_layout";
import HomeScreen from "@/app/(tabs)/index";
import Index from "@/app/index";
import { switchTrackingMode } from "@/components/settings/TrackingModeSettings";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import * as settings from "@/db/operations/settings";
import { usePredictedCycle } from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: jest.fn(),
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
jest.mock("@/assets/src/onboarding/onboarding-storage", () => ({
  getHasSeenWalkthrough: async () => true,
}));
jest.mock("@/services/notificationRouting", () => ({
  takeLaunchNotificationRoute: () => "/(tabs)/calendar",
}));

// Reanimated needs its native worklets runtime, which Jest does not have.
jest.mock(
  "@/components/animations/FadeInView",
  () => jest.requireActual("react-native").View,
);

jest.mock("@/components/FlowChart", () => () => null);
jest.mock("@/assets/src/tour/TourAnchor", () => ({
  TourAnchor: jest.requireActual("react-native").View,
}));

const mockClearNotifications = jest.fn();
const mockScheduleNotifications = jest.fn();
jest.mock("@/services/notificationService", () => ({
  NotificationService: {
    clearAllPredictionNotifications: () => mockClearNotifications(),
    scheduleAllPredictionNotifications: () => mockScheduleNotifications(),
  },
}));

beforeEach(async () => {
  resetTestDatabase();
  mockClearNotifications.mockReset();
  mockScheduleNotifications.mockReset();
  jest.mocked(router.replace).mockReset();
  // The forecast cycle mode left. Settings schedules reminders from it.
  usePredictedCycle
    .getState()
    .setPredictedCycle([{ date: "2026-10-29", confidence: 90 }]);
  await settings.insertSetting(
    SettingsKeys.trackingMode,
    TRACKING_MODES.PREGNANCY,
  );
});

it("clears the reminders and the forecast on entering pregnancy mode", async () => {
  await render(<PregnancyTabLayout />);

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).toEqual([]),
  );
  expect(mockClearNotifications).toHaveBeenCalledTimes(1);
});

it("drops the forecast and the reminders even when the refresh fails", async () => {
  const read = jest
    .spyOn(settings, "getSetting")
    .mockRejectedValueOnce(new Error("disk I/O error"));
  const logged = jest.spyOn(console, "error").mockImplementation(() => {});

  await render(<PregnancyTabLayout />);

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).toEqual([]),
  );
  expect(mockClearNotifications).toHaveBeenCalledTimes(1);
  expect(logged).toHaveBeenCalledWith("Could not refresh the forecast");
  read.mockRestore();
  logged.mockRestore();
});

it("has cycle tabs that are already open forecast again on switching back", async () => {
  // The walkthrough replay opens them in pregnancy mode. The switch then lands
  // on the same tabs, which do not mount again.
  await render(<HomeScreen />, { wrapper: PaperProvider });
  await waitFor(() => expect(mockClearNotifications).toHaveBeenCalled());
  expect(mockScheduleNotifications).not.toHaveBeenCalled();

  await act(() => switchTrackingMode(TRACKING_MODES.CYCLE));

  await waitFor(() => expect(mockScheduleNotifications).toHaveBeenCalled());
});

describe("launching from a tapped period reminder", () => {
  it("opens pregnancy mode, whose tabs clear the others", async () => {
    await render(<Index />);

    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(router.replace).toHaveBeenCalledWith("/(pregnancy-tabs)");
  });

  it("opens the calendar in cycle mode", async () => {
    await settings.insertSetting(
      SettingsKeys.trackingMode,
      TRACKING_MODES.CYCLE,
    );

    await render(<Index />);

    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(router.replace).toHaveBeenCalledWith("/(tabs)/calendar");
  });
});
