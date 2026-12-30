import { render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import PregnancyTabLayout from "@/app/(pregnancy-tabs)/_layout";
import Index from "@/app/index";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import * as settings from "@/db/operations/settings";
import { usePredictedCycle } from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
jest.mock("@/assets/src/onboarding/onboarding-storage", () => ({
  getHasSeenWalkthrough: async () => true,
}));
jest.mock("@/services/notificationRouting", () => ({
  takeLaunchNotificationRoute: () => "/(tabs)/calendar",
}));

const mockClearNotifications = jest.fn();
jest.mock("@/services/notificationService", () => ({
  NotificationService: {
    clearAllPredictionNotifications: () => mockClearNotifications(),
  },
}));

beforeEach(async () => {
  resetTestDatabase();
  mockClearNotifications.mockReset();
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

it("drops the forecast even when the refresh fails", async () => {
  const read = jest
    .spyOn(settings, "getSetting")
    .mockRejectedValueOnce(new Error("disk I/O error"));
  const logged = jest.spyOn(console, "error").mockImplementation(() => {});

  await render(<PregnancyTabLayout />);

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).toEqual([]),
  );
  expect(logged).toHaveBeenCalledWith("Could not refresh the forecast");
  read.mockRestore();
  logged.mockRestore();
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
