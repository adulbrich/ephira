import { Tabs } from "expo-router";
import { useEffect, useState } from "react";
import { Platform } from "react-native";
import * as SplashScreen from "expo-splash-screen";
import { getDrizzleDatabase } from "@/db/database";
import { HapticTab } from "@/components/HapticTab";
import { IconSymbol } from "@/components/ui/IconSymbol";
import TabBarBackground from "@/components/ui/TabBarBackground";
import { useTheme } from "react-native-paper";
import { refreshPredictions } from "@/services/cyclePredictions";
import { NotificationService } from "@/services/notificationService";
import { usePredictedCycle } from "@/stores/calendar-storage";
import { startOfLocalDay } from "@/utils/dates";

export default function PregnancyTabLayout() {
  const [appIsReady, setAppIsReady] = useState(false);
  const theme = useTheme();
  const { setPredictedCycle } = usePredictedCycle();

  // Clears the period reminders cycle mode scheduled. On every launch into
  // this mode, not only on the switch: versions before 1.5.1 left them. Both
  // go even if the refresh fails: Settings schedules from the store's forecast.
  useEffect(() => {
    refreshPredictions(startOfLocalDay())
      .then(setPredictedCycle)
      .catch(() => {
        // Without the error, whose message can carry the query's values.
        console.error("Could not refresh the forecast");
        setPredictedCycle([]);
        return NotificationService.clearAllPredictionNotifications();
      });
  }, [setPredictedCycle]);

  useEffect(() => {
    async function prepare() {
      let db: ReturnType<typeof getDrizzleDatabase> | undefined;
      let attempts = 0;

      while (!db && attempts < 10) {
        db = getDrizzleDatabase();
        if (!db) {
          attempts++;
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }

      if (db) {
        setAppIsReady(true);
      } else {
        console.warn("Failed to access database after multiple attempts.");
      }

      await SplashScreen.hideAsync();
    }

    prepare();
  }, []);

  if (!appIsReady) {
    return null;
  }

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: theme.colors.primary,
        // The default inactive tint comes from React Navigation's theme, which this
        // app never sets; that theme stays light, so the tint vanishes on a dark bar.
        tabBarInactiveTintColor: theme.colors.onSurfaceVariant,
        headerShown: false,
        tabBarButton: HapticTab,
        tabBarBackground: TabBarBackground,
        tabBarStyle: Platform.select({
          ios: {
            position: "absolute",
            paddingBottom: 6,
            paddingTop: 6,
            height: 60,
          },
          default: {
            height: 65,
            paddingTop: 6,
          },
        }),
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="house.fill" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="calendar"
        options={{
          title: "Calendar",
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="calendar" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="info"
        options={{
          title: "Info",
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="info.circle" color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: "Settings",
          tabBarIcon: ({ color }) => (
            <IconSymbol size={28} name="gearshape" color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
