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
   * Closes the day that was open, then loads this one. Resolves null if it was
   * closed again meanwhile.
   */
  open(date: string): Promise<LoggedPregnancyDay | null>;
  /** Saves the open day once edits rest. Resolves with what came of this one. */
  schedule(day: LoggedPregnancyDay): Promise<PregnancyDaySaveOutcome>;
  /** Makes a waiting edit due now, and lets go of the day. */
  close(): void;
};

export const PREGNANCY_SAVE_DELAY_MS = 400;

/** A day that was opened, as the database holds it. */
type OpenedDay = { stored: LoggedPregnancyDay };

type Edit = {
  day: LoggedPregnancyDay;
  resolve: (outcome: PregnancyDaySaveOutcome) => void;
};

/**
 * Owns when a day in pregnancy mode is written.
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
 * - **Nothing stale is read.** A day still owed a write loads after it. Any
 *   other day loads at once.
 *
 * Cycle mode's `createLoggedDaySaver` keeps its own timing: it also drives the
 * forecast, and docs/adr/0001 keeps the modes apart.
 */
export function createPregnancyDaySaver(): PregnancyDaySaver {
  /** Null until the day being opened has loaded. */
  let current: OpenedDay | null = null;
  /** Counts every open and close, so a load can tell it was overtaken. */
  let generation = 0;
  /** The latest edit of each day that has one not yet written. */
  const owed = new Map<OpenedDay, Edit>();
  /** Runs while the open day's edit rests. Any other edit owed is due. */
  let timer: ReturnType<typeof setTimeout> | null = null;
  let writing: OpenedDay | null = null;
  let written: Promise<void> = Promise.resolve();

  const nextDue = () =>
    [...owed].find(([opened]) => opened !== current || !timer);

  const isOwed = (date: string) =>
    [writing, ...owed.keys()].some((opened) => opened?.stored.date === date);

  const write = async (
    opened: OpenedDay,
    day: LoggedPregnancyDay,
  ): Promise<PregnancyDaySaveOutcome> => {
    if (sameContents(day, opened.stored)) return { status: "unchanged" };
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
    opened.stored = day;
    return { status: "saved" };
  };

  const writeWhatIsDue = async () => {
    for (let due = nextDue(); due; due = nextDue()) {
      const [opened, { day, resolve }] = due;
      owed.delete(opened);
      writing = opened;
      resolve(await write(opened, day));
    }
    writing = null;
  };

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    // A write already running takes the edit when it finishes.
    if (!writing) written = writeWhatIsDue();
  };

  const close = () => {
    flush();
    current = null;
    generation += 1;
  };

  return {
    close,

    async open(date) {
      close();
      const thisOpen = generation;

      if (isOwed(date)) await written;
      const stored = await loadPregnancyDay(date);
      if (thisOpen !== generation) return null;
      current = { stored };
      return stored;
    },

    schedule(day) {
      const opened = current;
      if (opened?.stored.date !== day.date) {
        return Promise.resolve({ status: "not-open" });
      }
      owed.get(opened)?.resolve({ status: "superseded" });
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, PREGNANCY_SAVE_DELAY_MS);
      return new Promise((resolve) => {
        owed.set(opened, { day, resolve });
      });
    },
  };
}

/**
 * The one saver the app uses. The lock closes the day view and opens another,
 * and the new one must not read a day the old one is still saving.
 */
export const pregnancyDaySaver = createPregnancyDaySaver();
