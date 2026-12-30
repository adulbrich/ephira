import { useState, useEffect, useCallback, useRef } from "react";
import { View, StyleSheet } from "react-native";
import { List, Text, Divider, useTheme } from "react-native-paper";
import {
  upsertPregnancyDay,
  getPregnancyDay,
  getPregnancyAppointmentsForDate,
} from "@/db/database";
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
  const initialLoadComplete = useRef(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);

  // load data for selected date
  useEffect(() => {
    const fetchAll = async () => {
      initialLoadComplete.current = false;

      const day = await getPregnancyDay(date);
      setKicks(day?.kicks ?? 0);
      setSymptoms(day?.symptoms ? JSON.parse(day.symptoms) : []);
      setMoods(day?.moods ? JSON.parse(day.moods) : []);
      setNotes(day?.notes ?? "");

      const appts = await getPregnancyAppointmentsForDate(date);
      setAppointments(appts);

      setExpandedAccordion(null);
      initialLoadComplete.current = true;
    };

    if (date) fetchAll();
  }, [
    date,
    setKicks,
    setSymptoms,
    setMoods,
    setNotes,
    setAppointments,
    setExpandedAccordion,
  ]);

  const save = useCallback(async () => {
    if (isSavingRef.current) return;
    isSavingRef.current = true;
    try {
      await upsertPregnancyDay(date, kicks, symptoms, moods, notes);
      setSaveMessageContent(["Saved!"]);
      setSaveMessageVisible(true);
    } catch {
      setSaveMessageContent(["Save failed. Please try again."]);
      setSaveMessageVisible(true);
    } finally {
      isSavingRef.current = false;
    }
  }, [date, kicks, symptoms, moods, notes]);

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  // Flush, not cancel, when the date moves on or the view goes: the pending edit
  // belongs to the day that is closing. Declared before the debounce, whose cleanup drops the
  // timer; saveRef still holds that day's save, since cleanups run first.
  useEffect(() => {
    return () => {
      if (!saveTimeoutRef.current) return;
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
      saveRef.current();
    };
  }, [date]);

  // debounced auto-save whenever data changes
  useEffect(() => {
    if (!date || !initialLoadComplete.current) return;

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      saveTimeoutRef.current = null;
      saveRef.current();
    }, 400);

    return () => {
      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = null;
      }
    };
  }, [kicks, symptoms, moods, notes, date]);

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
