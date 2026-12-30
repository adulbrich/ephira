import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import CalendarFilterDialog from "@/components/calendar/CalendarFilterDialog";
import { invalidateCatalogue } from "@/db/catalogue";
import { loadFlowDays } from "@/db/flowDays";
import { insertDay } from "@/db/operations/days";
import { PREDICTION_FILTER } from "@/db/selectedFilters";
import {
  useCalendarFilters,
  useData,
  usePredictionChoice,
} from "@/stores/calendar-storage";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

beforeEach(() => {
  resetTestDatabase();
  invalidateCatalogue();
  usePredictionChoice.getState().setPredictionChoice(true);
  useCalendarFilters.getState().setSelectedFilters(["Flow", PREDICTION_FILTER]);
});

it("keeps a selected Cycle Prediction switch on screen while it is turned off with too few cycles", async () => {
  await render(<CalendarFilterDialog visible setVisible={() => {}} />, {
    wrapper: PaperProvider,
  });
  // The chip and the switch's row.
  expect(await screen.findAllByText(PREDICTION_FILTER)).toHaveLength(2);

  // Flow, Cycle Start/End, Cycle Prediction.
  await fireEvent(screen.getAllByRole("switch")[2], "valueChange", false);

  // The chip goes; the switch stays, so it can be turned back on.
  expect(screen.getAllByText(PREDICTION_FILTER)).toHaveLength(1);
});

it("offers the Cycle Prediction switch once a saved Day completes the second Cycle", async () => {
  useCalendarFilters.getState().setSelectedFilters(["Flow"]);
  await render(<CalendarFilterDialog visible setVisible={() => {}} />, {
    wrapper: PaperProvider,
  });
  await screen.findAllByText("Flow");
  expect(screen.queryByText(PREDICTION_FILTER)).toBeNull();

  for (const date of [
    "2026-01-01",
    "2026-01-02",
    "2026-01-03",
    "2026-01-29",
    "2026-01-30",
    "2026-01-31",
  ]) {
    await insertDay(date, 3, new Date(2026, 2, 15));
  }
  await act(async () => {
    useData.getState().setData(await loadFlowDays());
  });

  expect(await screen.findByText(PREDICTION_FILTER)).toBeTruthy();
});
