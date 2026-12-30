import {
  getPregnancyDay,
  parseStoredNames,
  upsertPregnancyDay,
} from "@/db/operations/pregnancyDays";

/** One date's record in pregnancy mode, its appointments aside. See CONTEXT.md. */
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
   * Closes the day that was open, then loads this one, with any edit to it not
   * yet written. Resolves null if it was closed again meanwhile.
   */
  open(date: string): Promise<LoggedPregnancyDay | null>;
  /** Saves the open day once edits rest. Resolves with what came of this one. */
  schedule(day: LoggedPregnancyDay): Promise<PregnancyDaySaveOutcome>;
  /** Makes a waiting edit due now, and lets go of the day. */
  close(): void;
};

export const PREGNANCY_SAVE_DELAY_MS = 400;

type OpenedDay = {
  date: string;
  /** The day as the database holds it, or null before a read or write says. */
  stored: LoggedPregnancyDay | null;
  /** Runs while its latest edit rests. */
  timer: ReturnType<typeof setTimeout> | null;
};

type Edit = {
  opened: OpenedDay;
  day: LoggedPregnancyDay;
  resolve: (outcome: PregnancyDaySaveOutcome) => void;
};

// These are the app's, not one saver's: the lock closes the day view and opens
// another, and two views can be mounted at once, on the same day or not.
/** The day each saver has open. */
const openDays = new Set<OpenedDay>();
/** The latest edit of each opened day, if not yet written. Newest last. */
let owed: Edit[] = [];
let writing: Edit | null = null;

/** The newest contents of this date that the database may not hold yet. */
const unsaved = (date: string) =>
  [writing, ...owed].filter((edit) => edit?.day.date === date).at(-1)?.day;

/** An edit is due once it no longer rests. */
const nextDue = () => owed.find(({ opened }) => !opened.timer);

async function write({ opened, day }: Edit): Promise<PregnancyDaySaveOutcome> {
  if (opened.stored && sameContents(day, opened.stored)) {
    return { status: "unchanged" };
  }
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
  // Days closed with an edit still owed too: it is compared when its turn comes.
  const owing = owed.map((edit) => edit.opened);
  for (const each of [opened, ...openDays, ...owing]) {
    if (each.date === day.date) each.stored = day;
  }
  return { status: "saved" };
}

async function writeWhatIsDue() {
  for (let edit = nextDue(); edit; edit = nextDue()) {
    owed.splice(owed.indexOf(edit), 1);
    writing = edit;
    edit.resolve(await write(edit));
  }
  writing = null;
}

function makeDue(opened: OpenedDay) {
  if (opened.timer) clearTimeout(opened.timer);
  opened.timer = null;
  // A write already running takes the edit when it finishes.
  if (!writing) void writeWhatIsDue();
}

/**
 * Owns when a Logged Pregnancy Day is written. Each day view has its own, and
 * all of them share one queue of writes.
 *
 * - **Debounce.** A burst of edits collapses into one write.
 * - **One write at a time.** `upsertPregnancyDay` reads, then inserts, and the
 *   date is unique, so two at once on a new day would collide.
 * - **Nothing due is skipped.** An edit that comes due during a write is
 *   written after it, whether its debounce ended, its day closed or the view
 *   went. A write that fails is reported, not tried again.
 * - **Compared when written.** What is stored can change between an edit and
 *   its turn, so a revert made during a write is written too.
 * - **Right day.** An edit is taken only for the day that is open and loaded.
 * - **Nothing waits.** A day opens at once, on its unsaved edit if it has one,
 *   so a slow write holds up neither the view nor the next edit.
 *
 * Cycle mode's `createLoggedDaySaver` keeps its own timing: it also drives the
 * forecast, and docs/adr/0001 keeps the modes apart.
 */
export function createPregnancyDaySaver(): PregnancyDaySaver {
  let current: OpenedDay | null = null;
  /** Whether the view has been given the contents of `current`. */
  let loaded = false;

  const close = () => {
    if (current) {
      makeDue(current);
      openDays.delete(current);
    }
    current = null;
    loaded = false;
  };

  return {
    close,

    async open(date) {
      close();
      const opened: OpenedDay = { date, stored: null, timer: null };
      current = opened;
      // Before the read, so that a write ending during it is not missed.
      openDays.add(opened);

      const row = await loadPregnancyDay(date);
      if (current !== opened) return null;
      opened.stored ??= row;
      loaded = true;
      const edit = unsaved(date);
      if (!edit) return opened.stored;
      // New lists, as a read gives, so that the view schedules what it is
      // shown: a write that fails for a closed view is then made again here.
      return { ...edit, symptoms: [...edit.symptoms], moods: [...edit.moods] };
    },

    schedule(day) {
      const opened = current;
      if (!loaded || opened?.date !== day.date) {
        return Promise.resolve({ status: "not-open" });
      }
      const replaced = owed.find((edit) => edit.opened === opened);
      replaced?.resolve({ status: "superseded" });
      owed = owed.filter((edit) => edit !== replaced);

      if (opened.timer) clearTimeout(opened.timer);
      opened.timer = setTimeout(() => makeDue(opened), PREGNANCY_SAVE_DELAY_MS);
      return new Promise((resolve) => {
        owed.push({ opened, day, resolve });
      });
    },
  };
}
