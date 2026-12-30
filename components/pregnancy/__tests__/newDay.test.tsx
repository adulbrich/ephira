/**
 * Pregnancy mode reopened on another day than it was left on (#422).
 */
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react-native";
import { Profiler } from "react";
import { PaperProvider } from "react-native-paper";
import PregnancyHome from "@/app/(pregnancy-tabs)/index";
import PregnancyInfo from "@/app/(pregnancy-tabs)/info";
import { loadPregnancyAnchor, savePregnancyAnchor } from "@/db/pregnancyAnchor";
import { gestationalAge } from "@/utils/pregnancyDates";
import { recordAppState, setClock } from "@/__tests__/helpers/appState";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({
  router: { replace: jest.fn() },
  useFocusEffect: (effect: () => void) =>
    jest.requireActual("react").useEffect(effect, [effect]),
}));
// Reanimated needs its native worklets runtime, which Jest does not have.
jest.mock(
  "@/components/animations/FadeInView",
  () => jest.requireActual("react-native").View,
);

const EVENING = new Date(2026, 4, 4, 21, 0);
const LATER_THAT_EVENING = new Date(2026, 4, 4, 22, 30);
const NEXT_MORNING = new Date(2026, 4, 5, 8, 0);

let app: ReturnType<typeof recordAppState>;

beforeEach(async () => {
  resetTestDatabase();
  app = recordAppState();
  setClock(EVENING);
  // Day 69 on the evening of 4 May: the last day of week 10.
  await savePregnancyAnchor({
    startDateIso: "2026-02-24",
    gestationOffsetDays: 0,
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("moves Home on to the new week and day", async () => {
  await render(<PregnancyHome />, { wrapper: PaperProvider });
  expect(await screen.findByText("9 weeks, 6 days")).toBeOnTheScreen();

  await app.leaveUntil(NEXT_MORNING);

  expect(await screen.findByText("10 weeks, 0 days")).toBeOnTheScreen();
});

it("moves Info on to the new week", async () => {
  await render(<PregnancyInfo />, { wrapper: PaperProvider });
  expect(await screen.findByText("Week 10")).toBeOnTheScreen();

  await app.leaveUntil(NEXT_MORNING);

  expect(await screen.findByText("Week 11")).toBeOnTheScreen();
});

it.each([
  ["Home", PregnancyHome, "9 weeks, 6 days"],
  ["Info", PregnancyInfo, "Week 10"],
])("leaves %s alone on a return the same day", async (_, Screen, week) => {
  const onRender = jest.fn();
  await render(
    <Profiler id="screen" onRender={onRender}>
      <Screen />
    </Profiler>,
    { wrapper: PaperProvider },
  );
  await screen.findByText(week);
  await act(async () => {});
  onRender.mockClear();

  await app.leaveUntil(LATER_THAT_EVENING);

  expect(screen.getByText(week)).toBeOnTheScreen();
  expect(onRender).not.toHaveBeenCalled();
});

it("opens setup on the new day's answers, so saving them moves nothing", async () => {
  await render(<PregnancyHome />, { wrapper: PaperProvider });
  await screen.findByText("9 weeks, 6 days");
  const before = await loadPregnancyAnchor();
  await app.leaveUntil(NEXT_MORNING);
  await screen.findByText("10 weeks, 0 days");

  await fireEvent.press(screen.getByText("Edit Pregnancy Start"));
  await fireEvent.press(screen.getByText("I know how far along I am"));
  await fireEvent.press(screen.getByText("Save"));
  expect(await screen.findByText("10 weeks, 0 days")).toBeOnTheScreen();

  const after = await loadPregnancyAnchor();
  const dueDate = (anchor: typeof before) =>
    gestationalAge(
      anchor.startDateIso as string,
      anchor.gestationOffsetDays,
      NEXT_MORNING,
    ).dueDate;
  expect(dueDate(after)).toEqual(dueDate(before));
});

describe("with setup open when the day changes", () => {
  const openSetup = async () => {
    await render(<PregnancyHome />, { wrapper: PaperProvider });
    await screen.findByText("9 weeks, 6 days");
    await fireEvent.press(screen.getByText("Edit Pregnancy Start"));
    await fireEvent.press(screen.getByText("I know how far along I am"));
  };
  /** The steppers' buttons: minus and plus for weeks, then for days. */
  const ADD_WEEK = 1;
  const ADD_DAY = 3;

  it("saves the week it was opened on as that day's", async () => {
    await openSetup();

    await app.leaveUntil(NEXT_MORNING);
    expect(await screen.findByText("10 weeks, 0 days")).toBeOnTheScreen();
    expect(screen.getByText("Set up Pregnancy Progress")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Save"));

    await waitFor(() =>
      expect(screen.queryByText("Set up Pregnancy Progress")).toBeNull(),
    );
    expect(screen.getByText("10 weeks, 0 days")).toBeOnTheScreen();
  });

  // Opened on 9 weeks and 5 days, and raised by one.
  it.each([
    ["days", ADD_DAY, "9 weeks, 6 days"],
    ["weeks", ADD_WEEK, "10 weeks, 5 days"],
  ])(
    "saves %s changed on the new day as the new day's",
    async (_, stepper, saved) => {
      await savePregnancyAnchor({
        startDateIso: "2026-02-25",
        gestationOffsetDays: 0,
      });
      await render(<PregnancyHome />, { wrapper: PaperProvider });
      await screen.findByText("9 weeks, 5 days");
      await fireEvent.press(screen.getByText("Edit Pregnancy Start"));
      await fireEvent.press(screen.getByText("I know how far along I am"));

      await app.leaveUntil(NEXT_MORNING);
      expect(await screen.findByText("9 weeks, 6 days")).toBeOnTheScreen();
      await fireEvent.press(
        within(screen.getByTestId("modal")).getAllByTestId("icon-button")[
          stepper
        ],
      );
      await fireEvent.press(screen.getByText("Save"));

      await waitFor(() =>
        expect(screen.queryByText("Set up Pregnancy Progress")).toBeNull(),
      );
      expect(screen.getByText(saved)).toBeOnTheScreen();
    },
  );

  it("saves the default week as the day's it was accepted on", async () => {
    // Nothing stored, so setup opens by itself. The week it suggests shows only
    // once this method is chosen, here on the new day.
    resetTestDatabase();
    await render(<PregnancyHome />, { wrapper: PaperProvider });
    await screen.findByText("Set up Pregnancy Progress");

    await app.leaveUntil(NEXT_MORNING);
    await fireEvent.press(screen.getByText("I know how far along I am"));
    await fireEvent.press(screen.getByText("Save"));

    expect(await screen.findByText("2 weeks, 0 days")).toBeOnTheScreen();
  });
});
