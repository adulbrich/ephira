import { useEffect } from "react";
import { router } from "expo-router";
import { getHasSeenWalkthrough } from "@/assets/src/onboarding/onboarding-storage";
import { getSetting } from "@/db/database";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import { takeLaunchNotificationRoute } from "@/services/notificationRouting";

export default function Index() {
  useEffect(() => {
    // Taken before the awaits, so the listener in the root layout finds this
    // tap already taken if it hears it meanwhile.
    const notificationRoute = takeLaunchNotificationRoute();

    (async () => {
      const seen = await getHasSeenWalkthrough();
      if (!seen) {
        router.replace("/(onboarding)/welcome");
        return;
      }
      const modeSetting = await getSetting(SettingsKeys.trackingMode);
      const mode = modeSetting?.value ?? TRACKING_MODES.CYCLE;
      if (mode === TRACKING_MODES.PREGNANCY) {
        // Whatever was tapped: every route is to a period, and opening this
        // mode's tabs is what clears the reminders still scheduled.
        router.replace("/(pregnancy-tabs)");
      } else {
        router.replace(notificationRoute ?? "/(tabs)");
      }
    })();
  }, []);

  return null;
}
