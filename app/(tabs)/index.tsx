import { StyleSheet, View, Pressable } from "react-native";
import { ThemedView } from "@/components/ThemedView";
import FlowChart from "@/components/FlowChart";
import { useFlowDays } from "@/hooks/useFlowDays";
import { FlowColors } from "@/constants/Colors";
import {
  useDatabaseChangeNotifier,
  usePredictedCycle,
} from "@/stores/calendar-storage";
import { getFlowTypeString } from "@/constants/Flow";
import { useTheme, Text, Button } from "react-native-paper";
import FadeInView from "@/components/animations/FadeInView";
import { useState, useCallback, useEffect } from "react";
import {
  getActiveBirthControlType,
  quickLogBirthControlForToday,
  getBirthControlNameLoggedOn,
  LONG_TERM_BC_TYPES,
} from "@/db/quickBirthControl";
import { useCyclePhase } from "@/hooks/useCyclePhase";
import { useToday } from "@/hooks/useToday";
import { CYCLE_PHASES } from "@/constants/CyclePhases";
import { useRouter } from "expo-router";
import { refreshPredictions } from "@/services/cyclePredictions";
import { LinearGradient } from "expo-linear-gradient";

import { TourAnchor } from "@/assets/src/tour/TourAnchor";

export default function HomeScreen() {
  const theme = useTheme();
  const router = useRouter();
  const flowData = useFlowDays();
  const [busy, setBusy] = useState(false);
  const [activeBCType, setActiveBCType] = useState<string | null>(null);
  const [loggedToday, setLoggedToday] = useState<string | null>(null);
  const { setDatabaseChange, databaseChange } = useDatabaseChangeNotifier();
  const { predictedCycle, setPredictedCycle } = usePredictedCycle();
  const today = useToday();
  const { cycleState, loading: cycleLoading } = useCyclePhase(
    flowData,
    predictedCycle,
    today,
  );

  // Load cycle data on mount, when the database changes and on a new day. Safe to re-run:
  // refreshPredictions reconciles rather than inserting.
  useEffect(() => {
    refreshPredictions(today)
      .then(setPredictedCycle)
      .catch(() => {
        // Keep the last forecast, which is likelier right than none. The error
        // stays out of the log: a failed query's message carries its values.
        console.error("Could not refresh the forecast");
      });
  }, [databaseChange, today, setPredictedCycle]);

  // Load active BC type and today's log status
  useEffect(() => {
    let stale = false;
    getActiveBirthControlType().then(setActiveBCType);
    getBirthControlNameLoggedOn(today).then((name) => {
      if (!stale) setLoggedToday(name);
    });

    return () => {
      stale = true;
    };
  }, [databaseChange, today]);

  const onQuickBC = useCallback(async () => {
    if (busy || loggedToday || !activeBCType) return;
    setBusy(true);
    try {
      await quickLogBirthControlForToday(activeBCType);
      setLoggedToday(activeBCType);
      setDatabaseChange(Date.now().toString());
    } catch (e) {
      console.error("Quick BC Error:", e);
      alert(
        `Couldn't quick-log birth control: ${e instanceof Error ? e.message : String(e)}`,
      );
    } finally {
      setBusy(false);
    }
  }, [busy, loggedToday, activeBCType, setDatabaseChange]);

  // Get up to 5 most recent logged days
  const recentFlowDays = [...flowData]
    .filter((day) => day.flow_intensity !== undefined)
    .sort((a, b) => new Date(b.date).valueOf() - new Date(a.date).valueOf())
    .slice(0, 5);

  // The phase is knowable from one logged cycle, and the home screen is the
  // thing that requires two before showing it (#163). `hasEnoughData` is
  // countCompleteCycles(...) >= MIN_CYCLES_FOR_PREDICTION, the same gate the
  // settings screen and the cycle tab's prediction card already use.
  const shownCycleState = cycleState?.hasEnoughData ? cycleState : null;
  const currentPhase = shownCycleState
    ? CYCLE_PHASES[shownCycleState.currentPhase]
    : null;
  const phaseName = currentPhase ? currentPhase.name : null;

  const handlePhasePress = useCallback(() => {
    router.push("/(tabs)/cycle");
  }, [router]);

  return (
    <FadeInView duration={200} backgroundColor={theme.colors.background}>
      <ThemedView style={styles.viewContainer}>
        <View
          style={{ flex: 1, justifyContent: "center", alignContent: "center" }}
        >
          {/* The placeholder is for a cycle state not yet known, not for one
              known to be short of two cycles. */}
          {(phaseName && currentPhase) || (cycleLoading && !cycleState) ? (
            <Pressable
              onPress={handlePhasePress}
              hitSlop={{
                top: 10,
                bottom: 10,
                left: 10,
                right: 10,
              }}
              pressRetentionOffset={{
                top: 10,
                bottom: 10,
                left: 10,
                right: 10,
              }}
              style={({ pressed }) => [
                styles.phaseButton,
                {
                  opacity: pressed ? 0.8 : 1,
                },
              ]}
            >
              <LinearGradient
                colors={
                  currentPhase?.gradientColors ?? [
                    theme.colors.primaryContainer,
                    theme.colors.primary,
                  ]
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.phaseButtonGradient}
              >
                <Text
                  style={[
                    styles.phaseButtonText,
                    { color: theme.colors.onPrimary },
                  ]}
                >
                  {phaseName
                    ? `You're in your ${phaseName} phase`
                    : "Loading phase..."}
                </Text>
              </LinearGradient>
            </Pressable>
          ) : null}
          <View style={styles.flowChartContainer}>
            <TourAnchor id="home.flowChart">
              <FlowChart />
            </TourAnchor>
          </View>
          <View style={{ alignItems: "center", marginTop: 8, gap: 6 }}>
            <TourAnchor id="home.quickBirthControl">
              {!activeBCType ? (
                <Button
                  mode="outlined"
                  icon="pill"
                  onPress={() => router.push("/(tabs)/settings")}
                  style={{ width: 220 }}
                >
                  Set up Birth Control
                </Button>
              ) : LONG_TERM_BC_TYPES.includes(activeBCType) ? (
                <Button
                  mode="outlined"
                  icon="shield-check"
                  disabled
                  style={{ width: 220 }}
                >
                  On {activeBCType}
                </Button>
              ) : (
                <Button
                  mode="contained"
                  icon="pill"
                  loading={busy}
                  disabled={!!loggedToday}
                  onPress={onQuickBC}
                  style={{ width: 220 }}
                >
                  Quick Birth Control
                </Button>
              )}
            </TourAnchor>
            {activeBCType &&
              !LONG_TERM_BC_TYPES.includes(activeBCType) &&
              loggedToday && (
                <Text
                  style={{
                    color: theme.colors.primary,
                    fontSize: 13,
                    textAlign: "center",
                  }}
                >
                  {loggedToday} logged today!
                </Text>
              )}
          </View>

          {/* (Optional) spotlight the section title too */}
          <TourAnchor id="home.recentFlowTitle">
            <Text
              style={{
                color: theme.colors.secondary,
                fontSize: 24,
                fontWeight: "bold",
                paddingVertical: 16,
                textAlign: "center",
              }}
            >
              Your Most Recent Flow Dates
            </Text>
          </TourAnchor>

          <View style={styles.flowLogContainer}>
            {recentFlowDays.length > 0 ? (
              recentFlowDays.map((day) => {
                const localDate = new Date(`${day.date}T00:00:00`);
                const weekday = localDate.toLocaleDateString(undefined, {
                  weekday: "short",
                });
                const month = localDate.toLocaleDateString(undefined, {
                  month: "short",
                });
                const dayOfMonth = localDate.toLocaleDateString(undefined, {
                  day: "numeric",
                });

                const flowType = getFlowTypeString(day.flow_intensity ?? 0);
                const backgroundColor = flowType
                  ? FlowColors[flowType]
                  : FlowColors.white;

                return (
                  <View
                    key={day.date}
                    style={[styles.flowLogItem, { backgroundColor }]}
                  >
                    <Text style={styles.flowLogText}>{weekday}</Text>
                    <Text style={styles.flowLogText}>{month}</Text>
                    <Text style={styles.flowLogText}>{dayOfMonth}</Text>
                  </View>
                );
              })
            ) : (
              <View
                style={[
                  styles.flowLogItem,
                  { backgroundColor: theme.colors.secondary, width: "90%" },
                ]}
              >
                <Text
                  style={[
                    styles.flowLogText,
                    {
                      fontSize: 16,
                      color: theme.colors.onSecondary,
                    },
                  ]}
                >
                  No Flow Dates Logged!
                </Text>
              </View>
            )}
          </View>
        </View>
      </ThemedView>
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  viewContainer: {
    height: "100%",
    padding: 4,
    display: "flex",
    gap: 10,
  },
  phaseButton: {
    marginHorizontal: 16,
    marginTop: 48,
    marginBottom: 8,
    borderRadius: 25,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
    zIndex: 10,
    overflow: "hidden",
  },
  phaseButtonGradient: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  flowChartContainer: {
    marginTop: 4,
  },
  phaseButtonText: {
    fontSize: 18,
    fontWeight: "600",
    textShadowColor: "rgba(0, 0, 0, 0.2)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  flowLogContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-evenly",
    padding: 4,
  },
  flowLogItem: {
    width: "16%",
    height: "40%",
    padding: 10,
    margin: 4,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
  },
  flowLogText: {
    color: "white",
    fontSize: 16,
    fontWeight: "bold",
    textAlign: "center",
    textShadowColor: "black",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 3,
  },
});
