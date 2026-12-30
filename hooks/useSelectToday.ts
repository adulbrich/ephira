import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useToday } from "@/hooks/useToday";
import { getToday, isToday, onReturnOnNewDay } from "@/services/today";
import { formatAsISODate } from "@/utils/dates";

/**
 * The Selected Date of a calendar, and when it becomes today: on opening its
 * tab, on Jump to today, and on coming back to the app on a new day if the day
 * selected was today when it was selected. Logging into it would otherwise go
 * to a day gone by.
 *
 * Not when midnight passes with the app open: the user may be logging, and the
 * edits that follow would go to another Day than the ones before.
 *
 * `calendarKey` goes on the Calendar, which shows the current month when it
 * mounts. Its `initialDate` moves it only when that changes, and Jump to today
 * has to work twice on one day.
 */
export function useSelectToday(setDate: (date: string) => void) {
  const today = formatAsISODate(useToday());
  const [calendarKey, setCalendarKey] = useState(0);

  // Recorded as the user selects, not when the date changes: a day picked again
  // is the same date, and by then it can have become today or stopped being it.
  const selectedAsToday = useRef(false);
  const selectDate = useCallback(
    (date: string) => {
      selectedAsToday.current = isToday(date);
      setDate(date);
    },
    [setDate],
  );

  useFocusEffect(
    useCallback(() => {
      selectDate(formatAsISODate(getToday()));
    }, [selectDate]),
  );

  const jumpToToday = useCallback(() => {
    selectDate(formatAsISODate(getToday()));
    setCalendarKey((key) => key + 1);
  }, [selectDate]);

  useEffect(
    () =>
      onReturnOnNewDay(() => {
        if (selectedAsToday.current) jumpToToday();
      }),
    [jumpToToday],
  );

  return { today, calendarKey, selectDate, jumpToToday };
}
