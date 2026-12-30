/**
 * @jest-environment ./__tests__/helpers/timeZoneEnvironment.js
 */
import { act, renderHook } from "@testing-library/react-native";
import { usePregnancySetup } from "@/hooks/usePregnancySetup";
import { useToday } from "@/hooks/useToday";
import { recordAppState, setClock } from "@/__tests__/helpers/appState";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

declare const setTimeZone: (zone: string) => void;

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("keeps the date a week was given on when the zone changes before Save", async () => {
  // Berlin's midnight is still the 3rd in New York.
  resetTestDatabase();
  setTimeZone("Europe/Berlin");
  setClock(new Date("2026-05-04T16:00:00Z"));
  expect(new Date().getHours()).toBe(18);
  const app = recordAppState();
  const onSaved = jest.fn();
  const { result } = await renderHook(() =>
    usePregnancySetup({ today: useToday(), onSaved }),
  );
  await act(async () => {
    result.current.setSetupMethod("weeksPregnant");
    result.current.setWeeksInput("10");
  });

  await app.moveTo("background");
  setTimeZone("America/New_York");
  expect(new Date().getHours()).toBe(12);
  await app.moveTo("active");
  await act(async () => result.current.handleSaveSetup());

  expect(onSaved).toHaveBeenCalledWith("2026-05-04", expect.any(Number));
});
