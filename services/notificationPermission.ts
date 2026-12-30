import type { NotificationPermissionsStatus } from "expo-notifications";

/**
 * Whether reminders may be shown, as Settings presents it.
 *
 * - `undetermined`: not granted, and the app can still ask.
 * - `denied`: not granted, and expo-notifications reports that it cannot ask.
 */
export type NotificationPermission = "granted" | "denied" | "undetermined";

/**
 * Reads what expo-notifications reports.
 *
 * `status` alone does not say whether the app can ask. Android 13 and later
 * reports `denied` before the first request, and again after one denial, with
 * `canAskAgain` true both times. It turns false when a request comes back
 * denied and Android has no rationale to show, its sign that it stopped
 * prompting. It is also false on iOS after any denial, and on Android 12 and
 * older with notifications turned off, where there is no prompt.
 */
export function notificationPermission({
  status,
  canAskAgain,
}: {
  status: `${NotificationPermissionsStatus["status"]}`;
  canAskAgain: boolean;
}): NotificationPermission {
  if (status === "granted") return "granted";
  return status === "denied" && !canAskAgain ? "denied" : "undetermined";
}
