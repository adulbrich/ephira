import { View } from "react-native";
import {
  Button,
  Divider,
  List,
  Text,
  useTheme,
  Card,
} from "react-native-paper";
import { ThemedView } from "@/components/ThemedView";
import {
  usePredictionChoice,
  usePredictedCycle,
  useCalendarFilters,
  useData,
  useDatabaseChangeNotifier,
} from "@/stores/calendar-storage";
import { refreshPredictions } from "@/services/cyclePredictions";
import { useToday } from "@/hooks/useToday";
import { startOfLocalDay } from "@/utils/dates";
import { useState, useEffect } from "react";
import {
  applyPredictionChoice,
  loadPredictionAvailability,
  type PredictionAvailability,
} from "@/services/predictionAvailability";
import {
  getPredictionAccuracy,
  generateTestPredictionData,
  deleteAllPredictionSnapshots,
} from "@/db/database";
import { CYCLE_PREDICTION_CONSTANTS } from "@/constants/CyclePrediction";

export default function CyclePredictions() {
  const theme = useTheme();
  const { predictionChoice, setPredictionChoice } = usePredictionChoice();
  const { setPredictedCycle } = usePredictedCycle();
  const { setSelectedFilters, selectedFilters } = useCalendarFilters();
  const { databaseChange } = useDatabaseChangeNotifier();
  const { data: flowDays } = useData();
  const today = useToday();

  const [dataStatus, setDataStatus] = useState<PredictionAvailability>({
    cycleCount: 0,
    hasEnough: false,
    message: "Checking...",
  });

  const [accuracyStats, setAccuracyStats] = useState<{
    totalChecked: number;
    totalCorrect: number;
    accuracyPercentage: number;
  } | null>(null);

  // Fetch prediction accuracy stats
  useEffect(() => {
    const fetchAccuracy = async () => {
      try {
        const stats = await getPredictionAccuracy();
        setAccuracyStats(stats);
      } catch (error) {
        console.error("Error fetching prediction accuracy:", error);
      }
    };

    if (predictionChoice) {
      fetchAccuracy();
      // Refresh accuracy stats every 10 seconds when predictions are enabled
      const interval = setInterval(fetchAccuracy, 10000);
      return () => clearInterval(interval);
    }
  }, [predictionChoice]);

  // Availability is read, never written: too little data empties the
  // forecast but leaves the user's choice alone (CONTEXT.md, Prediction).
  useEffect(() => {
    let stale = false;

    loadPredictionAvailability()
      .then((availability) => {
        if (!stale) setDataStatus(availability);
      })
      .catch((error) => {
        console.error("Error checking data quality:", error);
        if (stale) return;
        setDataStatus({
          cycleCount: 0,
          hasEnough: false,
          message: "Error checking data quality",
        });
      });

    return () => {
      stale = true;
    };
  }, [databaseChange, flowDays]);

  // Keep the forecast in step with the data and the day while predictions are
  // on. It re-runs when availability changes; refreshPredictions empties the
  // forecast when there is too little data.
  useEffect(() => {
    if (!predictionChoice) {
      // biome-ignore lint/nursery/useReactCompiler: sets state in an effect (#245)
      setPredictedCycle([]);
      return;
    }

    let stale = false;
    refreshPredictions(today)
      .then((predictions) => {
        if (!stale) setPredictedCycle(predictions);
      })
      .catch(() => {
        // Without the error, whose message can carry the query's values.
        console.error("Could not refresh the forecast");
      });

    return () => {
      stale = true;
    };
  }, [predictionChoice, dataStatus.hasEnough, today, setPredictedCycle]);

  const handleOptionChange = async () => {
    const result = await applyPredictionChoice({
      choice: !predictionChoice,
      filters: selectedFilters,
      referenceDay: startOfLocalDay(),
    });

    setPredictionChoice(result.choice);
    setSelectedFilters(result.filters);
    setPredictedCycle(result.predictions);
  };

  return (
    <ThemedView>
      <List.Section>
        <List.Accordion
          title={
            predictionChoice
              ? "Cycle Predictions (Enabled)"
              : "Cycle Predictions (Disabled)"
          }
          titleStyle={{
            fontSize: 20,
          }}
        >
          <View style={{ paddingLeft: 15, paddingRight: 15, gap: 10 }}>
            <Card
              mode="outlined"
              style={{
                backgroundColor: dataStatus.hasEnough
                  ? theme.colors.primaryContainer
                  : theme.colors.surfaceVariant,
                marginBottom: 10,
              }}
            >
              <Card.Content>
                <Text variant="titleMedium" style={{ marginBottom: 5 }}>
                  Data Status
                </Text>
                <Text>{dataStatus.message}</Text>
                {!dataStatus.hasEnough && dataStatus.cycleCount > 0 && (
                  <Text
                    style={{ marginTop: 5, fontSize: 12, fontStyle: "italic" }}
                  >
                    Tip: Each cycle needs at least{" "}
                    {CYCLE_PREDICTION_CONSTANTS.MIN_CONSECUTIVE_DAYS}{" "}
                    consecutive flow days.
                  </Text>
                )}
              </Card.Content>
            </Card>

            {accuracyStats && accuracyStats.totalChecked > 0 && (
              <Card
                mode="outlined"
                style={{
                  backgroundColor:
                    accuracyStats.accuracyPercentage >= 80
                      ? theme.colors.primaryContainer
                      : accuracyStats.accuracyPercentage >= 50
                        ? theme.colors.secondaryContainer
                        : theme.colors.errorContainer,
                  marginBottom: 10,
                }}
              >
                <Card.Content>
                  <Text variant="titleMedium" style={{ marginBottom: 5 }}>
                    Prediction Accuracy
                  </Text>
                  <Text variant="headlineSmall" style={{ fontWeight: "bold" }}>
                    {accuracyStats.accuracyPercentage}%
                  </Text>
                  <Text style={{ marginTop: 5 }}>
                    {accuracyStats.totalCorrect} out of{" "}
                    {accuracyStats.totalChecked} predictions were accurate
                  </Text>
                  <Text
                    style={{ marginTop: 5, fontSize: 12, fontStyle: "italic" }}
                  >
                    {accuracyStats.accuracyPercentage >= 80
                      ? "Excellent! Your cycles are very predictable."
                      : accuracyStats.accuracyPercentage >= 50
                        ? "Good accuracy. Continue logging for better predictions."
                        : "Your cycles may be irregular. Consider consulting a healthcare provider."}
                  </Text>
                </Card.Content>
              </Card>
            )}

            <Text>
              Here you can choose whether or not to enable cycle predictions.
            </Text>
            <Button
              mode="elevated"
              textColor={theme.colors.onPrimaryContainer}
              buttonColor={theme.colors.primaryContainer}
              onPress={async () => {
                await handleOptionChange();
              }}
            >
              {predictionChoice ? "Enabled" : "Disabled"}
            </Button>
            {!dataStatus.hasEnough && (
              <Text
                style={{
                  fontSize: 12,
                  fontStyle: "italic",
                  color: theme.colors.error,
                }}
              >
                Predictions start once you have{" "}
                {CYCLE_PREDICTION_CONSTANTS.MIN_CYCLES_FOR_PREDICTION} complete
                cycles.
              </Text>
            )}

            {predictionChoice && dataStatus.hasEnough && (
              <Card
                mode="outlined"
                style={{
                  backgroundColor: theme.colors.secondaryContainer,
                  marginTop: 10,
                }}
              >
                <Card.Content>
                  <Text variant="titleMedium" style={{ marginBottom: 5 }}>
                    Want reminders?
                  </Text>
                  <Text>
                    Enable notifications in the settings below to get reminded
                    before your predicted periods.
                  </Text>
                </Card.Content>
              </Card>
            )}

            <Text>
              This feature predicts your next menstrual cycles based on your
              logged flow data. The app analyzes your cycle history to calculate
              your average cycle length and predicts the next 3 upcoming cycles.
            </Text>
            <Text variant="titleMedium" style={{ marginTop: 10 }}>
              How it works:
            </Text>
            <Text>
              • Log at least 3 consecutive flow days to create a cycle
            </Text>
            <Text>
              • The app calculates your average cycle length from past cycles
            </Text>
            <Text>
              • Predictions appear on the calendar for your next{" "}
              {CYCLE_PREDICTION_CONSTANTS.MAX_FUTURE_CYCLES} cycles
            </Text>
            <Text>• More historical data = more accurate predictions</Text>
            <Text>
              • Confidence levels shown by size & brightness (taller & brighter
              = more confident)
            </Text>
            <Text>
              • Accuracy is tracked automatically as you log new flow data
            </Text>
            <Text variant="titleMedium" style={{ marginTop: 10 }}>
              Tips for accuracy:
            </Text>
            <Text>• Log consistently for at least 2-3 complete cycles</Text>
            <Text>
              • Use the "Cycle Start" toggle to manually mark cycle beginnings
            </Text>
            <Text>• Predictions only show for future dates</Text>
            <Text style={{ marginTop: 10, fontStyle: "italic" }}>
              Note: Predictions are estimates based on your unique patterns. If
              you have irregular cycles, predictions may be less accurate.
            </Text>

            {/* Test utilities - only show in development */}
            {__DEV__ && (
              <>
                <Text
                  variant="titleMedium"
                  style={{ marginTop: 20, color: theme.colors.error }}
                >
                  Test Utilities (Dev Only)
                </Text>
                <View style={{ gap: 10, marginTop: 10 }}>
                  <Button
                    mode="outlined"
                    onPress={async () => {
                      await generateTestPredictionData("high");
                      // Trigger refresh
                      const stats = await getPredictionAccuracy();
                      setAccuracyStats(stats);
                    }}
                  >
                    Generate High Accuracy (85%)
                  </Button>
                  <Button
                    mode="outlined"
                    onPress={async () => {
                      await generateTestPredictionData("medium");
                      const stats = await getPredictionAccuracy();
                      setAccuracyStats(stats);
                    }}
                  >
                    Generate Medium Accuracy (65%)
                  </Button>
                  <Button
                    mode="outlined"
                    onPress={async () => {
                      await generateTestPredictionData("low");
                      const stats = await getPredictionAccuracy();
                      setAccuracyStats(stats);
                    }}
                  >
                    Generate Low Accuracy (35%)
                  </Button>
                  <Button
                    mode="outlined"
                    buttonColor={theme.colors.errorContainer}
                    onPress={async () => {
                      await deleteAllPredictionSnapshots();
                      setAccuracyStats(null);
                    }}
                  >
                    Clear All Test Data
                  </Button>
                </View>
              </>
            )}
          </View>
        </List.Accordion>
      </List.Section>
      {/* Divider wouldn't show up on Android with the margin added */}
      <Divider style={{ marginBottom: 0.2 }} />
    </ThemedView>
  );
}
