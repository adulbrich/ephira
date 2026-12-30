import { render, screen } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import { withTiming } from "react-native-reanimated";
import FlowChart from "@/components/FlowChart";
import { flowRing } from "@/services/flowRing";
import { useData } from "@/stores/calendar-storage";
import { recordAppState, setClock, settle } from "@/__tests__/helpers/appState";

jest.mock("@/db/operations/setup", () => ({
  getDatabase: jest.fn(),
  getDrizzleDatabase: jest.fn(),
}));
jest.mock("expo-router", () => ({
  useFocusEffect: (effect: () => void) =>
    jest.requireActual("react").useEffect(effect, [effect]),
}));
jest.mock("react-native-reanimated", () => {
  const { View } = jest.requireActual("react-native");
  return {
    __esModule: true,
    default: { createAnimatedComponent: () => View },
    Easing: { inOut: () => undefined, cubic: undefined },
    useAnimatedProps: () => ({}),
    useSharedValue: (value: number) =>
      jest.requireActual("react").useRef({ value }).current,
    withTiming: jest.fn((value: number) => value),
    runOnJS: (run: () => void) => run,
  };
});

const EVENING = new Date(2026, 4, 4, 21, 0);
const NEXT_MORNING = new Date(2026, 4, 5, 8, 0);

/** Where the marker was last sent, as an angle on the ring. */
const markerAngle = () => {
  const target = jest.mocked(withTiming).mock.lastCall?.[0];
  return typeof target === "number" ? target % 360 : undefined;
};
/** The ring is drawn text, which `getByText` does not see. */
const drawn = () => JSON.stringify(screen.toJSON());

let app: ReturnType<typeof recordAppState>;

beforeEach(() => {
  useData.getState().setData([]);
  jest.mocked(withTiming).mockClear();
  app = recordAppState();
  setClock(EVENING);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("shows the new day and sends the marker to it (#422)", async () => {
  await render(<FlowChart />, { wrapper: PaperProvider });
  await settle();
  expect(drawn()).toContain("May 4,");
  expect(markerAngle()).toBeCloseTo(flowRing([], EVENING).markerAngle);

  await app.leaveUntil(NEXT_MORNING);
  await settle();

  expect(drawn()).toContain("May 5,");
  expect(markerAngle()).toBeCloseTo(flowRing([], NEXT_MORNING).markerAngle);
});

it("does not replay the marker on a return the same day", async () => {
  await render(<FlowChart />, { wrapper: PaperProvider });
  await settle();
  jest.mocked(withTiming).mockClear();

  await app.leaveUntil(new Date(2026, 4, 4, 22, 30));
  await settle();

  expect(withTiming).not.toHaveBeenCalled();
});

it("does not move a marker that is gone", async () => {
  const { unmount } = await render(<FlowChart />, { wrapper: PaperProvider });
  await unmount();
  jest.mocked(withTiming).mockClear();

  await settle();

  expect(withTiming).not.toHaveBeenCalled();
});
