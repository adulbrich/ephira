import { eq } from "drizzle-orm";
import {
  createPregnancyDaySaver,
  PREGNANCY_SAVE_DELAY_MS,
  type LoggedPregnancyDay,
} from "@/db/pregnancyDay";
import * as pregnancyDays from "@/db/operations/pregnancyDays";
import { pregnancyDays as pregnancyDaysTable } from "@/db/schema";
import {
  getTestDatabase,
  resetTestDatabase,
} from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

const DATE = "2026-05-04";
const OTHER_DATE = "2026-05-05";
const { getPregnancyDay, upsertPregnancyDay } = pregnancyDays;

const aDay = (
  overrides: Partial<LoggedPregnancyDay> = {},
): LoggedPregnancyDay => ({
  date: DATE,
  kicks: 0,
  symptoms: [],
  moods: [],
  notes: "",
  ...overrides,
});

const storedKicks = async (date = DATE) => (await getPregnancyDay(date))?.kicks;

/** Every write, in order, that has reached the database operation. */
let save: jest.SpiedFunction<typeof upsertPregnancyDay>;
const writtenKicks = () => save.mock.calls.map(([, kicks]) => kicks);

/** Makes the next save wait for the function returned, then save or fail. */
function holdNextSave() {
  let release = (_error?: Error) => {};
  const held = new Promise<void>((resolve, reject) => {
    release = (error) => (error ? reject(error) : resolve());
  });
  save.mockImplementationOnce(async (...day) => {
    await held;
    await upsertPregnancyDay(...day);
  });
  return release;
}

/** Ends the debounce, and lets the promises it starts run. */
const outlastDebounce = () =>
  jest.advanceTimersByTimeAsync(PREGNANCY_SAVE_DELAY_MS);

async function openSaver(date = DATE) {
  const saver = createPregnancyDaySaver();
  await saver.open(date);
  return saver;
}

/** A saver on DATE whose write of one kick runs until released. */
async function saverWithSaveRunning() {
  const saver = await openSaver();
  const release = holdNextSave();
  const running = saver.schedule(aDay({ kicks: 1 }));
  await outlastDebounce();
  expect(writtenKicks()).toEqual([1]);
  return { saver, release, running };
}

beforeEach(() => {
  resetTestDatabase();
  jest.useFakeTimers();
  save = jest.spyOn(pregnancyDays, "upsertPregnancyDay");
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("opening a day", () => {
  it("reads a day with nothing logged as empty, and writes nothing", async () => {
    const saver = createPregnancyDaySaver();

    expect(await saver.open(DATE)).toEqual(aDay());

    saver.close();
    await outlastDebounce();
    expect(await getPregnancyDay(DATE)).toBeUndefined();
  });

  it("reads back what was saved", async () => {
    const day = aDay({
      kicks: 3,
      symptoms: ["Nausea"],
      moods: ["Calm"],
      notes: "first kicks",
    });
    const saver = await openSaver();
    saver.schedule(day);
    saver.close();

    expect(await saver.open(DATE)).toEqual(day);
  });

  it("reads a list it cannot parse as empty", async () => {
    await upsertPregnancyDay(DATE, 2, [], ["Calm"], "");
    getTestDatabase()
      .update(pregnancyDaysTable)
      .set({ symptoms: "[broken" })
      .where(eq(pregnancyDaysTable.date, DATE))
      .run();

    expect(await createPregnancyDaySaver().open(DATE)).toEqual(
      aDay({ kicks: 2, moods: ["Calm"] }),
    );
  });

  it("keeps the day opened last when two opens overlap", async () => {
    const saver = createPregnancyDaySaver();
    const first = saver.open(DATE);
    const second = saver.open(OTHER_DATE);

    expect(await first).toBeNull();
    expect(await second).toEqual(aDay({ date: OTHER_DATE }));
    expect((await saver.schedule(aDay({ kicks: 1 }))).status).toBe("not-open");
  });

  it("takes no edit once closed, even by a load still running", async () => {
    const saver = await openSaver();
    const opening = saver.open(OTHER_DATE);
    saver.close();

    expect(await opening).toBeNull();
    for (const date of [DATE, OTHER_DATE]) {
      const edited = saver.schedule(aDay({ date, kicks: 1 }));
      expect((await edited).status).toBe("not-open");
    }
  });

  it("takes no edit until the day has loaded", async () => {
    // Until then the view holds the previous day's contents under this date.
    const saver = await openSaver();
    const opening = saver.open(OTHER_DATE);

    const early = saver.schedule(aDay({ date: OTHER_DATE, kicks: 7 }));
    const late = saver.schedule(aDay({ kicks: 7 }));

    expect((await early).status).toBe("not-open");
    expect((await late).status).toBe("not-open");
    await opening;
    await outlastDebounce();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("saving a day", () => {
  it("collapses a burst of edits into one write", async () => {
    const saver = await openSaver();

    const first = saver.schedule(aDay({ kicks: 1 }));
    await jest.advanceTimersByTimeAsync(PREGNANCY_SAVE_DELAY_MS - 1);
    const second = saver.schedule(aDay({ kicks: 2 }));
    await jest.advanceTimersByTimeAsync(PREGNANCY_SAVE_DELAY_MS - 1);
    expect(save).not.toHaveBeenCalled();
    await outlastDebounce();

    expect((await first).status).toBe("superseded");
    expect((await second).status).toBe("saved");
    expect(writtenKicks()).toEqual([2]);
  });

  it.each([
    ["kicks", { kicks: 1 }],
    ["symptoms", { symptoms: ["Nausea"] }],
    ["moods", { moods: ["Calm"] }],
    ["notes", { notes: "tired" }],
  ])("saves an edit to %s alone", async (_section, change) => {
    const saver = await openSaver();

    saver.schedule(aDay(change));
    await outlastDebounce();

    expect(await createPregnancyDaySaver().open(DATE)).toEqual(aDay(change));
  });

  it("writes nothing when an edit is undone before it is due", async () => {
    const saver = await openSaver();

    saver.schedule(aDay({ kicks: 1 }));
    const undone = saver.schedule(aDay());
    await outlastDebounce();

    expect((await undone).status).toBe("unchanged");
    expect(await getPregnancyDay(DATE)).toBeUndefined();
  });

  it("compares the next edit with what it saved last", async () => {
    const saver = await openSaver();
    saver.schedule(aDay({ kicks: 1 }));
    await outlastDebounce();

    const undone = saver.schedule(aDay());
    await outlastDebounce();

    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });
});

describe("an edit made while a save is running", () => {
  it("is written after it, never beside it", async () => {
    const { saver, release, running } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    await outlastDebounce();
    expect(writtenKicks()).toEqual([1]);
    release();

    expect((await running).status).toBe("saved");
    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
  });

  it("still rests before it is written when the save ends first", async () => {
    const { saver, release, running } = await saverWithSaveRunning();

    saver.schedule(aDay({ kicks: 2 }));
    release();
    await running;
    expect(writtenKicks()).toEqual([1]);
    await outlastDebounce();

    expect(await storedKicks()).toBe(2);
  });

  it("is written when it puts back what was stored before", async () => {
    const { saver, release } = await saverWithSaveRunning();

    const undone = saver.schedule(aDay());
    await outlastDebounce();
    release();

    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });

  it("is written when it puts that back and the day closes", async () => {
    const { saver, release } = await saverWithSaveRunning();

    const undone = saver.schedule(aDay());
    saver.close();
    release();

    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });

  it("is written to its own day when another opens", async () => {
    const { saver, release } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    await saver.open(OTHER_DATE);
    release();

    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
    expect(await getPregnancyDay(OTHER_DATE)).toBeUndefined();
  });

  it("does not hold up the next day, whose edits are written too", async () => {
    await upsertPregnancyDay(OTHER_DATE, 5, [], [], "");
    save.mockClear();
    const { saver, release } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    expect(await saver.open(OTHER_DATE)).toEqual(
      aDay({ date: OTHER_DATE, kicks: 5 }),
    );
    const next = saver.schedule(aDay({ date: OTHER_DATE, kicks: 6 }));
    await outlastDebounce();
    release();

    expect((await edited).status).toBe("saved");
    expect((await next).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
    expect(await storedKicks(OTHER_DATE)).toBe(6);
  });

  it("lets the next day's edit rest while it is written", async () => {
    const { saver, release } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    await saver.open(OTHER_DATE);
    saver.schedule(aDay({ date: OTHER_DATE, kicks: 6 }));
    release();
    await edited;
    await jest.advanceTimersByTimeAsync(0);

    expect(writtenKicks()).toEqual([1, 2]);
    await outlastDebounce();
    expect(await storedKicks(OTHER_DATE)).toBe(6);
  });

  it("leaves no row for a day whose edit was undone before it closed", async () => {
    const { saver, release, running } = await saverWithSaveRunning();

    await saver.open(OTHER_DATE);
    saver.schedule(aDay({ date: OTHER_DATE, kicks: 6 }));
    const undone = saver.schedule(aDay({ date: OTHER_DATE }));
    saver.close();
    release();
    await running;

    expect((await undone).status).toBe("unchanged");
    expect(await getPregnancyDay(OTHER_DATE)).toBeUndefined();
  });

  it("is written when the view closes", async () => {
    const { saver, release } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    saver.close();
    release();

    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
  });

  it("is refused once the day has closed, though that save ends later", async () => {
    const { saver, release, running } = await saverWithSaveRunning();

    saver.close();
    release();
    await running;

    const late = saver.schedule(aDay({ kicks: 2 }));
    await outlastDebounce();
    expect((await late).status).toBe("not-open");
  });

  it("is what the same day opens on, before that save ends", async () => {
    const { saver, release } = await saverWithSaveRunning();

    saver.schedule(aDay({ kicks: 2 }));
    expect(await saver.open(DATE)).toEqual(aDay({ kicks: 2 }));

    const next = saver.schedule(aDay({ kicks: 3 }));
    await outlastDebounce();
    release();
    expect((await next).status).toBe("saved");
    expect(await storedKicks()).toBe(3);
  });

  it("is compared with that save when it ends while the day loads", async () => {
    const { saver, release } = await saverWithSaveRunning();
    let finishRead = () => {};
    jest
      .spyOn(pregnancyDays, "getPregnancyDay")
      .mockImplementationOnce(async (date) => {
        const row = await getPregnancyDay(date);
        await new Promise<void>((resolve) => {
          finishRead = resolve;
        });
        return row;
      });

    const opening = saver.open(DATE);
    await jest.advanceTimersByTimeAsync(0);
    release();
    await jest.advanceTimersByTimeAsync(0);
    expect(await storedKicks()).toBe(1);
    finishRead();
    expect(await opening).toEqual(aDay({ kicks: 1 }));

    const undone = saver.schedule(aDay());
    await outlastDebounce();
    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });

  it("is compared with that save when its day was reopened and closed", async () => {
    const { saver, release } = await saverWithSaveRunning();
    await saver.open(DATE);

    const undone = saver.schedule(aDay());
    saver.close();
    release();

    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });

  it("is not taken for a day reopened during that save until it loads", async () => {
    // The view still holds the contents of the day it is leaving.
    const { saver, release } = await saverWithSaveRunning();
    await saver.open(OTHER_DATE);

    const opening = saver.open(DATE);
    const early = saver.schedule(aDay({ kicks: 7 }));
    release();
    await jest.advanceTimersByTimeAsync(0);

    expect((await early).status).toBe("not-open");
    expect(await opening).toEqual(aDay({ kicks: 1 }));
    expect(await storedKicks()).toBe(1);
  });

  it("is what its day opens on while queued behind another day's", async () => {
    const { saver, release } = await saverWithSaveRunning();

    await saver.open(OTHER_DATE);
    const queued = saver.schedule(aDay({ date: OTHER_DATE, kicks: 6 }));

    expect(await saver.open(OTHER_DATE)).toEqual(
      aDay({ date: OTHER_DATE, kicks: 6 }),
    );
    release();
    expect((await queued).status).toBe("saved");
    expect(await storedKicks(OTHER_DATE)).toBe(6);
  });

  it("is still written when that save fails", async () => {
    const { saver, release, running } = await saverWithSaveRunning();

    const edited = saver.schedule(aDay({ kicks: 2 }));
    await outlastDebounce();
    release(new Error("disk full"));

    expect((await running).status).toBe("failed");
    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
  });
});

it("reports a failed save once, and saves the same edit when made again", async () => {
  const saver = await openSaver();
  const error = new Error("disk full");
  save.mockRejectedValueOnce(error);

  const failed = saver.schedule(aDay({ kicks: 1 }));
  await outlastDebounce();
  await outlastDebounce();

  expect(await failed).toEqual({ status: "failed", error });
  expect(save).toHaveBeenCalledTimes(1);

  const again = saver.schedule(aDay({ kicks: 1 }));
  await outlastDebounce();

  expect((await again).status).toBe("saved");
  expect(await storedKicks()).toBe(1);
});

describe("two savers", () => {
  it("each keep their own day open", async () => {
    const one = await openSaver();
    const other = await openSaver();
    other.close();

    const edited = one.schedule(aDay({ kicks: 1 }));
    await outlastDebounce();

    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(1);
  });

  it("leave each other alone on different days", async () => {
    const one = await openSaver();
    const other = await openSaver(OTHER_DATE);
    one.schedule(aDay({ kicks: 1 }));
    await outlastDebounce();

    const untouched = other.schedule(aDay({ date: OTHER_DATE }));
    await outlastDebounce();

    expect((await untouched).status).toBe("unchanged");
    expect(await storedKicks()).toBe(1);
    expect(await getPregnancyDay(OTHER_DATE)).toBeUndefined();
  });

  it("write one at a time, and one opens on what the other owes", async () => {
    // The app lock closes the view and unlocking opens another.
    const { saver: one, release } = await saverWithSaveRunning();
    const edited = one.schedule(aDay({ kicks: 2 }));
    one.close();

    const other = createPregnancyDaySaver();
    expect(await other.open(DATE)).toEqual(aDay({ kicks: 2 }));
    expect(writtenKicks()).toEqual([1]);

    release();
    expect((await edited).status).toBe("saved");
    expect(await storedKicks()).toBe(2);
  });

  it("open on an edit of the other's that still rests", async () => {
    const one = await openSaver();
    const edited = one.schedule(aDay({ kicks: 1 }));

    expect(await createPregnancyDaySaver().open(DATE)).toEqual(
      aDay({ kicks: 1 }),
    );
    await outlastDebounce();
    expect((await edited).status).toBe("saved");
  });

  it("write the newest edit last, whichever of them made it", async () => {
    const { saver: one, release } = await saverWithSaveRunning();
    const other = createPregnancyDaySaver();
    await other.open(DATE);

    one.schedule(aDay({ kicks: 2 }));
    other.schedule(aDay({ kicks: 2 }));
    other.close();
    const newest = one.schedule(aDay({ kicks: 3 }));
    await outlastDebounce();
    expect(await createPregnancyDaySaver().open(DATE)).toEqual(
      aDay({ kicks: 3 }),
    );
    release();

    expect((await newest).status).toBe("saved");
    expect(await storedKicks()).toBe(3);
  });

  it("compare an edit with what either of them wrote last", async () => {
    // Both views show one store, so each is handed every edit.
    const one = await openSaver();
    const other = await openSaver();
    save.mockRejectedValueOnce(new Error("disk full"));
    const failed = one.schedule(aDay({ kicks: 1 }));
    const saved = other.schedule(aDay({ kicks: 1 }));
    await outlastDebounce();
    expect((await failed).status).toBe("failed");
    expect((await saved).status).toBe("saved");
    other.close();

    const undone = one.schedule(aDay());
    await outlastDebounce();

    expect((await undone).status).toBe("saved");
    expect(await storedKicks()).toBe(0);
  });
});
