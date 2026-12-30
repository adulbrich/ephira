import { useCallback, useEffect, useMemo, useState } from "react";
import { SafeAreaView, StyleSheet, View } from "react-native";
import { Button, Text, useTheme } from "react-native-paper";
import { ThemedView } from "@/components/ThemedView";
import FadeInView from "@/components/animations/FadeInView";
import ContractionTimer from "@/components/pregnancy/ContractionTimer";
import PregnancyProgressRing from "@/components/pregnancy/PregnancyProgressRing";
import PregnancySetupDialog from "@/components/pregnancy/PregnancySetupDialog";
import {
  DEFAULT_GESTATION_OFFSET_DAYS,
  getBabySizeForWeek,
  PREGNANCY_WEEKS,
} from "@/constants/Pregnancy";
import { switchTrackingMode } from "@/components/settings/TrackingModeSettings";
import { TRACKING_MODES } from "@/constants/Settings";
import { usePregnancySetup } from "@/hooks/usePregnancySetup";
import { useToday } from "@/hooks/useToday";
import { loadPregnancyAnchor } from "@/db/pregnancyAnchor";
import { formatDueDate, gestationalAge } from "@/utils/pregnancyDates";

export default function PregnancyHome() {
  const theme = useTheme();
  const [loading, setLoading] = useState(true);
  const [startDateIso, setStartDateIso] = useState<string | null>(null);
  const [gestationOffsetDays, setGestationOffsetDays] = useState(
    DEFAULT_GESTATION_OFFSET_DAYS,
  );

  const today = useToday();

  const {
    setSetupVisible,
    hydrateFromAnchor,
    setupVisible,
    setupMethod,
    setSetupMethod,
    notSurePath,
    setNotSurePath,
    setWeeksInput,
    setDaysInput,
    parsedWeekValue,
    parsedDayValue,
    dueDateInput,
    lastPeriodInput,
    conceptionDateInput,
    activeDateField,
    showDatePicker,
    setShowDatePicker,
    dueDateMin,
    dueDateMax,
    saving,
    setupError,
    handleSaveSetup,
    openDatePicker,
    onDateChange,
  } = usePregnancySetup({
    today,
    onSaved: (isoDate, offsetDays) => {
      setStartDateIso(isoDate);
      setGestationOffsetDays(offsetDays);
    },
  });

  const loadPregnancySettings = useCallback(async () => {
    try {
      // Read once. The start date used to be read here and again inside
      // hydrateFromSettings, which then ignored the boolean it was handed.
      const anchor = await loadPregnancyAnchor();

      setStartDateIso(anchor.startDateIso);
      setSetupVisible(!anchor.startDateIso);
      setGestationOffsetDays(anchor.gestationOffsetDays);
      hydrateFromAnchor(anchor);
    } finally {
      setLoading(false);
    }
  }, [
    // biome-ignore lint/nursery/useReactCompiler: a false alarm on try/finally, every dependency is used
    hydrateFromAnchor,
    setSetupVisible,
  ]);

  useEffect(() => {
    loadPregnancySettings();
  }, [loadPregnancySettings]);

  // One derivation, from utils/pregnancyDates.ts, rather than seven memos
  // retyping the rule that also lives in usePregnancySetup and the info route.
  const age = useMemo(
    () =>
      startDateIso
        ? gestationalAge(startDateIso, gestationOffsetDays, today)
        : null,
    [startDateIso, gestationOffsetDays, today],
  );

  const babySize = age ? getBabySizeForWeek(age.weekNumber) : "";

  return (
    <FadeInView duration={200} backgroundColor={theme.colors.background}>
      <ThemedView style={styles.container}>
        <SafeAreaView style={styles.safeArea}>
          {loading ? (
            <View style={styles.content}>
              <Text
                variant="bodyLarge"
                style={{ color: theme.colors.onSurface }}
              >
                Loading your progress...
              </Text>
            </View>
          ) : (
            <View style={styles.content}>
              <View style={styles.progressSection}>
                <View style={styles.progressContent}>
                  <PregnancyProgressRing
                    weekNumber={age?.weekNumber ?? 0}
                    babySize={babySize}
                    ringProgress={age?.progress ?? 0}
                  />

                  <Text
                    variant="titleMedium"
                    style={{ color: theme.colors.onSurface }}
                  >
                    Week {age?.weekNumber ?? 0} • Day{" "}
                    {(age?.dayInWeek ?? 0) + 1}
                  </Text>
                  <Text
                    variant="bodyLarge"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    {age?.trimesterLabel ?? ""}
                  </Text>
                  <Text
                    variant="bodyLarge"
                    style={{ color: theme.colors.onSurfaceVariant }}
                  >
                    Due Date: {age ? formatDueDate(age.dueDate) : "-"}
                  </Text>
                </View>

                <Text
                  variant="bodyMedium"
                  style={[
                    styles.subText,
                    { color: theme.colors.onSurfaceVariant },
                  ]}
                >
                  {age
                    ? `${age.dueDaysRemaining} days until week ${PREGNANCY_WEEKS}.`
                    : "Set up your pregnancy details to see progress."}
                </Text>

                <ContractionTimer />

                <Button
                  mode="outlined"
                  onPress={() => {
                    // Read into the dialog now, not when the screen loaded:
                    // the week and day it opens on are today's.
                    hydrateFromAnchor({ startDateIso, gestationOffsetDays });
                    setSetupVisible(true);
                  }}
                  style={styles.actionButton}
                >
                  Edit Pregnancy Start
                </Button>
              </View>
            </View>
          )}
        </SafeAreaView>

        <PregnancySetupDialog
          visible={setupVisible}
          dismissable={!!startDateIso}
          onDismiss={() => {
            // A save in flight would land its start date after the switch.
            if (saving) return;
            // With no start date there is no pregnancy to show, so leaving
            // setup leaves the mode. Cycle is the only other one.
            if (startDateIso) setSetupVisible(false);
            else switchTrackingMode(TRACKING_MODES.CYCLE);
          }}
          setupMethod={setupMethod}
          setSetupMethod={setSetupMethod}
          notSurePath={notSurePath}
          setNotSurePath={setNotSurePath}
          setWeeksInput={setWeeksInput}
          setDaysInput={setDaysInput}
          parsedWeekValue={parsedWeekValue}
          parsedDayValue={parsedDayValue}
          dueDateInput={dueDateInput}
          lastPeriodInput={lastPeriodInput}
          conceptionDateInput={conceptionDateInput}
          activeDateField={activeDateField}
          showDatePicker={showDatePicker}
          setShowDatePicker={setShowDatePicker}
          dueDateMin={dueDateMin}
          dueDateMax={dueDateMax}
          today={today}
          saving={saving}
          setupError={setupError}
          onSave={handleSaveSetup}
          openDatePicker={openDatePicker}
          onDateChange={onDateChange}
        />
      </ThemedView>
    </FadeInView>
  );
}

const styles = StyleSheet.create({
  container: {
    height: "100%",
    padding: 4,
    gap: 10,
  },
  safeArea: {
    flex: 1,
  },
  content: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 36,
  },
  progressSection: {
    width: "100%",
    alignItems: "center",
    marginTop: -8,
  },
  progressContent: {
    alignItems: "center",
    gap: 18,
    paddingVertical: 4,
    width: "100%",
  },
  subText: {
    textAlign: "center",
  },
  actionButton: {
    width: "100%",
    marginTop: 8,
  },
});
