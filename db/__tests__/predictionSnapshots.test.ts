import {
  generateTestPredictionData,
  getPredictionAccuracy,
  savePredictions,
  checkPredictionAccuracy,
} from "@/db/operations/predictionSnapshots";
import { predictionSnapshots } from "@/db/schema";
import {
  getTestDatabase,
  resetTestDatabase,
} from "@/__tests__/helpers/testDatabase";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

// Local, because savePredictions formats the reference day with
// formatAsISODate. These were UTC instants when this file was written, which
// name the previous day everywhere west of UTC: midnight UTC on the 1st is
// 16:00 on the 28th in Los Angeles, so the assertions below failed for half
// the world while passing in CI.
const MARCH_1 = new Date(2026, 2, 1);
const MARCH_2 = new Date(2026, 2, 2);

const storedSnapshots = () =>
  getTestDatabase()
    .select()
    .from(predictionSnapshots)
    .orderBy(
      predictionSnapshots.prediction_made_date,
      predictionSnapshots.predicted_date,
    )
    .all();

beforeEach(() => {
  resetTestDatabase();
});

describe("checkPredictionAccuracy", () => {
  it("records when the outcome became known, from its caller", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);

    await checkPredictionAccuracy("2026-03-20", true, new Date(2026, 2, 20));

    expect(storedSnapshots()[0].checked_date).toBe("2026-03-20");
  });

  it("does not read the clock", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);

    // A date the machine's clock cannot be on.
    await checkPredictionAccuracy("2026-03-20", false, new Date(1999, 0, 5));

    expect(storedSnapshots()[0].checked_date).toBe("1999-01-05");
  });

  it("dates the check locally", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);

    // Half past eleven at night is tomorrow in UTC west of it.
    await checkPredictionAccuracy(
      "2026-03-20",
      true,
      new Date(2026, 2, 20, 23, 30),
    );

    expect(storedSnapshots()[0].checked_date).toBe("2026-03-20");
  });
});

describe("savePredictions", () => {
  it("stores one row per predicted date", async () => {
    await savePredictions(
      [
        { date: "2026-03-20", confidence: 80 },
        { date: "2026-03-21", confidence: 75 },
      ],
      MARCH_1,
    );

    expect(storedSnapshots()).toHaveLength(2);
  });

  it("is idempotent: saving the same set twice changes nothing", async () => {
    const predictions = [
      { date: "2026-03-20", confidence: 80 },
      { date: "2026-03-21", confidence: 75 },
    ];

    await savePredictions(predictions, MARCH_1);
    const first = storedSnapshots();

    await savePredictions(predictions, MARCH_1);

    expect(storedSnapshots()).toEqual(first);
  });

  it("survives the calendar tapping that caused the defect", async () => {
    const predictions = [{ date: "2026-03-20", confidence: 80 }];

    for (let tap = 0; tap < 25; tap++) {
      await savePredictions(predictions, MARCH_1);
    }

    expect(storedSnapshots()).toHaveLength(1);
  });

  it("updates confidence in place when the same day predicts again", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);
    await savePredictions([{ date: "2026-03-20", confidence: 55 }], MARCH_1);

    const stored = storedSnapshots();

    expect(stored).toHaveLength(1);
    expect(stored[0].confidence).toBe(55);
  });

  it("writes a new generation on a new day, preserving the time series", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);
    await savePredictions([{ date: "2026-03-20", confidence: 90 }], MARCH_2);

    const stored = storedSnapshots();

    expect(stored).toHaveLength(2);
    expect(stored.map((row) => row.prediction_made_date)).toEqual([
      "2026-03-01",
      "2026-03-02",
    ]);
  });

  it("takes the prediction-made date from its caller, not the clock", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);

    expect(storedSnapshots()[0].prediction_made_date).toBe("2026-03-01");
  });

  it("retracts same-day predictions that are no longer forecast", async () => {
    await savePredictions(
      [
        { date: "2026-03-20", confidence: 80 },
        { date: "2026-03-21", confidence: 75 },
      ],
      MARCH_1,
    );

    await savePredictions([{ date: "2026-03-21", confidence: 75 }], MARCH_1);

    expect(storedSnapshots().map((row) => row.predicted_date)).toEqual([
      "2026-03-21",
    ]);
  });

  it("never retracts a prediction whose outcome has already been measured", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);
    await checkPredictionAccuracy("2026-03-20", true, MARCH_1);

    await savePredictions([{ date: "2026-03-25", confidence: 60 }], MARCH_1);

    const stored = storedSnapshots();

    expect(stored.map((row) => row.predicted_date)).toEqual([
      "2026-03-20",
      "2026-03-25",
    ]);
    expect(stored[0].actual_had_flow).toBe(true);
  });

  it("leaves a measured outcome alone when confidence is updated", async () => {
    await savePredictions([{ date: "2026-03-20", confidence: 80 }], MARCH_1);
    await checkPredictionAccuracy("2026-03-20", true, MARCH_1);

    await savePredictions([{ date: "2026-03-20", confidence: 40 }], MARCH_1);

    const [stored] = storedSnapshots();

    expect(stored.confidence).toBe(40);
    expect(stored.actual_had_flow).toBe(true);
  });

  it("keeps the accuracy metric from being skewed by repeated saves", async () => {
    const predictions = [
      { date: "2026-03-20", confidence: 80 },
      { date: "2026-03-21", confidence: 75 },
    ];

    for (let tap = 0; tap < 10; tap++) {
      await savePredictions(predictions, MARCH_1);
    }

    await checkPredictionAccuracy("2026-03-20", true, MARCH_1);
    await checkPredictionAccuracy("2026-03-21", false, MARCH_1);

    expect(await getPredictionAccuracy()).toEqual({
      totalChecked: 2,
      totalCorrect: 1,
      accuracyPercentage: 50,
    });
  });

  it("does nothing when given no predictions", async () => {
    await savePredictions([], MARCH_1);

    expect(storedSnapshots()).toEqual([]);
  });
});

describe("generateTestPredictionData", () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("dates its history by the local day", async () => {
    // Half past midnight in Berlin is still the 14th in UTC.
    jest.useFakeTimers({ now: new Date(2026, 2, 15, 0, 30) });
    jest.spyOn(console, "log").mockImplementation(() => {});

    await generateTestPredictionData();

    // The newest was made ten days ago, about five days ago.
    expect(storedSnapshots().at(-1)).toMatchObject({
      prediction_made_date: "2026-03-05",
      predicted_date: "2026-03-10",
      checked_date: "2026-03-10",
    });
  });
});
