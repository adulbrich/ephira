import { useEffect, useRef } from "react";
import { Alert } from "react-native";
import {
  acknowledgeRestoredPredictions,
  predictionsWereRestored,
} from "@/services/predictionAvailability";

/**
 * Says once that an update turned Predictions back on, since the user may have
 * turned them off themselves. Pending until dismissed, so closing the app
 * before then does not lose it.
 *
 * `ready` is for the caller: the repair has run, the app is unlocked, and it is
 * in cycle mode, where the switch the message points to is.
 */
export function useRestoredPredictionsNotice(ready: boolean): void {
  const checked = useRef(false);

  useEffect(() => {
    if (!ready || checked.current) return;
    checked.current = true;

    const dismiss = () => acknowledgeRestoredPredictions();

    predictionsWereRestored().then((restored) => {
      if (!restored) return;
      Alert.alert(
        "Cycle Predictions is on again",
        "An older version of the app could turn it off by itself. This update turned it back on. If you turned it off yourself, you can turn it off again in Settings.",
        [{ text: "OK", onPress: dismiss }],
        { cancelable: true, onDismiss: dismiss },
      );
    });
  }, [ready]);
}
