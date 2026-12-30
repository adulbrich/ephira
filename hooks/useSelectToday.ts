import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useToday } from "@/hooks/useToday";
import { getToday, isToday, onReturnOnNewDay } from "@/services/today";
import { formatAsISODate } from "@/utils/dates";

/**
 * Selects today on a calendar: on opening its tab, on Jump to today, and on
 * coming back to the app on a new day if the day selected was today when it was
 * selected. Logging into it would otherwise go to a day gone by.
 *
 * Not when midnight passes with the app open: the user may be logging, and the
 * edits that follow would go to another Day than the ones before.
 *
 * `calendarKey` goes on the Calendar, which shows the current month when it
 * mounts and has no prop that sends it back there later.
 */
export function useSelectToday(date: string, setDate: (date: string) => void) {
  const today = formatAsISODate(useToday());
  const [calendarKey, setCalendarKey] = useState(0);

  const selectedAsToday = useRef(false);
  useEffect(() => {
    selectedAsToday.current = isToday(date);
  }, [date]);

  useFocusEffect(
    useCallback(() => {
      setDate(formatAsISODate(getToday()));
    }, [setDate]),
  );

  const jumpToToday = useCallback(() => {
    setDate(formatAsISODate(getToday()));
    setCalendarKey((key) => key + 1);
  }, [setDate]);

  useEffect(
    () =>
      onReturnOnNewDay(() => {
        if (selectedAsToday.current) jumpToToday();
      }),
    [jumpToToday],
  );

  return { today, calendarKey, jumpToToday };
}
