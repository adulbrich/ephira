import { useSyncExternalStore } from "react";
import { getToday, subscribeToToday } from "@/services/today";

/**
 * The start of today, in local time. Renders again when that moves, at midnight
 * or with the time zone, and not otherwise. The rules are in
 * `services/today.ts`.
 */
export const useToday = (): Date =>
  useSyncExternalStore(subscribeToToday, getToday);
