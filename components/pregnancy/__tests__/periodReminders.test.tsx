import { render, waitFor } from "@testing-library/react-native";
import PregnancyTabLayout from "@/app/(pregnancy-tabs)/_layout";
import { refreshPredictions } from "@/services/cyclePredictions";
import { usePredictedCycle } from "@/stores/calendar-storage";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("expo-router", () => ({
  Tabs: Object.assign(() => null, { Screen: () => null }),
}));
jest.mock("@/services/cyclePredictions", () => ({
  refreshPredictions: jest.fn(),
}));

const refresh = jest.mocked(refreshPredictions);

/** The forecast cycle mode left. Settings schedules reminders from it. */
beforeEach(() => {
  refresh.mockReset();
  usePredictedCycle
    .getState()
    .setPredictedCycle([{ date: "2026-10-29", confidence: 90 }]);
});

it("refreshes the forecast on entering pregnancy mode, which clears it", async () => {
  refresh.mockResolvedValue([]);

  await render(<PregnancyTabLayout />);

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).toEqual([]),
  );
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("drops the forecast even when the refresh fails", async () => {
  refresh.mockRejectedValue(new Error("disk I/O error"));
  const logged = jest.spyOn(console, "error").mockImplementation(() => {});

  await render(<PregnancyTabLayout />);

  await waitFor(() =>
    expect(usePredictedCycle.getState().predictedCycle).toEqual([]),
  );
  expect(logged).toHaveBeenCalledWith("Could not refresh the forecast");
  logged.mockRestore();
});
