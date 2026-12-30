import {
  DAYS_IN_WEEK,
  DEFAULT_GESTATION_OFFSET_DAYS,
  FULL_TERM_DAYS,
  CONCEPTION_TO_CURRENT_DAY_OFFSET,
  MAX_DAY_IN_WEEK_INPUT,
  MAX_GESTATION_OFFSET_DAYS,
  MAX_PREGNANCY_WEEK_INPUT,
  MIN_GESTATION_OFFSET_DAYS,
} from "@/constants/Pregnancy";
import { addDays, formatAsISODate } from "@/utils/dates";
import {
  anchorFromSetupAnswer,
  formatWeeksAndDays,
  gestationalAge,
  parseGestationOffset,
  setupDefaultsFromAnchor,
  type SetupAnswer,
} from "@/utils/pregnancyDates";

const day = (iso: string) => {
  const [year, month, date] = iso.split("-").map(Number);
  return new Date(year, month - 1, date);
};

describe("gestationalAge", () => {
  it("counts the pregnancy day from the start date plus the offset", () => {
    const age = gestationalAge("2026-01-01", 14, day("2026-01-08"));

    expect(age.pregnancyDay).toBe(21);
  });

  it("never reports a negative pregnancy day", () => {
    const age = gestationalAge("2026-06-01", 0, day("2026-01-01"));

    expect(age.pregnancyDay).toBe(0);
  });

  it("puts day 0 in week 1", () => {
    const age = gestationalAge("2026-01-01", 0, day("2026-01-01"));

    expect(age.weekNumber).toBe(1);
    expect(age.dayInWeek).toBe(0);
  });

  it("rolls into the next week on the seventh day", () => {
    expect(gestationalAge("2026-01-01", 6, day("2026-01-01")).weekNumber).toBe(
      1,
    );
    expect(gestationalAge("2026-01-01", 6, day("2026-01-01")).dayInWeek).toBe(
      6,
    );
    expect(gestationalAge("2026-01-01", 7, day("2026-01-01")).weekNumber).toBe(
      2,
    );
    expect(gestationalAge("2026-01-01", 7, day("2026-01-01")).dayInWeek).toBe(
      0,
    );
  });

  it("reports weeks past 40 rather than capping", () => {
    // A pregnancy can run past its due date. Capping the week here is what
    // made the clamp in getPregnancyWeekContent unreachable.
    const age = gestationalAge(
      "2026-01-01",
      FULL_TERM_DAYS + 7,
      day("2026-01-01"),
    );

    expect(age.weekNumber).toBe(42);
  });

  it("labels trimesters using the constants accessor", () => {
    expect(
      gestationalAge("2026-01-01", 0, day("2026-01-01")).trimesterLabel,
    ).toBe("1st Trimester");
    expect(
      gestationalAge("2026-01-01", 14 * DAYS_IN_WEEK, day("2026-01-01"))
        .trimesterLabel,
    ).toBe("2nd Trimester");
    expect(
      gestationalAge("2026-01-01", 28 * DAYS_IN_WEEK, day("2026-01-01"))
        .trimesterLabel,
    ).toBe("3rd Trimester");
  });

  it("puts the due date a full term after pregnancy day zero", () => {
    const age = gestationalAge("2026-01-01", 0, day("2026-01-01"));

    expect(formatAsISODate(age.dueDate)).toBe(
      formatAsISODate(new Date(2026, 0, 1 + FULL_TERM_DAYS)),
    );
  });

  it("moves the due date earlier as the offset grows", () => {
    const withoutOffset = gestationalAge("2026-01-01", 0, day("2026-01-01"));
    const withOffset = gestationalAge("2026-01-01", 14, day("2026-01-01"));

    expect(withOffset.dueDate.getTime()).toBeLessThan(
      withoutOffset.dueDate.getTime(),
    );
  });

  it("counts down the days remaining, stopping at zero", () => {
    expect(
      gestationalAge("2026-01-01", 0, day("2026-01-01")).dueDaysRemaining,
    ).toBe(FULL_TERM_DAYS);
    expect(
      gestationalAge("2026-01-01", FULL_TERM_DAYS + 30, day("2026-01-01"))
        .dueDaysRemaining,
    ).toBe(0);
  });

  it("reports progress as a fraction, never past one", () => {
    expect(gestationalAge("2026-01-01", 0, day("2026-01-01")).progress).toBe(0);
    expect(
      gestationalAge("2026-01-01", FULL_TERM_DAYS / 2, day("2026-01-01"))
        .progress,
    ).toBeCloseTo(0.5);
    expect(
      gestationalAge("2026-01-01", FULL_TERM_DAYS + 50, day("2026-01-01"))
        .progress,
    ).toBe(1);
  });

  it("does not read the clock", () => {
    const fixed = gestationalAge("2026-01-01", 14, day("2026-03-01"));

    expect(gestationalAge("2026-01-01", 14, day("2026-03-01"))).toEqual(fixed);
  });
});

describe("anchorFromSetupAnswer", () => {
  const today = day("2026-03-01");

  const answers: [string, SetupAnswer, number][] = [
    // [name, answer, the pregnancy day the user is describing]
    [
      "a due date twelve weeks out",
      { method: "dueDate", dueDate: day("2026-05-24") },
      FULL_TERM_DAYS - 84,
    ],
    [
      "ten weeks and three days",
      { method: "weeksPregnant", weeks: 10, days: 3 },
      73,
    ],
    ["one week", { method: "weeksPregnant", weeks: 1, days: 0 }, 7],
    [
      "a last period fifty days ago",
      { method: "lastPeriod", lastPeriod: day("2026-01-10") },
      50,
    ],
    [
      "a conception date thirty days ago",
      { method: "conceptionDate", conceptionDate: day("2026-01-30") },
      30 + CONCEPTION_TO_CURRENT_DAY_OFFSET,
    ],
  ];

  it.each(answers)(
    "round-trips %s back to the same pregnancy day",
    (_name, answer, expectedPregnancyDay) => {
      const anchor = anchorFromSetupAnswer(answer, today);

      const age = gestationalAge(
        anchor.startDateIso,
        anchor.gestationOffsetDays,
        today,
      );

      expect(age.pregnancyDay).toBe(expectedPregnancyDay);
    },
  );

  it("gives ten weeks and three days the due date of a period 73 days ago", () => {
    // Two answers about one pregnancy. The round trips above and in setup
    // passed while both directions counted weeks from 1 (#429).
    const dueDate = (answer: SetupAnswer) => {
      const anchor = anchorFromSetupAnswer(answer, day("2026-12-30"));
      return formatAsISODate(
        gestationalAge(
          anchor.startDateIso,
          anchor.gestationOffsetDays,
          day("2026-12-30"),
        ).dueDate,
      );
    };

    expect(dueDate({ method: "weeksPregnant", weeks: 10, days: 3 })).toBe(
      "2027-07-25",
    );
    expect(
      dueDate({
        method: "lastPeriod",
        lastPeriod: addDays(day("2026-12-30"), -73),
      }),
    ).toBe("2027-07-25");
  });

  it("anchors a last-period answer on the period itself, needing no offset", () => {
    const anchor = anchorFromSetupAnswer(
      { method: "lastPeriod", lastPeriod: day("2026-01-10") },
      today,
    );

    expect(anchor.startDateIso).toBe("2026-01-10");
    expect(anchor.gestationOffsetDays).toBe(0);
  });

  it("anchors the other answers on today", () => {
    expect(
      anchorFromSetupAnswer(
        { method: "weeksPregnant", weeks: 8, days: 0 },
        today,
      ).startDateIso,
    ).toBe("2026-03-01");
  });

  it("treats zero weeks as day zero", () => {
    const anchor = anchorFromSetupAnswer(
      { method: "weeksPregnant", weeks: 0, days: 0 },
      today,
    );

    expect(
      gestationalAge(anchor.startDateIso, anchor.gestationOffsetDays, today)
        .pregnancyDay,
    ).toBe(0);
  });

  it("clamps a due date already in the past", () => {
    const anchor = anchorFromSetupAnswer(
      { method: "dueDate", dueDate: day("2025-01-01") },
      today,
    );

    const age = gestationalAge(
      anchor.startDateIso,
      anchor.gestationOffsetDays,
      today,
    );

    expect(age.pregnancyDay).toBe(MAX_GESTATION_OFFSET_DAYS);
  });

  it("clamps a due date further out than a whole pregnancy", () => {
    const anchor = anchorFromSetupAnswer(
      { method: "dueDate", dueDate: day("2027-06-01") },
      today,
    );

    expect(
      gestationalAge(anchor.startDateIso, anchor.gestationOffsetDays, today)
        .pregnancyDay,
    ).toBe(0);
  });
});

describe("parseGestationOffset", () => {
  it("takes a stored offset that is in range", () => {
    expect(parseGestationOffset("21")).toBe(21);
    expect(parseGestationOffset("-14")).toBe(-14);
  });

  it("falls back to the default for anything unusable", () => {
    // All three used to reach gestationalAge from the pregnancy info tab,
    // which validated nothing: "" read as 0 and "abc" as NaN.
    expect(parseGestationOffset("")).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset("   ")).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset("abc")).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset("999")).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset("-999")).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset(null)).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
    expect(parseGestationOffset(undefined)).toBe(DEFAULT_GESTATION_OFFSET_DAYS);
  });

  it("keeps the bounds themselves", () => {
    expect(parseGestationOffset(String(MIN_GESTATION_OFFSET_DAYS))).toBe(
      MIN_GESTATION_OFFSET_DAYS,
    );
    expect(parseGestationOffset(String(MAX_GESTATION_OFFSET_DAYS))).toBe(
      MAX_GESTATION_OFFSET_DAYS,
    );
  });
});

describe("setupDefaultsFromAnchor", () => {
  const REFERENCE = new Date(2026, 7, 15);

  it("opens on the unconfigured defaults when nothing is stored", () => {
    const defaults = setupDefaultsFromAnchor(
      {
        startDateIso: null,
        gestationOffsetDays: DEFAULT_GESTATION_OFFSET_DAYS,
      },
      REFERENCE,
    );

    expect(defaults.weeks).toBe(2);
    expect(defaults.days).toBe(0);
    expect(formatAsISODate(defaults.conceptionDate)).toBe("2026-08-15");
  });

  it("derives the four answers from one anchor", () => {
    const anchor = anchorFromSetupAnswer(
      { method: "weeksPregnant", weeks: 10, days: 3 },
      REFERENCE,
    );

    const defaults = setupDefaultsFromAnchor(anchor, REFERENCE);

    expect(defaults.weeks).toBe(10);
    expect(defaults.days).toBe(3);
    // Day zero, the last period and the conception date all follow from it.
    expect(formatAsISODate(defaults.lastPeriod)).toBe("2026-06-03");
    expect(formatAsISODate(defaults.conceptionDate)).toBe("2026-06-17");
    expect(formatAsISODate(defaults.dueDate)).toBe("2027-03-10");
  });

  it("gives back every number of weeks and days setup accepts", () => {
    for (let weeks = 0; weeks <= MAX_PREGNANCY_WEEK_INPUT; weeks++) {
      for (let days = 0; days <= MAX_DAY_IN_WEEK_INPUT; days++) {
        const anchor = anchorFromSetupAnswer(
          { method: "weeksPregnant", weeks, days },
          REFERENCE,
        );

        expect(setupDefaultsFromAnchor(anchor, REFERENCE)).toMatchObject({
          weeks,
          days,
        });
      }
    }
  });

  it("keeps the due date it opened on, up to the most setup accepts", () => {
    // Past the due date the picker cannot offer the date, but the dialog opens
    // on it, and Save takes it as an answer.
    for (let day = 0; day <= MAX_GESTATION_OFFSET_DAYS; day++) {
      const anchor = { startDateIso: "2026-08-15", gestationOffsetDays: day };
      const { dueDate } = setupDefaultsFromAnchor(anchor, REFERENCE);

      expect(
        anchorFromSetupAnswer({ method: "dueDate", dueDate }, REFERENCE),
      ).toEqual(anchor);
    }
  });

  it("opens on the most it accepts once a pregnancy is past that", () => {
    const defaults = setupDefaultsFromAnchor(
      { startDateIso: "2026-08-14", gestationOffsetDays: 300 },
      REFERENCE,
    );

    // 43 weeks and 0 days. Clamping the weeks alone gave 42 weeks and 0 days,
    // a week off where 42 weeks and 6 days is one day off.
    expect(defaults).toMatchObject({
      weeks: MAX_PREGNANCY_WEEK_INPUT,
      days: MAX_DAY_IN_WEEK_INPUT,
    });
  });

  it("opens on weeks it accepts once a pregnancy is past the most", () => {
    // The dialog used to display 42 for this pregnancy and then refuse to save
    // it, because hydration wrote the uncapped weeks, the stepper clamped them
    // and saving validated the raw value.
    const anchor = anchorFromSetupAnswer(
      { method: "weeksPregnant", weeks: 43, days: 0 },
      REFERENCE,
    );

    const shown = setupDefaultsFromAnchor(anchor, REFERENCE);
    expect(shown.weeks).toBe(MAX_PREGNANCY_WEEK_INPUT);

    // What the dialog shows is now what it accepts, so saving is a no-op on
    // the displayed value rather than an error.
    const resaved = anchorFromSetupAnswer(
      { method: "weeksPregnant", weeks: shown.weeks, days: shown.days },
      REFERENCE,
    );
    expect(setupDefaultsFromAnchor(resaved, REFERENCE).weeks).toBe(
      MAX_PREGNANCY_WEEK_INPUT,
    );
  });

  it("reads day zero off gestationalAge rather than re-deriving it", () => {
    const anchor = { startDateIso: "2026-08-15", gestationOffsetDays: 14 };
    const defaults = setupDefaultsFromAnchor(anchor, REFERENCE);
    const age = gestationalAge("2026-08-15", 14, REFERENCE);

    expect(defaults.lastPeriod).toEqual(age.pregnancyDayZero);
    expect(defaults.dueDate).toEqual(age.dueDate);
  });
});

describe("formatWeeksAndDays", () => {
  it.each([
    [73, "10 weeks, 3 days"],
    [70, "10 weeks, 0 days"],
    [8, "1 week, 1 day"],
    [3, "0 weeks, 3 days"],
    [301, "43 weeks, 0 days"],
  ])("says pregnancy day %i as %s", (pregnancyDay, text) => {
    const today = day("2026-03-01");

    expect(
      formatWeeksAndDays(gestationalAge("2026-03-01", pregnancyDay, today)),
    ).toBe(text);
  });
});
