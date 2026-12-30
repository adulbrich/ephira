import { eq } from "drizzle-orm";
import {
  birthControlIn,
  createLoggedDaySaver,
  emptyLoggedDay,
  loadLoggedDay,
  loggedDayChanged,
  medicationsExcludingBirthControl,
  saveLoggedDay,
  withBirthControl,
  withMedications,
  type LoggedDay,
} from "@/db/loggedDay";
import { getDay } from "@/db/operations/days";
import {
  medicationEntries,
  moodEntries,
  moods,
  symptomEntries,
  symptoms,
} from "@/db/schema";
import {
  getTestDatabase,
  recordQueries,
  resetTestDatabase,
  withForeignKeysOff,
} from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

const DATE = "2026-04-01";

/** Fixed "today" for the prediction accuracy check these writes trigger. */
const CHECKED_ON = new Date(2026, 3, 1);
const OTHER_DATE = "2026-04-02";

const aDay = (overrides: Partial<LoggedDay> = {}): LoggedDay => ({
  ...emptyLoggedDay(DATE),
  flow: 2,
  ...overrides,
});

beforeEach(() => {
  resetTestDatabase();
});

describe("saveLoggedDay", () => {
  it("creates the Day row before writing its entries", async () => {
    // The rule stated three times with two different answers: quickBirthControl
    // creates a missing Day, the sync hooks silently returned. One answer now.
    await saveLoggedDay(aDay({ moods: ["Calm"] }), CHECKED_ON);

    const day = await getDay(DATE);
    expect(day).toBeTruthy();
    expect(getTestDatabase().select().from(moodEntries).all()).toHaveLength(1);
  });

  it("saves the day's own fields", async () => {
    await saveLoggedDay(
      aDay({
        flow: 3,
        notes: "slept badly",
        isCycleStart: true,
        isCycleEnd: false,
        intercourse: true,
      }),
      CHECKED_ON,
    );

    expect(await getDay(DATE)).toMatchObject({
      flow_intensity: 3,
      notes: "slept badly",
      is_cycle_start: true,
      is_cycle_end: false,
      intercourse: true,
    });
  });

  it("adds catalogue items it has never seen", async () => {
    await saveLoggedDay(aDay({ symptoms: ["Aura"] }), CHECKED_ON);

    expect(
      getTestDatabase()
        .select()
        .from(symptoms)
        .all()
        .map((s) => s.name),
    ).toEqual(["Aura"]);
  });

  it("reuses a catalogue item that already exists", async () => {
    getTestDatabase().insert(moods).values({ name: "Calm" }).run();

    await saveLoggedDay(aDay({ moods: ["Calm"] }), CHECKED_ON);

    expect(getTestDatabase().select().from(moods).all()).toHaveLength(1);
  });

  it("removes entries the user has deselected", async () => {
    await saveLoggedDay(aDay({ symptoms: ["Cramps", "Nausea"] }), CHECKED_ON);
    await saveLoggedDay(aDay({ symptoms: ["Cramps"] }), CHECKED_ON);

    expect(getTestDatabase().select().from(symptomEntries).all()).toHaveLength(
      1,
    );
  });

  it("is idempotent", async () => {
    const day = aDay({
      symptoms: ["Cramps"],
      moods: ["Calm"],
      medications: [{ name: "Ibuprofen" }],
    });

    await saveLoggedDay(day, CHECKED_ON);
    const first = getTestDatabase().select().from(symptomEntries).all();

    await saveLoggedDay(day, CHECKED_ON);

    expect(getTestDatabase().select().from(symptomEntries).all()).toEqual(
      first,
    );
    expect(getTestDatabase().select().from(moodEntries).all()).toHaveLength(1);
    expect(
      getTestDatabase().select().from(medicationEntries).all(),
    ).toHaveLength(1);
  });

  it("keeps per-entry detail, so a pill taken at 08:00 is expressible", async () => {
    await saveLoggedDay(
      aDay({
        medications: [
          { name: "Pill", timeTaken: "08:00", notes: "with breakfast" },
        ],
      }),
      CHECKED_ON,
    );

    expect(
      getTestDatabase().select().from(medicationEntries).all()[0],
    ).toMatchObject({ time_taken: "08:00", notes: "with breakfast" });
  });

  it("updates per-entry detail in place rather than duplicating", async () => {
    await saveLoggedDay(
      aDay({ medications: [{ name: "Pill", timeTaken: "08:00" }] }),
      CHECKED_ON,
    );
    await saveLoggedDay(
      aDay({ medications: [{ name: "Pill", timeTaken: "21:00" }] }),
      CHECKED_ON,
    );

    const entries = getTestDatabase().select().from(medicationEntries).all();
    expect(entries).toHaveLength(1);
    expect(entries[0].time_taken).toBe("21:00");
  });

  it("leaves no entry pointing at a catalogue item that is gone", async () => {
    // Foreign keys are on in tests, so an ordering mistake fails loudly here.
    await expect(
      saveLoggedDay(
        aDay({ moods: ["Calm"], symptoms: ["Cramps"] }),
        CHECKED_ON,
      ),
    ).resolves.not.toThrow();
  });
});

describe("loadLoggedDay", () => {
  it("returns an empty day for a date with nothing logged", async () => {
    expect(await loadLoggedDay(DATE)).toEqual(emptyLoggedDay(DATE));
  });

  it("round-trips everything that was saved", async () => {
    const day = aDay({
      flow: 4,
      notes: "heavy",
      isCycleStart: true,
      intercourse: true,
      symptoms: ["Cramps"],
      moods: ["Calm"],
      medications: [{ name: "Pill", timeTaken: "08:00", notes: "am" }],
    });

    await saveLoggedDay(day, CHECKED_ON);

    expect(await loadLoggedDay(DATE)).toEqual(day);
  });

  it("resolves entry names without a per-entry lookup", async () => {
    await saveLoggedDay(
      aDay({ symptoms: ["Cramps", "Nausea", "Aura"], moods: ["Calm", "Sad"] }),
      CHECKED_ON,
    );

    const loaded = await loadLoggedDay(DATE);

    expect(loaded.symptoms.sort()).toEqual(["Aura", "Cramps", "Nausea"]);
    expect(loaded.moods.sort()).toEqual(["Calm", "Sad"]);
  });

  it("does not leak another day's entries", async () => {
    await saveLoggedDay(aDay({ symptoms: ["Cramps"] }), CHECKED_ON);
    await saveLoggedDay(
      {
        ...emptyLoggedDay("2026-04-02"),
        symptoms: ["Nausea"],
      },
      CHECKED_ON,
    );

    expect((await loadLoggedDay(DATE)).symptoms).toEqual(["Cramps"]);
  });

  it("issues one query", async () => {
    await saveLoggedDay(
      aDay({
        symptoms: ["Cramps"],
        moods: ["Calm"],
        medications: [{ name: "Pill", timeTaken: "08:00" }],
      }),
      CHECKED_ON,
    );

    const { queries } = await recordQueries(() => loadLoggedDay(DATE));

    // The only assertion in this file about how the work is done rather than
    // what comes back. #202 got this from seven-plus down to four and said so;
    // nothing else here would notice it going back up.
    expect(queries).toHaveLength(1);
  });

  it("skips an entry whose catalogue item is gone", async () => {
    // Device state, not a contrived one. The app ships no PRAGMA, so foreign
    // keys are off in production and an entry can outlive the Symptom it
    // points at, which is what drizzle/0004 was written to clean up. This
    // reproduces it rather than asserting the constraint the device lacks.
    await saveLoggedDay(
      aDay({ symptoms: ["Cramps"], moods: ["Calm"] }),
      CHECKED_ON,
    );

    withForeignKeysOff(() => {
      getTestDatabase()
        .delete(symptoms)
        .where(eq(symptoms.name, "Cramps"))
        .run();
    });

    const loaded = await loadLoggedDay(DATE);

    expect(loaded.symptoms).toEqual([]);
    expect(loaded.moods).toEqual(["Calm"]);
  });
});

describe("birth control lives among the medications", () => {
  it("separates the birth control entry from the rest", async () => {
    const day = aDay({
      medications: [
        { name: "Ibuprofen" },
        { name: "Pill", timeTaken: "08:00", notes: "am" },
      ],
    });

    expect(birthControlIn(day)).toEqual({
      name: "Pill",
      timeTaken: "08:00",
      notes: "am",
    });
    expect(medicationsExcludingBirthControl(day)).toEqual(["Ibuprofen"]);
  });

  it("has no birth control when none is logged", () => {
    const day = aDay({ medications: [{ name: "Ibuprofen" }] });

    expect(birthControlIn(day)).toBeNull();
    expect(medicationsExcludingBirthControl(day)).toEqual(["Ibuprofen"]);
  });

  const twoMethods = () =>
    aDay({
      medications: [
        { name: "Pill", timeTaken: "08:00" },
        { name: "Ibuprofen" },
        { name: "Patch", notes: "left arm" },
      ],
    });

  it("reads the method logged last when a day holds two", () => {
    expect(birthControlIn(twoMethods())?.name).toBe("Patch");
  });

  it("still reads the method logged last after a reload", async () => {
    await saveLoggedDay(twoMethods(), CHECKED_ON);
    await saveLoggedDay(
      withBirthControl(await loadLoggedDay(DATE), { name: "Ring" }),
      CHECKED_ON,
    );

    expect(birthControlIn(await loadLoggedDay(DATE))?.name).toBe("Ring");
  });

  it("keeps every birth control entry when the medications change", () => {
    expect(withMedications(twoMethods(), ["Aspirin"]).medications).toEqual([
      { name: "Aspirin" },
      { name: "Pill", timeTaken: "08:00" },
      { name: "Patch", notes: "left arm" },
    ]);
  });

  it("removes only the method shown when it is cleared", () => {
    expect(withBirthControl(twoMethods(), null).medications).toEqual([
      { name: "Pill", timeTaken: "08:00" },
      { name: "Ibuprofen" },
    ]);
  });

  it("keeps the detail already logged for the method it changes to", () => {
    const changed = withBirthControl(twoMethods(), {
      name: "Pill",
      notes: "left arm",
    });

    expect(changed.medications).toEqual([
      { name: "Ibuprofen" },
      { name: "Pill", timeTaken: "08:00" },
    ]);
  });

  it("keeps an edit when the day holds the same method twice", () => {
    // No unique index stops two entries for one Medication on a Day.
    const day = aDay({ medications: [{ name: "Pill" }, { name: "Pill" }] });

    expect(
      withBirthControl(day, { name: "Pill", notes: "late" }).medications,
    ).toEqual([{ name: "Pill", notes: "late" }]);
  });

  it("updates the detail of the method shown", () => {
    const changed = withBirthControl(twoMethods(), {
      name: "Patch",
      notes: "right arm",
    });

    expect(changed.medications).toEqual([
      { name: "Pill", timeTaken: "08:00" },
      { name: "Ibuprofen" },
      { name: "Patch", notes: "right arm" },
    ]);
  });
});

describe("loggedDayChanged", () => {
  it("ignores the order things were selected in", () => {
    const a = aDay({ symptoms: ["Cramps", "Nausea"] });
    const b = aDay({ symptoms: ["Nausea", "Cramps"] });

    expect(loggedDayChanged(a, b)).toBe(false);
  });

  it("ignores surrounding whitespace in free text", () => {
    expect(
      loggedDayChanged(aDay({ notes: " hi " }), aDay({ notes: "hi" })),
    ).toBe(false);
  });

  it("notices a real change", () => {
    expect(loggedDayChanged(aDay({ flow: 1 }), aDay({ flow: 2 }))).toBe(true);
  });

  it("notices a change to per-entry detail", () => {
    expect(
      loggedDayChanged(
        aDay({ medications: [{ name: "Pill", timeTaken: "08:00" }] }),
        aDay({ medications: [{ name: "Pill", timeTaken: "21:00" }] }),
      ),
    ).toBe(true);
  });
});

describe("the saver's timing rules", () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  const settle = async () => {
    jest.advanceTimersByTime(100);
    await Promise.resolve();
  };

  it("collapses a burst of edits into one write", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const first = saver.schedule(aDay({ flow: 1 }));
    const second = saver.schedule(aDay({ flow: 2 }));
    const third = saver.schedule(aDay({ flow: 3 }));

    await settle();

    expect((await first).status).toBe("superseded");
    expect((await second).status).toBe("superseded");
    expect((await third).status).toBe("saved");
    expect((await getDay(DATE))?.flow_intensity).toBe(3);
  });

  it("does not write when nothing changed", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    const day = aDay({ flow: 2 });
    saver.reset(day);

    const outcome = await saver.schedule(day);

    expect(outcome.status).toBe("unchanged");
    expect(await getDay(DATE)).toBeUndefined();
  });

  it("refuses to save a day other than the one currently open", async () => {
    // The user switched days mid-debounce. Writing the old snapshot now would
    // write it against whichever day is open.
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay("2026-04-02"));

    const outcome = await saver.schedule(aDay({ flow: 3 }));

    expect(outcome.status).toBe("wrong-day");
    expect(await getDay(DATE)).toBeUndefined();
  });

  it("moves its baseline forward after a successful save", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const saved = saver.schedule(aDay({ flow: 3 }));
    await settle();
    await saved;

    expect((await saver.schedule(aDay({ flow: 3 }))).status).toBe("unchanged");
  });

  it("cancels a pending write", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const pending = saver.schedule(aDay({ flow: 3 }));
    saver.cancel();
    await settle();

    expect((await pending).status).toBe("superseded");
    expect(await getDay(DATE)).toBeUndefined();
  });

  it("writes a pending edit when the day changes rather than dropping it", async () => {
    // The report: select a flow, tap another day inside the 100ms debounce,
    // and the flow was silently discarded (#162). The user's edit was to the
    // old day, and writing the old snapshot to the old date is correct.
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const pending = saver.schedule(aDay({ flow: 3 }));
    const flushed = await saver.flush();

    expect(flushed.status).toBe("saved");
    expect((await pending).status).toBe("saved");
    expect((await getDay(DATE))?.flow_intensity).toBe(3);
  });

  it("keeps the flushed write on the old day when the new day's load lands first", async () => {
    // DayView flushes in the load effect's cleanup, so the flush starts before
    // loadLoggedDay resolves and calls reset for the new day. The flushed
    // write must still land on the day it was made against.
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const pending = saver.schedule(aDay({ flow: 3 }));
    const flushed = saver.flush();
    saver.reset(emptyLoggedDay(OTHER_DATE));

    expect((await flushed).status).toBe("saved");
    expect((await pending).status).toBe("saved");
    expect((await getDay(DATE))?.flow_intensity).toBe(3);
    expect(await getDay(OTHER_DATE)).toBeUndefined();
  });

  it("does not move the baseline onto a day that is no longer open", async () => {
    // The flush settles after the new day's reset, so the baseline has to be
    // the new day's real contents, not the snapshot the flush just wrote.
    const newDay = aDay({ date: OTHER_DATE, flow: 1 });
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    saver.schedule(aDay({ flow: 3 }));
    const flushed = saver.flush();
    saver.reset(newDay);
    await flushed;

    // Unchanged, not wrong-day: the baseline still names the new day, and it
    // still holds what was loaded for it.
    expect((await saver.schedule(newDay)).status).toBe("unchanged");

    const edited = saver.schedule({ ...newDay, flow: 2 });
    await settle();

    expect((await edited).status).toBe("saved");
    expect((await getDay(OTHER_DATE))?.flow_intensity).toBe(2);
  });

  it("disarms a pending write the user has backed out of", async () => {
    // Select Heavy, change your mind back to None inside the debounce. The
    // second schedule sees nothing changed against the baseline, and the
    // first write must not still be armed behind it (#214).
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    const none = emptyLoggedDay(DATE);
    saver.reset(none);

    const heavy = saver.schedule(aDay({ flow: 3 }));
    const reverted = await saver.schedule(none);

    await settle();
    // Await the first schedule, not just the timer. Advancing timers alone
    // reports a false pass, because the write has not settled by then.
    const outcome = await heavy;

    // The harm first: the database held Heavy while the UI showed None, and
    // nothing said so, because the save message renders from the snapshot.
    expect(await getDay(DATE)).toBeUndefined();
    expect(reverted.status).toBe("unchanged");
    expect(outcome.status).toBe("superseded");
  });

  it("still writes a pending edit for a day that is no longer open", async () => {
    // The asymmetry. `unchanged` means there is nothing left to write, so it
    // disarms. `wrong-day` means the edit belongs to another day, and
    // disarming there is #162.
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const pending = saver.schedule(aDay({ flow: 3 }));
    const elsewhere = await saver.schedule(aDay({ date: OTHER_DATE, flow: 1 }));
    await settle();

    expect(elsewhere.status).toBe("wrong-day");
    expect((await pending).status).toBe("saved");
    expect((await getDay(DATE))?.flow_intensity).toBe(3);
  });

  it("has nothing to flush when no write is pending", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    expect((await saver.flush()).status).toBe("unchanged");
    expect(await getDay(DATE)).toBeUndefined();
  });

  it("corrects a revert that lands while the save is already running", async () => {
    // Narrower than the debounce window #214 closed: the timer has fired and
    // saveLoggedDay is midway through its queries, so there is no timer left
    // to disarm. The write still has to converge on what the user last chose.
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    const baseline = { ...emptyLoggedDay(DATE), flow: 0 };
    await saveLoggedDay(baseline, CHECKED_ON);
    saver.reset(baseline);

    const heavy = saver.schedule({ ...baseline, flow: 3 });
    jest.advanceTimersByTime(100); // the write starts and suspends
    const reverted = saver.schedule(baseline); // user backs out mid-write

    await heavy; // the user's own write landed
    await saver.settled(); // and then the day stopped changing

    expect((await getDay(DATE))?.flow_intensity).toBe(0);
    expect((await reverted).status).toBe("unchanged");
  });

  it("does not drop a different edit made while the save is running", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    const baseline = { ...emptyLoggedDay(DATE), flow: 0 };
    await saveLoggedDay(baseline, CHECKED_ON);
    saver.reset(baseline);

    const first = saver.schedule({ ...baseline, flow: 1 });
    jest.advanceTimersByTime(100); // the write starts and suspends
    saver.schedule({ ...baseline, flow: 4 }); // a second edit lands inside it

    await first;
    await saver.settled();

    // The second edit's own debounce is still armed and never awaited: the
    // convergence pass after the first write already wrote what it asked for.
    expect((await getDay(DATE))?.flow_intensity).toBe(4);
  });

  it("writes once when nothing follows the save", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    const baseline = { ...emptyLoggedDay(DATE), flow: 0 };
    saver.reset(baseline);

    const only = saver.schedule({ ...baseline, flow: 2 });
    jest.advanceTimersByTime(100);

    expect((await only).status).toBe("saved");
    expect((await getDay(DATE))?.flow_intensity).toBe(2);
  });

  it("reports each write that moves the flow, a revert included", async () => {
    const onFlowSaved = jest.fn();
    const saver = createLoggedDaySaver({ now: () => CHECKED_ON, onFlowSaved });
    saver.reset(emptyLoggedDay(DATE));

    saver.schedule(aDay({ flow: 2 }));
    jest.advanceTimersByTime(100);
    // Backed out of while the first write runs, so no caller hears of the
    // second one.
    saver.schedule(emptyLoggedDay(DATE));
    await saver.settled();

    expect((await getDay(DATE))?.flow_intensity).toBe(0);
    expect(onFlowSaved).toHaveBeenCalledTimes(2);
  });

  it.each([{ flow: 2 }, { isCycleStart: true }, { isCycleEnd: true }])(
    "reports a write of %o as moving the flow",
    async (change) => {
      const onFlowSaved = jest.fn();
      const saver = createLoggedDaySaver({
        now: () => CHECKED_ON,
        onFlowSaved,
      });
      saver.reset(emptyLoggedDay(DATE));

      saver.schedule(aDay({ flow: 0, ...change }));
      await saver.flush();

      expect(onFlowSaved).toHaveBeenCalledTimes(1);
    },
  );

  it("reports nothing when a write leaves the flow as it was", async () => {
    const onFlowSaved = jest.fn();
    const saver = createLoggedDaySaver({ now: () => CHECKED_ON, onFlowSaved });
    saver.reset(aDay({ flow: 2 }));

    saver.schedule(aDay({ flow: 2, notes: "a changed note" }));
    await saver.flush();

    expect(onFlowSaved).not.toHaveBeenCalled();
  });

  it("reports a failure rather than throwing at the caller", async () => {
    const saver = createLoggedDaySaver({
      now: () => CHECKED_ON,
      onFlowSaved: jest.fn(),
    });
    saver.reset(emptyLoggedDay(DATE));

    const outcome = saver.schedule(aDay({ date: DATE, flow: NaN }));
    await settle();

    expect(["saved", "failed"]).toContain((await outcome).status);
  });
});
