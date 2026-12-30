import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
} from "@/constants/Notifications";
import { insertDay } from "@/db/operations/days";
import * as settings from "@/db/operations/settings";
import { refreshPredictions } from "@/services/cyclePredictions";
import { NotificationService } from "@/services/notificationService";
import { applyPredictionChoice } from "@/services/predictionAvailability";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";
import { formatAsISODate } from "@/utils/dates";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

type Reminder = {
  identifier: string;
  content: { data?: { type?: string } };
  trigger: { date: Date };
};

let mockScheduled: Reminder[] = [];
let mockNextId = 0;
let mockPermission = "granted";

/** Every native call answers later, which is what lets two runs overlap. */
const mockLater = <T>(answer: () => T) =>
  new Promise<T>((resolve) => setImmediate(() => resolve(answer())));

jest.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date" },
  getPermissionsAsync: () => mockLater(() => ({ status: mockPermission })),
  getAllScheduledNotificationsAsync: () => mockLater(() => [...mockScheduled]),
  cancelScheduledNotificationAsync: (identifier: string) =>
    mockLater(() => {
      mockScheduled = mockScheduled.filter(
        (reminder) => reminder.identifier !== identifier,
      );
    }),
  scheduleNotificationAsync: ({
    content,
    trigger,
  }: Omit<Reminder, "identifier">) =>
    mockLater(() => {
      const identifier = String(mockNextId++);
      mockScheduled.push({ identifier, content, trigger });
      return identifier;
    }),
}));

/** Far enough ahead that no reminder's time has passed. */
const FORECAST = [{ date: "2999-01-20", confidence: 90 }];

const SETTINGS: NotificationSettings = {
  ...DEFAULT_NOTIFICATION_SETTINGS,
  enabled: true,
  minConfidence: 0,
  reminderDaysBefore: [1, 3],
};

beforeEach(async () => {
  resetTestDatabase();
  mockScheduled = [];
  mockPermission = "granted";
  await NotificationService.saveNotificationSettings(SETTINGS);
});

afterEach(() => jest.restoreAllMocks());

describe("prediction reminders", () => {
  it("schedules each reminder once when two refreshes overlap", async () => {
    await Promise.all([
      NotificationService.scheduleAllPredictionNotifications(FORECAST),
      NotificationService.scheduleAllPredictionNotifications(FORECAST),
    ]);

    expect(mockScheduled).toHaveLength(2);
  });

  it("leaves none when reminders are turned off during a refresh", async () => {
    const refresh =
      NotificationService.scheduleAllPredictionNotifications(FORECAST);

    await NotificationService.saveNotificationSettings({
      ...SETTINGS,
      enabled: false,
    });
    await NotificationService.clearAllPredictionNotifications();
    await refresh;

    expect(mockScheduled).toEqual([]);
  });

  it("clears reminders left scheduled after they were turned off", async () => {
    // The app can close between saving "off" and clearing.
    await NotificationService.scheduleAllPredictionNotifications(FORECAST);
    await NotificationService.saveNotificationSettings({
      ...SETTINGS,
      enabled: false,
    });

    await NotificationService.scheduleAllPredictionNotifications(FORECAST);

    expect(mockScheduled).toEqual([]);
  });

  it("keeps the reminders when the setting cannot be read", async () => {
    await NotificationService.scheduleAllPredictionNotifications(FORECAST);
    jest.spyOn(console, "error").mockImplementation(() => {});
    jest
      .spyOn(settings, "getSetting")
      .mockRejectedValueOnce(new Error("disk I/O error"));

    await NotificationService.scheduleAllPredictionNotifications(FORECAST);

    expect(mockScheduled).toHaveLength(2);
  });
});

const today = new Date(2999, 1, 10);

/** Two Cycles, 28 days apart, so the next one is due on 26 February. */
async function logTwoCycles() {
  for (const date of [
    "2999-01-01",
    "2999-01-02",
    "2999-01-03",
    "2999-01-29",
    "2999-01-30",
    "2999-01-31",
  ]) {
    await insertDay(date, 3, today);
  }
}

describe("reminders 1.5.0 scheduled a day early", () => {
  it("are replaced by ones counted from the day the Cycle is due", async () => {
    await logTwoCycles();
    await NotificationService.scheduleAllPredictionNotifications([
      { date: "2999-02-25", confidence: 90 },
    ]);

    await refreshPredictions(today);

    // One and three days before 26 February, 26 March and 23 April.
    expect(
      mockScheduled.map(({ trigger }) => formatAsISODate(trigger.date)).sort(),
    ).toEqual([
      "2999-02-23",
      "2999-02-25",
      "2999-03-23",
      "2999-03-25",
      "2999-04-20",
      "2999-04-22",
    ]);
  });
});

describe("reminders once Predictions are turned off", () => {
  const turnOff = () =>
    applyPredictionChoice({ choice: false, filters: [], referenceDay: today });

  beforeEach(async () => {
    await logTwoCycles();
    await refreshPredictions(today);
    expect(mockScheduled).not.toEqual([]);
  });

  it("leaves none, whatever refreshes next", async () => {
    await turnOff();
    expect(mockScheduled).toEqual([]);

    // What Home and Cycle run on the next database change.
    await refreshPredictions(today);
    expect(mockScheduled).toEqual([]);
  });

  it("leaves none when the notification permission was withdrawn", async () => {
    // The OS keeps them scheduled and shows them if it is granted again.
    mockPermission = "denied";

    await turnOff();

    expect(mockScheduled).toEqual([]);
  });
});
