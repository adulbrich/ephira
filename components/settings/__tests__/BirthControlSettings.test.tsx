import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import HomeScreen from "@/app/(tabs)/index";
import BirthControlSettings from "@/components/settings/BirthControlSettings";
import { SettingsKeys } from "@/constants/Settings";
import { loadLoggedDay } from "@/db/loggedDay";
import { insertMedication } from "@/db/operations/medications";
import { getSetting, updateSetting } from "@/db/operations/settings";
import { useDatabaseChangeNotifier } from "@/stores/calendar-storage";
import { formatAsISODate } from "@/utils/dates";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

jest.mock("@/services/notificationService", () => ({
  NotificationService: {
    scheduleAllPredictionNotifications: jest.fn(),
    clearAllPredictionNotifications: jest.fn(),
  },
}));

// The flow ring needs a navigator, the fade needs Reanimated's native side and
// the tour needs its provider. None has a part in birth control.
jest.mock("@/components/FlowChart", () => () => null);
jest.mock(
  "@/components/animations/FadeInView",
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children,
);
jest.mock("@/assets/src/tour/TourAnchor", () => ({
  TourAnchor: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));

/**
 * Both screens at once, as the tab navigator keeps them: Home stays mounted
 * while the user is in Settings, so it hears of a change or shows the old one.
 */
async function renderHomeAndSettings() {
  await render(
    <PaperProvider>
      <HomeScreen />
      <BirthControlSettings />
    </PaperProvider>,
  );
  await fireEvent.press(await screen.findByText(/^Birth Control \(/));
}

async function choose(type: string, saved = type) {
  await fireEvent.press(screen.getByText(type));
  await waitFor(async () =>
    expect((await getSetting(SettingsKeys.activeBirthControlType))?.value).toBe(
      saved,
    ),
  );
  await act(async () => {});
}

const loggedToday = async () =>
  (await loadLoggedDay(formatAsISODate(new Date()))).medications.map(
    (medication) => medication.name,
  );

beforeEach(() => {
  resetTestDatabase();
  useDatabaseChangeNotifier.setState({ databaseChange: "" });
});

it("shows a method on Home as soon as it is selected, switched or cleared", async () => {
  // Issue #406: Home kept the old method until the app restarted.
  await renderHomeAndSettings();
  expect(screen.getByText("Set up Birth Control")).toBeTruthy();

  await choose("Pill");
  expect(screen.getByText("Quick Birth Control")).toBeTruthy();

  await choose("IUD");
  expect(screen.getByText("On IUD")).toBeTruthy();

  await choose("IUD", "");
  expect(screen.getByText("Set up Birth Control")).toBeTruthy();
});

it("logs the new method from Home after a switch", async () => {
  await insertMedication("Pill", true, "birth control");
  await insertMedication("Patch", true, "birth control");
  await updateSetting(SettingsKeys.activeBirthControlType, "Pill");
  await renderHomeAndSettings();

  await choose("Patch");
  await fireEvent.press(screen.getByText("Quick Birth Control"));

  await waitFor(async () => expect(await loggedToday()).toEqual(["Patch"]));
});
