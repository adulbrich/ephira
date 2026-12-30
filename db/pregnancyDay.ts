import {
  getPregnancyDay,
  parseStoredNames,
  upsertPregnancyDay,
} from "@/db/operations/pregnancyDays";

/** The whole of what a user has recorded for one day in pregnancy mode. */
export type LoggedPregnancyDay = {
  date: string;
  kicks: number;
  symptoms: string[];
  moods: string[];
  notes: string;
};

async function loadPregnancyDay(date: string): Promise<LoggedPregnancyDay> {
  const row = await getPregnancyDay(date);
  return {
    date,
    kicks: row?.kicks ?? 0,
    symptoms: parseStoredNames(row?.symptoms ?? null),
    moods: parseStoredNames(row?.moods ?? null),
    notes: row?.notes ?? "",
  };
}

const sameContents = (a: LoggedPregnancyDay, b: LoggedPregnancyDay) =>
  a.date === b.date &&
  a.kicks === b.kicks &&
  a.notes === b.notes &&
  JSON.stringify([a.symptoms, a.moods]) ===
    JSON.stringify([b.symptoms, b.moods]);

export type PregnancyDaySaveOutcome =
  | { status: "saved" }
  /** The day already held this. */
  | { status: "unchanged" }
  /** A later edit replaced this one before it was written. */
  | { status: "superseded" }
  /** The edit names a day that is not open, or not loaded yet. */
  | { status: "not-open" }
  | { status: "failed"; error: unknown };

export type PregnancyDaySaver = {
  /**
   * Closes the day that was open, then loads this one once nothing is left to
   * write. Resolves null if it was closed again meanwhile.
   */
  open(date: string): Promise<LoggedPregnancyDay | null>;
  /** Saves the open day once edits rest. Resolves with what came of this one. */
  schedule(day: LoggedPregnancyDay): Promise<PregnancyDaySaveOutcome>;
  /** Makes a waiting edit due now, and lets go of the day. */
  close(): void;
};

export const PREGNANCY_SAVE_DELAY_MS = 400;

/**
 * Owns when a pregnancy day is written.
 *
 * - **Debounce.** A burst of edits collapses into one write.
 * - **One write at a time.** `upsertPregnancyDay` reads, then inserts, and the
 *   date is unique, so two at once on a new day would collide.
 * - **Nothing owed is dropped.** An edit that comes due during a write is
 *   written after it, whether its debounce ended, its day closed or the view
 *   went.
 * - **Compared when written.** What is stored can change between an edit and
 *   its turn, so a revert made during a write is written too.
 * - **Right day.** An edit is taken only for the day that is open and loaded.
 *
 * Cycle mode's `createLoggedDaySaver` keeps its own timing: it also drives the
 * forecast, and docs/adr/0001 keeps the modes apart.
 */
export function createPregnancyDaySaver(): PregnancyDaySaver {
  /** The open day as the database holds it, or null until one has loaded. */
  let stored: LoggedPregnancyDay | null = null;
  /** The latest edit not yet written. It is due once `timer` is null. */
  let edit: {
    day: LoggedPregnancyDay;
    resolve: (outcome: PregnancyDaySaveOutcome) => void;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing = false;
  let written: Promise<void> = Promise.resolve();
  let opens = 0;

  const write = async (
    day: LoggedPregnancyDay,
  ): Promise<PregnancyDaySaveOutcome> => {
    if (stored && sameContents(day, stored)) return { status: "unchanged" };
    try {
      await upsertPregnancyDay(
        day.date,
        day.kicks,
        day.symptoms,
        day.moods,
        day.notes,
      );
    } catch (error) {
      return { status: "failed", error };
    }
    // The day can have closed while this ran.
    if (stored?.date === day.date) stored = day;
    return { status: "saved" };
  };

  const writeWhatIsDue = async () => {
    writing = true;
    while (edit && !timer) {
      const { day, resolve } = edit;
      edit = null;
      resolve(await write(day));
    }
    writing = false;
  };

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    // A write already running takes the edit when it finishes.
    if (!writing) written = writeWhatIsDue();
  };

  const close = () => {
    flush();
    stored = null;
    opens += 1;
  };

  return {
    close,

    async open(date) {
      close();
      const thisOpen = opens;

      await written;
      const day = await loadPregnancyDay(date);
      if (thisOpen !== opens) return null;
      stored = day;
      return day;
    },

    schedule(day) {
      if (stored?.date !== day.date) {
        return Promise.resolve({ status: "not-open" });
      }
      edit?.resolve({ status: "superseded" });
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, PREGNANCY_SAVE_DELAY_MS);
      return new Promise((resolve) => {
        edit = { day, resolve };
      });
    },
  };
}
