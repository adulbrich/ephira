import { useCallback, useEffect, useState } from "react";
import { useFocusEffect } from "expo-router";
import { useToday } from "@/hooks/useToday";
import { getToday, onReturnOnNewDay } from "@/services/today";
import { formatAsISODate } from "@/utils/dates";

/**
 * When a calendar selects today. Both modes have the one rule, so both use it.
 *
 * - On opening the tab, and on Jump to today.
 * - On coming back to the app on a new day, if today was selected when it was
 *   left. Logging into it would otherwise go to yesterday.
 * - Not when midnight passes with the app open: the user may be logging, and
 *   the edits that follow would go to another Day than the ones before.
 *
 * `calendarKey` goes on the Calendar. It has no way to be sent to a month, so
 * a new key remounts it on the current one.
 */
export function useSelectToday(date: string, setDate: (date: string) => void) {
  const today = formatAsISODate(useToday());
  const [calendarKey, setCalendarKey] = useState(0);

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
      onReturnOnNewDay((leftOn) => {
        if (date === leftOn) jumpToToday();
      }),
    [date, jumpToToday],
  );

  return { today, calendarKey, jumpToToday };
}
