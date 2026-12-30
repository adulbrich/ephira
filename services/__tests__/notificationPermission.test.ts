import { notificationPermission } from "@/services/notificationPermission";

it.each([
  ["granted", true, "granted"],
  // Android 13 and later, before the first request and after one denial.
  ["denied", true, "undetermined"],
  // iOS after a denial, Android after the last one, Android 12 and older with
  // notifications turned off.
  ["denied", false, "denied"],
  // iOS before the first request.
  ["undetermined", true, "undetermined"],
] as const)(
  "reads %s with canAskAgain %s as %s",
  (status, canAskAgain, expected) => {
    expect(notificationPermission({ status, canAskAgain })).toBe(expected);
  },
);
