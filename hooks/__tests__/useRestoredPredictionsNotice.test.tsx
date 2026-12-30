import { act, renderHook, waitFor } from "@testing-library/react-native";
import { Alert } from "react-native";
import { SettingsKeys } from "@/constants/Settings";
import { insertSetting } from "@/db/operations/settings";
import { useRestoredPredictionsNotice } from "@/hooks/useRestoredPredictionsNotice";
import {
  loadPredictionPreferences,
  predictionsWereRestored,
} from "@/services/predictionAvailability";
import { resetTestDatabase } from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);
jest.mock("@/services/notificationService", () => ({
  NotificationService: {},
}));

const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});

const render = (ready: boolean) =>
  renderHook(
    (props: { ready: boolean }) => useRestoredPredictionsNotice(props.ready),
    {
      initialProps: { ready },
    },
  );

/** Lets a chain of resolved promises and database reads run out. */
const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 0)));

beforeEach(async () => {
  resetTestDatabase();
  alert.mockClear();
});

describe("after an update that turned Predictions back on", () => {
  beforeEach(async () => {
    await insertSetting(SettingsKeys.cyclePredictions, "false");
    await loadPredictionPreferences();
  });

  it("waits for the app to be ready, then says it once", async () => {
    const { rerender } = await render(false);
    await settle();
    expect(alert).not.toHaveBeenCalled();

    for (const ready of [true, false, true]) {
      await rerender({ ready });
      await settle();
    }

    expect(alert).toHaveBeenCalledTimes(1);
  });

  it.each(["OK", "Back"])("is done with once %s dismisses it", async (how) => {
    await render(true);
    await waitFor(() => expect(alert).toHaveBeenCalled());
    const [, , buttons, options] = alert.mock.calls[0];

    if (how === "OK") buttons?.[0].onPress?.();
    else options?.onDismiss?.();

    await waitFor(async () =>
      expect(await predictionsWereRestored()).toBe(false),
    );
  });
});

it("says nothing where nothing was turned back on", async () => {
  await loadPredictionPreferences();

  await render(true);
  await settle();

  expect(alert).not.toHaveBeenCalled();
});
