import { act } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";

type ChangeHandler = (state: AppStateStatus) => void;

/**
 * Moves the app between foreground and background. The jest preset's
 * `AppState` accepts listeners and never calls them. Call this before
 * rendering, and undo the spy with `jest.restoreAllMocks()` after each test.
 */
export function recordAppState() {
  const handlers = new Set<ChangeHandler>();
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation((event, handler) => {
      if (event === "change") handlers.add(handler as ChangeHandler);
      return {
        remove: () => handlers.delete(handler as ChangeHandler),
      } as ReturnType<typeof AppState.addEventListener>;
    });

  const moveTo = (state: AppStateStatus) =>
    act(async () => {
      for (const handler of [...handlers]) handler(state);
    });

  return {
    moveTo,
    listenerCount: () => handlers.size,
    /** Leaves the app, and comes back to it at `returnAt`. */
    leaveUntil: async (returnAt: Date) => {
      await moveTo("background");
      jest.setSystemTime(returnAt);
      await moveTo("active");
    },
  };
}

/** Lets the reads a render starts land, however many of them it chains. */
export const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

/**
 * Fakes the clock and leaves the timers real, so promises, `waitFor` and the
 * database run as they do elsewhere. Undo with `jest.useRealTimers()`.
 */
export function setClock(now: Date) {
  jest.useFakeTimers({
    now,
    doNotFake: [
      "hrtime",
      "nextTick",
      "performance",
      "queueMicrotask",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
      "setImmediate",
      "clearImmediate",
      "setInterval",
      "clearInterval",
      "setTimeout",
      "clearTimeout",
    ],
  });
}
