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

type OpenedDay = {
  /** The day as the database holds it. */
  stored: LoggedPregnancyDay;
  /** Runs while its latest edit rests. */
  timer: ReturnType<typeof setTimeout> | null;
};

type Edit = {
  day: LoggedPregnancyDay;
  resolve: (outcome: PregnancyDaySaveOutcome) => void;
};

// The writes are the app's, not one saver's. The lock closes the day view and
// opens another, and the new one must not read a day the old one still owes.
/** The latest edit of each opened day that has one not yet written. */
const owed = new Map<OpenedDay, Edit>();
let writing: OpenedDay | null = null;
let written: Promise<void> = Promise.resolve();

/** An edit is due once it no longer rests. */
const nextDue = () => [...owed].find(([opened]) => !opened.timer);

async function write(
  opened: OpenedDay,
  day: LoggedPregnancyDay,
): Promise<PregnancyDaySaveOutcome> {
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
}

async function writeWhatIsDue() {
  for (let due = nextDue(); due; due = nextDue()) {
    const [opened, { day, resolve }] = due;
    owed.delete(opened);
    writing = opened;
    resolve(await write(opened, day));
  }
  writing = null;
}

function stopResting(opened: OpenedDay) {
  if (opened.timer) clearTimeout(opened.timer);
  opened.timer = null;
  // A write already running takes the edit when it finishes.
  if (!writing) written = writeWhatIsDue();
}

/** Writes what this date is owed, and resolves once none is left. */
async function settle(date: string) {
  const owing = [...owed.keys()].filter(({ stored }) => stored.date === date);
  owing.forEach(stopResting);
  if (owing.length > 0 || writing?.stored.date === date) await written;
}

/**
 * Owns when a day in pregnancy mode is written. Each day view has its own, and
 * all of them share one queue of writes.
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
 * - **Nothing stale is read.** A day still owed a write, by any saver, loads
 *   after it. Any other day loads at once.
 *
 * Cycle mode's `createLoggedDaySaver` keeps its own timing: it also drives the
 * forecast, and docs/adr/0001 keeps the modes apart.
 */
export function createPregnancyDaySaver(): PregnancyDaySaver {
  /** Null until the day being opened has loaded. */
  let current: OpenedDay | null = null;
  /** Counts every open and close, so a load can tell it was overtaken. */
  let generation = 0;

  const close = () => {
    if (current) stopResting(current);
    current = null;
    generation += 1;
  };

  return {
    close,

    async open(date) {
      close();
      const thisOpen = generation;

      await settle(date);
      const stored = await loadPregnancyDay(date);
      if (thisOpen !== generation) return null;
      current = { stored, timer: null };
      return stored;
    },

    schedule(day) {
      const opened = current;
      if (opened?.stored.date !== day.date) {
        return Promise.resolve({ status: "not-open" });
      }
      owed.get(opened)?.resolve({ status: "superseded" });
      if (opened.timer) clearTimeout(opened.timer);
      opened.timer = setTimeout(
        () => stopResting(opened),
        PREGNANCY_SAVE_DELAY_MS,
      );
      return new Promise((resolve) => {
        owed.set(opened, { day, resolve });
      });
    },
  };
}
