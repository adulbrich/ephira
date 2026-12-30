import { act, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import PregnancyDayView from "@/components/pregnancyDayView/PregnancyDayView";
import { getPregnancyDay } from "@/db/database";
import * as pregnancyDays from "@/db/operations/pregnancyDays";
import { invalidateCatalogue } from "@/db/catalogue";
import { PREGNANCY_SAVE_DELAY_MS } from "@/db/pregnancyDay";
import { usePregnancySelectedDate } from "@/stores/pregnancy-storage";
import { settle } from "@/__tests__/helpers/appState";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

beforeEach(() => {
  resetTestDatabase();
  invalidateCatalogue();
});

afterEach(() => jest.restoreAllMocks());

/** Holds the next save open until the returned function ends or fails it. */
function holdNextSave() {
  const save = pregnancyDays.upsertPregnancyDay;
  let release = (_error?: Error) => {};
  const held = new Promise<void>((resolve, reject) => {
    release = (error) => (error ? reject(error) : resolve());
  });
  jest
    .spyOn(pregnancyDays, "upsertPregnancyDay")
    .mockImplementationOnce(async (...day) => {
      await held;
      await save(...day);
    });
  return (error?: Error) => act(async () => release(error));
}

/** Waits out the time an edit rests before it is saved. */
const outlastDebounce = () =>
  act(async () => {
    await new Promise((resolve) =>
      setTimeout(resolve, PREGNANCY_SAVE_DELAY_MS + 50),
    );
  });

const setKicks = (kicks: number) =>
  act(async () => usePregnancySelectedDate.getState().setKicks(kicks));

it("saves an edit still waiting when the Selected Date moves on", async () => {
  // The calendar moves it on a return on a new day. Android runs no timer in
  // the background, so an edit made just before leaving waits until then.
  usePregnancySelectedDate.getState().setDate("2026-05-04");
  await render(<PregnancyDayView />, { wrapper: PaperProvider });
  await settle();

  await act(async () => usePregnancySelectedDate.getState().setKicks(3));
  await act(async () =>
    usePregnancySelectedDate.getState().setDate("2026-05-05"),
  );
  await settle();

  expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(3);
  expect(await getPregnancyDay("2026-05-05")).toBeFalsy();
});

it("writes nothing for a day that was only looked at", async () => {
  usePregnancySelectedDate.getState().setDate("2026-05-04");
  await render(<PregnancyDayView />, { wrapper: PaperProvider });
  await settle();

  await act(async () =>
    usePregnancySelectedDate.getState().setDate("2026-05-05"),
  );
  await settle();

  expect(await getPregnancyDay("2026-05-04")).toBeFalsy();
});

it("still saves edits after a second view on the same day has closed", async () => {
  // Replaying the walkthrough and switching modes and back can leave two
  // pregnancy calendars mounted, one under the other.
  usePregnancySelectedDate.getState().setDate("2026-05-04");
  await render(<PregnancyDayView />, { wrapper: PaperProvider });
  await settle();
  const second = await render(<PregnancyDayView />, { wrapper: PaperProvider });
  await settle();
  await second.unmount();

  await setKicks(3);
  await outlastDebounce();

  expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(3);
});

describe("an edit made while an earlier save is still running", () => {
  /** Opens 2026-05-04 and leaves its first save, of one kick, running. */
  async function openWithSaveRunning() {
    usePregnancySelectedDate.getState().setDate("2026-05-04");
    const view = await render(<PregnancyDayView />, { wrapper: PaperProvider });
    await settle();

    const release = holdNextSave();
    await setKicks(1);
    await outlastDebounce();
    expect(pregnancyDays.upsertPregnancyDay).toHaveBeenCalledTimes(1);
    return { release, view };
  }

  it("is saved once that save finishes", async () => {
    const { release } = await openWithSaveRunning();

    await setKicks(2);
    await outlastDebounce();
    await release();
    await settle();

    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(2);
  });

  it("is saved to its own day when the Selected Date moves on", async () => {
    const { release } = await openWithSaveRunning();

    await setKicks(2);
    await act(async () =>
      usePregnancySelectedDate.getState().setDate("2026-05-05"),
    );
    await settle();
    await release();
    await settle();

    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(2);
    expect(await getPregnancyDay("2026-05-05")).toBeFalsy();
    expect(usePregnancySelectedDate.getState().kicks).toBe(0);
  });

  it("does not hold up the next day", async () => {
    const { release } = await openWithSaveRunning();

    await act(async () =>
      usePregnancySelectedDate.getState().setDate("2026-05-05"),
    );
    await settle();
    expect(usePregnancySelectedDate.getState().kicks).toBe(0);
    await setKicks(9);
    await outlastDebounce();
    await release();
    await settle();

    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(1);
    expect((await getPregnancyDay("2026-05-05"))?.kicks).toBe(9);
    expect(usePregnancySelectedDate.getState().kicks).toBe(9);
  });

  it("is saved when the view closes", async () => {
    const { release, view } = await openWithSaveRunning();

    await setKicks(2);
    await view.unmount();
    await release();
    await settle();

    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(2);
  });

  it("is there when the view opens again before that save finishes", async () => {
    // The app lock closes the view and unlocking opens it on the same day.
    const { release, view } = await openWithSaveRunning();

    await setKicks(2);
    await view.unmount();
    await render(<PregnancyDayView />, { wrapper: PaperProvider });
    await settle();
    expect(usePregnancySelectedDate.getState().kicks).toBe(2);

    await setKicks(3);
    await outlastDebounce();
    await release();
    await settle();

    expect(usePregnancySelectedDate.getState().kicks).toBe(3);
    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(3);
  });

  it("is saved by the view that opened again when that save fails", async () => {
    const { release, view } = await openWithSaveRunning();

    await view.unmount();
    await render(<PregnancyDayView />, { wrapper: PaperProvider });
    await settle();
    await release(new Error("disk full"));
    await outlastDebounce();

    expect(usePregnancySelectedDate.getState().kicks).toBe(1);
    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(1);
  });

  it("is there when its day is picked again before that save finishes", async () => {
    await pregnancyDays.upsertPregnancyDay("2026-05-05", 50, [], [], "");
    const { release } = await openWithSaveRunning();

    await setKicks(2);
    for (const date of ["2026-05-05", "2026-05-04"]) {
      await act(async () => usePregnancySelectedDate.getState().setDate(date));
      await settle();
    }
    expect(usePregnancySelectedDate.getState().kicks).toBe(2);
    await outlastDebounce();
    await release();
    await settle();

    expect((await getPregnancyDay("2026-05-04"))?.kicks).toBe(2);
    expect((await getPregnancyDay("2026-05-05"))?.kicks).toBe(50);
  });
});
