import { Alert } from "react-native";
import { List, Text, useTheme } from "react-native-paper";
import { router } from "expo-router";
import { updateSetting } from "@/db/database";
import {
  SettingsKeys,
  TRACKING_MODES,
  type TrackingModeType,
} from "@/constants/Settings";
import {
  useDatabaseChangeNotifier,
  useTrackingMode,
} from "@/stores/calendar-storage";

/**
 * Stores `mode` and opens its tabs. The stored mode is what `app/index.tsx`
 * opens on the next launch.
 */
export async function switchTrackingMode(mode: TrackingModeType) {
  await updateSetting(SettingsKeys.trackingMode, mode);
  useTrackingMode.getState().setTrackingMode(mode);
  // The mode decides whether there is a forecast. Usually the tabs opened here
  // mount and make it, but the walkthrough replay can have opened them already.
  useDatabaseChangeNotifier.getState().setDatabaseChange(Date.now().toString());
  router.replace(
    mode === TRACKING_MODES.PREGNANCY ? "/(pregnancy-tabs)" : "/(tabs)",
  );
}

export default function TrackingModeSettings() {
  const theme = useTheme();
  // From the store, which `switchTrackingMode` updates: this screen can stay
  // open through a switch.
  const { trackingMode } = useTrackingMode();

  const handleSwitch = () => {
    const targetMode =
      trackingMode === TRACKING_MODES.CYCLE
        ? TRACKING_MODES.PREGNANCY
        : TRACKING_MODES.CYCLE;

    const targetLabel =
      targetMode === TRACKING_MODES.PREGNANCY
        ? "Pregnancy Tracking"
        : "Cycle Tracking";

    Alert.alert(
      `Switch to ${targetLabel}?`,
      `This will switch the app to ${targetLabel} mode. Your existing data will not be affected.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Switch",
          style: "default",
          onPress: () => switchTrackingMode(targetMode),
        },
      ],
    );
  };

  const currentLabel =
    trackingMode === TRACKING_MODES.PREGNANCY
      ? "Pregnancy Tracking"
      : "Cycle Tracking";

  const switchLabel =
    trackingMode === TRACKING_MODES.PREGNANCY
      ? "Switch to Cycle Tracking"
      : "Switch to Pregnancy Tracking";

  return (
    <List.Section>
      <List.Accordion
        title="Tracking Mode"
        description={currentLabel}
        left={(props) => <List.Icon {...props} icon="swap-horizontal" />}
      >
        <List.Item
          title={switchLabel}
          description="Your existing data will not be affected"
          descriptionStyle={{ color: theme.colors.onSurfaceVariant }}
          left={(props) => (
            <List.Icon
              {...props}
              icon={
                trackingMode === TRACKING_MODES.PREGNANCY
                  ? "calendar-heart"
                  : "baby-carriage"
              }
              color={theme.colors.primary}
            />
          )}
          onPress={handleSwitch}
          titleStyle={{ color: theme.colors.primary }}
        />
        <Text
          style={{
            fontSize: 13,
            color: theme.colors.onSurfaceVariant,
            paddingHorizontal: 16,
            paddingBottom: 12,
          }}
        >
          Currently in{" "}
          <Text style={{ fontWeight: "bold" }}>{currentLabel}</Text> mode.
        </Text>
      </List.Accordion>
    </List.Section>
  );
}
