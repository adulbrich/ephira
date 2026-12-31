import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert } from "react-native";
import { PaperProvider } from "react-native-paper";
import TrackingModeSettings from "@/components/settings/TrackingModeSettings";
import { SettingsKeys, TRACKING_MODES } from "@/constants/Settings";
import { getSetting } from "@/db/operations/settings";
import { useTrackingMode } from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({ router: { replace: jest.fn() } }));

/** Taps the switch this screen offers, and Switch in the alert it asks with. */
async function takeOfferedSwitch(label: string) {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await fireEvent.press(screen.getByText(label));
  const buttons = alert.mock.calls[0][2];
  alert.mockRestore();
  buttons?.find(({ text }) => text === "Switch")?.onPress?.();
}

const storedMode = async () =>
  (await getSetting(SettingsKeys.trackingMode))?.value;

beforeEach(() => {
  resetTestDatabase();
  useTrackingMode.setState({ trackingMode: TRACKING_MODES.CYCLE });
});

it("offers the way back after a switch that leaves Settings open", async () => {
  // The walkthrough replayed in pregnancy mode leaves the cycle tabs open, so
  // the switch to cycle tracking lands on a Settings screen already there.
  await render(
    <PaperProvider>
      <TrackingModeSettings />
    </PaperProvider>,
  );
  await fireEvent.press(await screen.findByText("Tracking Mode"));

  await takeOfferedSwitch("Switch to Pregnancy Tracking");
  await screen.findByText("Switch to Cycle Tracking");
  expect(await storedMode()).toBe(TRACKING_MODES.PREGNANCY);

  await takeOfferedSwitch("Switch to Cycle Tracking");
  await screen.findByText("Switch to Pregnancy Tracking");
  await waitFor(async () =>
    expect(await storedMode()).toBe(TRACKING_MODES.CYCLE),
  );
});
