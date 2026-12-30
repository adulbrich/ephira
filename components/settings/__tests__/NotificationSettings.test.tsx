import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { PaperProvider } from "react-native-paper";
import NotificationSettings from "@/components/settings/NotificationSettings";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NotificationTypes,
} from "@/constants/Notifications";
import { insertDay } from "@/db/operations/days";
import { insertSetting } from "@/db/operations/settings";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import { NotificationService } from "@/services/notificationService";
import {
  usePredictedCycle,
  usePredictionChoice,
  useTrackingMode,
} from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";
import { addDays, formatAsISODate } from "@/utils/dates";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

type Permission = { status: string; canAskAgain: boolean };

const GRANTED: Permission = { status: "granted", canAskAgain: true };
/** What Android 13 and later reports before the first request, and after one denial. */
const DENIED_CAN_ASK: Permission = { status: "denied", canAskAgain: true };
const DENIED_FOR_GOOD: Permission = { status: "denied", canAskAgain: false };
/** What iOS reports before the first request. */
const UNDETERMINED: Permission = { status: "undetermined", canAskAgain: true };

type Reminder = {
  identifier: string;
  content: { data: { type: string; predictedDate?: string } };
};

let mockPermission = GRANTED;
let mockScheduled: Reminder[] = [];
/** Shows the system prompt. What it returns is the state the answer leaves. */
const mockPrompt = jest.fn<Permission | Promise<Permission>, []>();

jest.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date" },
  setNotificationHandler: jest.fn(),
  getPermissionsAsync: async () => mockPermission,
  requestPermissionsAsync: async () => {
    mockPermission = await mockPrompt();
    return mockPermission;
  },
  getAllScheduledNotificationsAsync: async () => [...mockScheduled],
  cancelScheduledNotificationAsync: async (identifier: string) => {
    mockScheduled = mockScheduled.filter(
      (reminder) => reminder.identifier !== identifier,
    );
  },
  scheduleNotificationAsync: async ({ content }: Reminder) => {
    const identifier = `new-${mockScheduled.length}`;
    mockScheduled.push({ identifier, content });
    return identifier;
  },
}));

const scheduledReminders = (
  count: number,
  predictedDate?: string,
): Reminder[] =>
  Array.from({ length: count }, (_, id) => ({
    identifier: `old-${id}`,
    content: {
      data: { type: NotificationTypes.PERIOD_UPCOMING, predictedDate },
    },
  }));

let appStateListeners: ((state: AppStateStatus) => void)[] = [];

/** Leaves the app, changes the permission in the system settings, comes back. */
async function changePermissionInSystemSettings(permission: Permission) {
  await act(async () => {
    for (const listener of appStateListeners) listener("background");
  });
  mockPermission = permission;
  await act(async () => {
    for (const listener of appStateListeners) listener("active");
  });
}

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
    JSON.stringify({
      ...DEFAULT_NOTIFICATION_SETTINGS,
      minConfidence: 0,
      enabled: reminders,
    }),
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
  mockScheduled = [];
  mockPermission = GRANTED;
  mockPrompt.mockReset();
  appStateListeners = [];
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((_event, listener) => {
      appStateListeners.push(listener);
      return {
        remove: () => {
          appStateListeners = appStateListeners.filter(
            (other) => other !== listener,
          );
        },
      };
    });
  usePredictedCycle.getState().setPredictedCycle([]);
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
  mockScheduled = scheduledReminders(6);
  await openSection({ reminders: true, predictions: true });
  await screen.findByText(/You have 6 notifications/);

  mockScheduled = scheduledReminders(0);
  await act(async () => {
    usePredictionChoice.getState().setPredictionChoice(false);
  });

  expect(screen.queryByText(/You have 6 notifications/)).toBeNull();
});

it("counts the scheduled reminders again when the forecast changes", async () => {
  await openSection({ reminders: true, predictions: true });
  expect(screen.queryByText(/You have 5 notifications/)).toBeNull();

  mockScheduled = scheduledReminders(5);
  await act(async () => {
    usePredictedCycle
      .getState()
      .setPredictedCycle([{ date: "2026-10-29", confidence: 90 }]);
  });

  await screen.findByText(/You have 5 notifications/);
});

const BLOCKED = "Notifications Blocked";
const toggle = (label: "Enabled" | "Disabled") =>
  screen.getByRole("button", { name: label });

describe("the permission", () => {
  it.each([
    ["Android 13 and later", DENIED_CAN_ASK],
    ["iOS", UNDETERMINED],
  ])(
    "is asked for by the toggle on a new install on %s",
    async (_os, state) => {
      mockPermission = state;
      mockPrompt.mockReturnValue(GRANTED);
      await openSection({ reminders: false, predictions: true });
      expect(screen.queryByText(BLOCKED)).toBeNull();

      await fireEvent.press(toggle("Disabled"));

      await screen.findByText("Notifications (Enabled)");
      expect(mockPrompt).toHaveBeenCalledTimes(1);
      expect(
        (await NotificationService.getNotificationSettings()).enabled,
      ).toBe(true);
    },
  );

  it("can be asked for again after one denial, then blocks after the last", async () => {
    mockPermission = DENIED_CAN_ASK;
    mockPrompt
      .mockReturnValueOnce(DENIED_CAN_ASK)
      .mockReturnValueOnce(DENIED_FOR_GOOD);
    await openSection({ reminders: false, predictions: true });

    await fireEvent.press(toggle("Disabled"));
    expect(screen.queryByText(BLOCKED)).toBeNull();
    expect(toggle("Disabled")).toBeEnabled();

    await fireEvent.press(toggle("Disabled"));
    await screen.findByText(BLOCKED);
    expect(toggle("Disabled")).toBeDisabled();
    expect(mockPrompt).toHaveBeenCalledTimes(2);
  });

  it("is asked for once when the toggle is tapped twice", async () => {
    // expo-modules-core queues a second request and shows it after a refusal.
    mockPermission = DENIED_CAN_ASK;
    mockPrompt.mockImplementation(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(DENIED_CAN_ASK), 20);
        }),
    );
    await openSection({ reminders: false, predictions: true });

    // fireEvent resolves only once the prompt is answered, too late to overlap.
    const { onClick: tap } = toggle("Disabled").props;
    await act(async () => {
      tap();
      tap();
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
    expect(mockPrompt).toHaveBeenCalledTimes(1);

    await fireEvent.press(toggle("Disabled"));
    expect(mockPrompt).toHaveBeenCalledTimes(2);
  });

  it("is asked for by one tap when it was taken away with reminders on", async () => {
    mockPrompt.mockReturnValue(GRANTED);
    await openSection({ reminders: true, predictions: true });

    await changePermissionInSystemSettings(DENIED_CAN_ASK);
    expect(screen.getByText("Notifications (Disabled)")).toBeTruthy();
    await fireEvent.press(toggle("Disabled"));

    await screen.findByText("Notifications (Enabled)");
    expect(mockPrompt).toHaveBeenCalledTimes(1);
  });

  it("turns reminders off when it is refused with reminders on", async () => {
    mockPrompt.mockReturnValue(DENIED_FOR_GOOD);
    mockScheduled = scheduledReminders(1);
    await openSection({ reminders: true, predictions: true });
    await changePermissionInSystemSettings(DENIED_CAN_ASK);

    await fireEvent.press(toggle("Disabled"));

    await screen.findByText(BLOCKED);
    expect(screen.getByText("Notifications (Disabled)")).toBeTruthy();
    expect((await NotificationService.getNotificationSettings()).enabled).toBe(
      false,
    );
    expect(mockScheduled).toEqual([]);
  });

  it("can be granted in the system settings when a request never answered", async () => {
    // Android drops the answer when it recreates the activity behind the prompt.
    mockPermission = DENIED_CAN_ASK;
    mockPrompt.mockReturnValue(new Promise(() => {}));
    await openSection({ reminders: false, predictions: true });
    const { onClick: tap } = toggle("Disabled").props;
    await act(async () => tap());
    expect(mockPrompt).toHaveBeenCalledTimes(1);

    await changePermissionInSystemSettings(GRANTED);
    await fireEvent.press(toggle("Disabled"));

    await screen.findByText("Notifications (Enabled)");
  });

  it("brings reminders back on when granted again in the system settings", async () => {
    await openSection({ reminders: true, predictions: true });
    await changePermissionInSystemSettings(DENIED_CAN_ASK);

    await changePermissionInSystemSettings(GRANTED);

    expect(toggle("Enabled")).toBeEnabled();
    expect(mockPrompt).not.toHaveBeenCalled();
  });

  it("shows as blocked when the app can no longer ask", async () => {
    mockPermission = DENIED_FOR_GOOD;
    await openSection({ reminders: false, predictions: true });

    await screen.findByText(BLOCKED);
    expect(toggle("Disabled")).toBeDisabled();
  });

  it("is read again when the app returns to the foreground", async () => {
    mockPermission = DENIED_FOR_GOOD;
    await openSection({ reminders: false, predictions: true });
    await screen.findByText(BLOCKED);

    await changePermissionInSystemSettings(GRANTED);
    expect(screen.queryByText(BLOCKED)).toBeNull();
    expect(toggle("Disabled")).toBeEnabled();

    await changePermissionInSystemSettings(DENIED_FOR_GOOD);
    expect(screen.getByText(BLOCKED)).toBeTruthy();
  });

  it("is no longer read once the section is gone", async () => {
    await openSection({ reminders: false, predictions: true });
    expect(appStateListeners).toHaveLength(1);

    await screen.unmount();

    expect(appStateListeners).toEqual([]);
  });
});

describe("reminders scheduled before the permission was taken away", () => {
  const STALE = "2020-01-01";

  /** Three Cycles, 28 days apart, the last one starting a week ago. */
  async function logCycles() {
    for (const start of [-63, -35, -7]) {
      for (const day of [0, 1, 2]) {
        const date = addDays(new Date(), start + day);
        await insertDay(formatAsISODate(date), 3, new Date());
      }
    }
  }

  const scheduledFor = () =>
    mockScheduled.map((reminder) => reminder.content.data.predictedDate);

  it("are replaced from the current forecast when it is granted again", async () => {
    await logCycles();
    mockScheduled = scheduledReminders(1, STALE);
    mockPermission = DENIED_FOR_GOOD;
    await openSection({ reminders: true, predictions: true });
    await screen.findByText(BLOCKED);
    expect(scheduledFor()).toEqual([STALE]);

    await changePermissionInSystemSettings(GRANTED);

    await screen.findByText(/You have \d+ notifications/);
    expect(scheduledFor()).not.toContain(STALE);
    expect(scheduledFor().length).toBeGreaterThan(1);
  });

  it("are left alone when the app returns with the permission unchanged", async () => {
    await logCycles();
    mockScheduled = scheduledReminders(1, STALE);
    await openSection({ reminders: true, predictions: true });

    await changePermissionInSystemSettings(GRANTED);

    expect(scheduledFor()).toEqual([STALE]);
  });
});
