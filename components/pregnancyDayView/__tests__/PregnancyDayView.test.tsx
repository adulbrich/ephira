import { act, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import PregnancyDayView from "@/components/pregnancyDayView/PregnancyDayView";
import { getPregnancyDay } from "@/db/database";
import { invalidateCatalogue } from "@/db/catalogue";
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
