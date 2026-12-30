import { useState, useEffect } from "react";
import { View, StyleSheet } from "react-native";
import { List, Text, Divider, useTheme } from "react-native-paper";
import { getPregnancyAppointmentsForDate } from "@/db/database";
import { createPregnancyDaySaver } from "@/db/pregnancyDay";
import {
  usePregnancySelectedDate,
  usePregnancyAppointments,
} from "@/stores/pregnancy-storage";
import { Section } from "@/constants/Sections";
import { useCatalogue } from "@/hooks/useCatalogue";
import KicksAccordion from "./KicksAccordion";
import AppointmentsAccordion from "./AppointmentsAccordion";
import CatalogueAccordion from "@/components/dayView/CatalogueAccordion";
import NotesAccordion from "@/components/dayView/NotesAccordion";
import Snackbar from "@/components/ui/Snackbar";

// One for the app, not one per view: the lock closes this view and opens it
// again, and the new one must not read a day the old one is still saving.
const saver = createPregnancyDaySaver();

export default function PregnancyDayView() {
  const theme = useTheme();
  // Local, like the cycle day view's. Settings screens used to null the cycle
  // accordion store to refresh the Catalogue, which never reached this view.
  const [state, setExpandedAccordion] = useState<Section | null>(null);
  const catalogue = useCatalogue();
  const {
    date,
    kicks,
    symptoms,
    moods,
    notes,
    setKicks,
    setSymptoms,
    setMoods,
    setNotes,
  } = usePregnancySelectedDate();
  const { appointments, setAppointments } = usePregnancyAppointments();

  const [saveMessageVisible, setSaveMessageVisible] = useState(false);
  const [saveMessageContent, setSaveMessageContent] = useState<string[]>([]);

  // Opening a day saves an edit still waiting on the one before it.
  useEffect(() => {
    const open = async () => {
      const day = await saver.open(date);
      if (!day) return;
      setKicks(day.kicks);
      setSymptoms(day.symptoms);
      setMoods(day.moods);
      setNotes(day.notes);

      const appts = await getPregnancyAppointmentsForDate(date);
      setAppointments(appts);

      setExpandedAccordion(null);
    };

    if (date) open();
  }, [
    date,
    setKicks,
    setSymptoms,
    setMoods,
    setNotes,
    setAppointments,
    setExpandedAccordion,
  ]);

  // Declared after the effect that opens the day: on a change of date this one
  // still holds the last day's contents, and the saver refuses them because it
  // has started opening the new one.
  useEffect(() => {
    saver
      .schedule({ date, kicks, symptoms, moods, notes })
      .then(({ status }) => {
        if (status === "saved") {
          setSaveMessageContent(["Saved!"]);
          setSaveMessageVisible(true);
        } else if (status === "failed") {
          setSaveMessageContent(["Save failed. Please try again."]);
          setSaveMessageVisible(true);
        }
      });
  }, [date, kicks, symptoms, moods, notes]);

  useEffect(() => () => saver.close(), []);

  return (
    <View style={{ backgroundColor: theme.colors.background }}>
      <View style={styles.titleContainer}>
        <Text variant="titleLarge" style={styles.titleText}>
          {new Intl.DateTimeFormat("en-US", {
            weekday: "long",
            month: "long",
            day: "numeric",
            year: "numeric",
          }).format(new Date(`${date}T00:00:00`))}
        </Text>
      </View>
      <View>
        <List.Section>
          <AppointmentsAccordion
            state={state}
            setExpandedAccordion={setExpandedAccordion}
            date={date}
            appointments={appointments}
            setAppointments={setAppointments}
          />
          <Divider />
          <KicksAccordion
            state={state}
            setExpandedAccordion={setExpandedAccordion}
            kicks={kicks}
            setKicks={setKicks}
          />
          <Divider />
          <CatalogueAccordion
            section={Section.Symptoms}
            state={state}
            setExpandedAccordion={setExpandedAccordion}
            options={catalogue.symptoms}
            selected={symptoms}
            setSelected={setSymptoms}
          />
          <Divider />
          <CatalogueAccordion
            section={Section.Moods}
            state={state}
            setExpandedAccordion={setExpandedAccordion}
            options={catalogue.moods}
            selected={moods}
            setSelected={setMoods}
          />
          <Divider />
          <NotesAccordion
            state={state}
            setExpandedAccordion={setExpandedAccordion}
            notes={notes}
            setNotes={setNotes}
          />
        </List.Section>
      </View>
      <Snackbar
        visible={saveMessageVisible}
        content={saveMessageContent}
        onDismiss={() => setSaveMessageVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  titleContainer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    padding: 10,
    paddingBottom: 0,
    paddingHorizontal: 12,
    flexWrap: "wrap",
  },
  titleText: {
    textAlign: "center",
    flexShrink: 1,
  },
});
