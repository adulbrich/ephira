import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import NotificationSettings from "@/components/settings/NotificationSettings";
import { DEFAULT_NOTIFICATION_SETTINGS } from "@/constants/Notifications";
import { insertSetting } from "@/db/operations/settings";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import {
  usePredictedCycle,
  usePredictionChoice,
  useTrackingMode,
} from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

let mockScheduledCount = 0;
jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: async () => ({ status: "granted" }),
  getAllScheduledNotificationsAsync: async () =>
    Array.from({ length: mockScheduledCount }, (_, id) => ({ id })),
}));

const HINT = /Cycle Predictions is off, so no reminders are scheduled/;

async function openSection({
  reminders,
  predictions,
}: {
  reminders: boolean;
  predictions: boolean;
}) {
  await insertSetting(
    SettingsKeys.notificationSettings,
    JSON.stringify({ ...DEFAULT_NOTIFICATION_SETTINGS, enabled: reminders }),
  );
  usePredictionChoice.getState().setPredictionChoice(predictions);
  await render(<NotificationSettings />, { wrapper: PaperProvider });
  await fireEvent.press(
    await screen.findByText(
      reminders ? "Notifications (Enabled)" : "Notifications (Disabled)",
    ),
  );
}

beforeEach(() => {
  resetTestDatabase();
  mockScheduledCount = 0;
  useTrackingMode.getState().setTrackingMode(TRACKING_MODES.CYCLE);
});

it("says why no reminder comes while Predictions are off", async () => {
  await openSection({ reminders: true, predictions: false });

  expect(screen.getByText(HINT)).toBeTruthy();
});

it.each([
  { reminders: true, predictions: true },
  { reminders: false, predictions: false },
])("says nothing of it with %o", async (state) => {
  await openSection(state);

  expect(screen.queryByText(HINT)).toBeNull();
});

it("says nothing of it in pregnancy mode, which has no Predictions switch", async () => {
  useTrackingMode.getState().setTrackingMode(TRACKING_MODES.PREGNANCY);

  await openSection({ reminders: true, predictions: false });

  expect(screen.queryByText(HINT)).toBeNull();
});

it("says no period reminder is scheduled in pregnancy mode", async () => {
  useTrackingMode.getState().setTrackingMode(TRACKING_MODES.PREGNANCY);

  await openSection({ reminders: true, predictions: true });

  expect(
    screen.getByText("No period reminders are scheduled in pregnancy mode."),
  ).toBeTruthy();
});

it("counts the scheduled reminders again when Predictions are turned off", async () => {
  mockScheduledCount = 6;
  await openSection({ reminders: true, predictions: true });
  await screen.findByText(/You have 6 notifications/);

  mockScheduledCount = 0;
  await act(async () => {
    usePredictionChoice.getState().setPredictionChoice(false);
  });

  expect(screen.queryByText(/You have 6 notifications/)).toBeNull();
});

it("counts the scheduled reminders again when the forecast changes", async () => {
  await openSection({ reminders: true, predictions: true });
  expect(screen.queryByText(/You have 5 notifications/)).toBeNull();

  mockScheduledCount = 5;
  await act(async () => {
    usePredictedCycle
      .getState()
      .setPredictedCycle([{ date: "2026-10-29", confidence: 90 }]);
  });

  await screen.findByText(/You have 5 notifications/);
});
