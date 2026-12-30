/**
 * Setup by weeks and days, from the buttons to Home and back (#429).
 */
import {
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import PregnancyHome from "@/app/(pregnancy-tabs)/index";
import { savePregnancyAnchor } from "@/db/pregnancyAnchor";
import { setClock } from "@/__tests__/helpers/appState";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));
// Reanimated needs its native worklets runtime, which Jest does not have.
jest.mock(
  "@/components/animations/FadeInView",
  () => jest.requireActual("react-native").View,
);

/** The steppers' plus buttons: weeks, then days. */
const ADD_WEEK = 1;
const ADD_DAY = 3;

beforeEach(async () => {
  resetTestDatabase();
  setClock(new Date(2026, 11, 30, 9, 0));
  // 9 weeks and 2 days, one press of each button short of the answer.
  await savePregnancyAnchor({
    startDateIso: "2026-10-26",
    gestationOffsetDays: 0,
  });
});

afterEach(() => {
  jest.useRealTimers();
});

const openSetup = async (...choices: string[]) => {
  await fireEvent.press(screen.getByText("Edit Pregnancy Start"));
  for (const choice of choices) await fireEvent.press(screen.getByText(choice));
  return within(screen.getByTestId("modal"));
};

it.each([
  ["how far along", ["I know how far along I am"]],
  ["an ultrasound", ["I'm not sure", "Ultrasound estimate"]],
])("takes %s as completed weeks and days", async (_, choices) => {
  await render(<PregnancyHome />, { wrapper: PaperProvider });
  await screen.findByText("9 weeks, 2 days");

  const setup = await openSetup(...choices);
  await fireEvent.press(setup.getAllByTestId("icon-button")[ADD_WEEK]);
  await fireEvent.press(setup.getAllByTestId("icon-button")[ADD_DAY]);
  await fireEvent.press(screen.getByText("Save"));

  expect(await screen.findByText("10 weeks, 3 days")).toBeOnTheScreen();
  expect(screen.getByText("Due Date: July 25")).toBeOnTheScreen();
  // Not "until week 40": the ring counts weeks from 1, so it reads "Week 40" a
  // week before this gets to 0.
  expect(screen.getByText("207 days until 40 weeks.")).toBeOnTheScreen();
  // The ring counts weeks from 1.
  expect(screen.getByText("Week 11")).toBeOnTheScreen();

  await fireEvent.press(screen.getByText("Edit Pregnancy Start"));
  const reopened = within(screen.getByTestId("modal"));
  expect(reopened.getByText("10")).toBeOnTheScreen();
  expect(reopened.getByText("3")).toBeOnTheScreen();
});
