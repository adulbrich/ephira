import { act, render } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import CycleScreen from "@/app/(tabs)/cycle";
import HomeScreen from "@/app/(tabs)/index";
import { refreshPredictions } from "@/services/cyclePredictions";
import { usePredictedCycle } from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

jest.mock("@/services/cyclePredictions", () => ({
  refreshPredictions: jest.fn(),
}));

// The flow ring needs a navigator, the fade needs Reanimated's native side and
// the tour needs its provider. None has a part in the forecast.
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

const FORECAST = [{ date: "2999-01-20", confidence: 90 }];

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  resetTestDatabase();
  usePredictedCycle.setState({ predictedCycle: FORECAST });
  jest
    .mocked(refreshPredictions)
    .mockReset()
    .mockRejectedValue(new Error("disk I/O error"));
});

afterEach(() => {
  jest.restoreAllMocks();
});

it.each([
  ["Home", HomeScreen],
  ["Cycle", CycleScreen],
])("%s keeps the last forecast when a refresh fails", async (_, Screen) => {
  await render(
    <PaperProvider>
      <Screen />
    </PaperProvider>,
  );
  await act(async () => {});

  expect(console.error).toHaveBeenCalledWith("Could not refresh the forecast");
  expect(usePredictedCycle.getState().predictedCycle).toEqual(FORECAST);
});
