import {
  getTestDatabase,
  resetTestDatabase,
} from "@/__tests__/helpers/testDatabase";
import { getAllDataAsJson } from "@/db/database";
import { getDay, insertDay } from "@/db/operations/days";
import { getMood, insertMood } from "@/db/operations/moods";
import { insertMoodEntry } from "@/db/operations/moodEntries";
import { getSymptom, insertSymptom } from "@/db/operations/symptoms";
import { insertSymptomEntry } from "@/db/operations/symptomEntries";
import { getMedication, insertMedication } from "@/db/operations/medications";
import { insertMedicationEntry } from "@/db/operations/medicationEntries";
import { upsertPregnancyDay } from "@/db/operations/pregnancyDays";
import { insertPregnancyAppointment } from "@/db/operations/pregnancyAppointments";
import { insertSetting } from "@/db/operations/settings";
import { savePregnancyAnchor } from "@/db/pregnancyAnchor";
import { SettingsKeys } from "@/constants/Settings";
import { moodEntries, pregnancyDays, symptomEntries } from "@/db/schema";
import { toCsv, toJson } from "@/services/exportRows";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

const checkedOn = new Date("2026-08-03T12:00:00Z");

/** The id of a row the seed just wrote. */
async function idOf(row: Promise<{ id: number } | undefined>) {
  const found = await row;
  if (!found) throw new Error("the seed did not write that row");
  return found.id;
}

async function exported() {
  const data = await getAllDataAsJson();
  if (!data) throw new Error("getAllDataAsJson read nothing");
  return data;
}

async function seedCycleDays() {
  await insertMood("Happy", true);
  await insertMood("Calm", true);
  await insertSymptom("Cramps", true);
  await insertMedication("Ibuprofen", true);
  await insertMedication("Pill", true, "birth control");

  await insertDay("2026-08-01", 3, checkedOn, 'said "ok", then left');
  await insertDay("2026-08-02", 0, checkedOn);
  await insertDay("2026-07-30", 1, checkedOn);

  const aug1 = await idOf(getDay("2026-08-01"));
  const aug2 = await idOf(getDay("2026-08-02"));
  await insertMoodEntry(aug1, await idOf(getMood("Happy")));
  await insertSymptomEntry(aug1, await idOf(getSymptom("Cramps")));
  await insertMedicationEntry(
    aug1,
    await idOf(getMedication("Ibuprofen")),
    "08:00",
  );
  await insertMoodEntry(aug2, await idOf(getMood("Calm")));
  await insertMedicationEntry(
    aug2,
    await idOf(getMedication("Pill")),
    "21:00",
    "with food",
  );
}

async function seedPregnancy() {
  // 2026-08-01 is also a cycle Day; the rest are pregnancy only.
  await upsertPregnancyDay(
    "2026-08-01",
    12,
    ["Nausea", "Back pain"],
    ["Happy"],
    "first kicks",
  );
  await upsertPregnancyDay("2026-09-10", 0, [], ["Calm"]);
  await upsertPregnancyDay("2026-09-15", null, undefined, undefined, "tired");

  // Out of date order, and two on one date, to pin the order they come out in.
  await insertPregnancyAppointment("2026-09-20", "Checkup", "OB Visit");
  await insertPregnancyAppointment(
    "2026-09-10",
    "Anatomy scan",
    "Ultrasound",
    "20 weeks",
  );
  await insertPregnancyAppointment("2026-09-10", "Blood draw", "Lab Work");
}

// The cycle Days as main wrote them before pregnancy data joined the export,
// captured from that code. Every key is here in the order it was written.
const cycleDaysJson = {
  "2026-07-30": {
    date: "2026-07-30",
    flow_intensity: 1,
    notes: "",
    moods: [],
    symptoms: [],
    medications: [],
    birth_control: [],
  },
  "2026-08-01": {
    date: "2026-08-01",
    flow_intensity: 3,
    notes: 'said "ok", then left',
    moods: ["Happy"],
    symptoms: ["Cramps"],
    medications: [{ name: "Ibuprofen", time_taken: "08:00" }],
    birth_control: [],
  },
  "2026-08-02": {
    date: "2026-08-02",
    flow_intensity: 0,
    notes: "",
    moods: ["Calm"],
    symptoms: [],
    medications: [],
    birth_control: [{ name: "Pill", time_taken: "21:00", notes: "with food" }],
  },
};

const cycleCsvHeader =
  "Date,Flow Intensity,Notes,symptom.Cramps,mood.Happy,mood.Calm,medication.Ibuprofen,birth_control.Pill,birth_control.Pill.notes";

const cycleCsvRows = [
  '2026-07-30,1,"",,,,,,',
  '2026-08-01,3,"said ""ok"", then left",x,x,,x,,',
  '2026-08-02,0,"",,,x,,x,"Time: 21:00, Notes: with food"',
];

beforeEach(() => {
  resetTestDatabase();
});

describe("a cycle-only export", () => {
  // Pinned to the bytes main wrote, so that whatever reads an export from a
  // phone without pregnancy data sees no change at all.
  beforeEach(seedCycleDays);

  it("writes the JSON it always has", async () => {
    const data = await exported();

    expect(toJson(data)).toBe(JSON.stringify(cycleDaysJson, null, 2));
  });

  it("writes the CSV it always has", async () => {
    const data = await exported();

    expect(toCsv(data)).toBe([cycleCsvHeader, ...cycleCsvRows].join("\n"));
  });
});

describe("an export from a phone with pregnancy data", () => {
  beforeEach(async () => {
    await seedCycleDays();
    await seedPregnancy();
  });

  it("reads every pregnancy day and appointment", async () => {
    const data = await exported();

    expect(data.pregnancyDays).toEqual({
      "2026-08-01": {
        kicks: 12,
        symptoms: ["Nausea", "Back pain"],
        moods: ["Happy"],
        notes: "first kicks",
      },
      "2026-09-10": { kicks: 0, symptoms: [], moods: ["Calm"] },
      "2026-09-15": { symptoms: [], moods: [], notes: "tired" },
    });
    expect(data.pregnancyAppointments).toEqual({
      "2026-09-10": [
        { title: "Anatomy scan", type: "Ultrasound", notes: "20 weeks" },
        { title: "Blood draw", type: "Lab Work" },
      ],
      "2026-09-20": [{ title: "Checkup", type: "OB Visit" }],
    });
  });

  it("carries all of it in the JSON, under the date it belongs to", async () => {
    const data = await exported();

    expect(toJson(data)).toBe(
      JSON.stringify(
        {
          "2026-07-30": cycleDaysJson["2026-07-30"],
          "2026-08-01": {
            ...cycleDaysJson["2026-08-01"],
            pregnancy: {
              kicks: 12,
              symptoms: ["Nausea", "Back pain"],
              moods: ["Happy"],
              notes: "first kicks",
            },
          },
          "2026-08-02": cycleDaysJson["2026-08-02"],
          // A date with no cycle Day carries no cycle fields: a flow of 0
          // here would claim a cycle Day the database does not hold.
          "2026-09-10": {
            date: "2026-09-10",
            pregnancy: { kicks: 0, symptoms: [], moods: ["Calm"] },
            appointments: [
              { title: "Anatomy scan", type: "Ultrasound", notes: "20 weeks" },
              { title: "Blood draw", type: "Lab Work" },
            ],
          },
          "2026-09-15": {
            date: "2026-09-15",
            pregnancy: { symptoms: [], moods: [], notes: "tired" },
          },
          "2026-09-20": {
            date: "2026-09-20",
            appointments: [{ title: "Checkup", type: "OB Visit" }],
          },
        },
        null,
        2,
      ),
    );
  });

  it("carries all of it in the CSV, in columns after the cycle's", async () => {
    const data = await exported();
    const noCycleDay = ",,,,,,,,"; // flow, notes and six Catalogue columns
    const noPregnancyDay = ",,,,,,"; // kicks, four Catalogue columns, notes

    expect(toCsv(data).split("\n")).toEqual([
      `${cycleCsvHeader},pregnancy.kicks,pregnancy.symptom.Nausea,pregnancy.symptom.Back pain,pregnancy.mood.Happy,pregnancy.mood.Calm,pregnancy.notes,appointments`,
      `${cycleCsvRows[0]}${noPregnancyDay},`,
      `${cycleCsvRows[1]},12,x,x,x,,"first kicks",`,
      `${cycleCsvRows[2]}${noPregnancyDay},`,
      `2026-09-10${noCycleDay},0,,,,x,"","Anatomy scan (Ultrasound): 20 weeks; Blood draw (Lab Work)"`,
      `2026-09-15${noCycleDay},,,,,,"tired",`,
      `2026-09-20${noCycleDay}${noPregnancyDay},"Checkup (OB Visit)"`,
    ]);
  });

  it("gives every CSV row as many fields as the header", async () => {
    const rows = toCsv(await exported()).split("\n");
    // Quoted fields are dropped first, so the commas left are separators.
    const fields = (row: string) => row.replace(/"[^"]*"/g, "").split(",");

    for (const row of rows) {
      expect(fields(row)).toHaveLength(fields(rows[0]).length);
    }
  });
});

describe("a pregnancy day whose stored list cannot be read", () => {
  it("exports what it can rather than failing the export", async () => {
    // The day view writes these columns with JSON.stringify, so nothing the
    // app writes is unreadable. A row that is anyway must not cost the user
    // every other row in the export.
    getTestDatabase()
      .insert(pregnancyDays)
      .values([
        { date: "2026-10-01", kicks: 3, symptoms: "[broken", moods: '{"a":1}' },
        { date: "2026-10-02", symptoms: '["Nausea", 3, null]', notes: "ok" },
      ])
      .run();

    const data = await getAllDataAsJson();

    expect(data?.pregnancyDays).toEqual({
      "2026-10-01": { kicks: 3, symptoms: [], moods: [] },
      "2026-10-02": { symptoms: ["Nausea"], moods: [], notes: "ok" },
    });
  });
});

describe("an export from a phone with a Pregnancy Anchor", () => {
  const anchor = { startDateIso: "2026-08-15", gestationOffsetDays: 40 };
  const anchorJson = { start_date: "2026-08-15", gestation_offset_days: 40 };

  it("files it in the JSON under its start date, so every key stays a date", async () => {
    await seedCycleDays();
    await savePregnancyAnchor(anchor);

    expect(toJson(await exported())).toBe(
      JSON.stringify(
        {
          ...cycleDaysJson,
          "2026-08-15": { date: "2026-08-15", pregnancy_anchor: anchorJson },
        },
        null,
        2,
      ),
    );
  });

  it("adds it to whatever else that date holds", async () => {
    await insertDay("2026-08-15", 1, checkedOn);
    await upsertPregnancyDay("2026-08-15", 2);
    await savePregnancyAnchor(anchor);

    expect(JSON.parse(toJson(await exported()))).toEqual({
      "2026-08-15": {
        ...cycleDaysJson["2026-07-30"],
        date: "2026-08-15",
        pregnancy: { kicks: 2, symptoms: [], moods: [] },
        pregnancy_anchor: anchorJson,
      },
    });
  });

  it("gives it two CSV columns, filled on that date alone", async () => {
    await seedCycleDays();
    await savePregnancyAnchor(anchor);

    expect(toCsv(await exported()).split("\n")).toEqual([
      `${cycleCsvHeader},pregnancy_anchor.start_date,pregnancy_anchor.gestation_offset_days`,
      ...cycleCsvRows.map((row) => `${row},,`),
      "2026-08-15,,,,,,,,,2026-08-15,40",
    ]);
  });

  it("writes an offset of 0, which is what a last period answer stores", async () => {
    await savePregnancyAnchor({ ...anchor, gestationOffsetDays: 0 });
    const data = await exported();

    expect(JSON.parse(toJson(data))["2026-08-15"].pregnancy_anchor).toEqual({
      start_date: "2026-08-15",
      gestation_offset_days: 0,
    });
    expect(toCsv(data)).toMatch(/,2026-08-15,0$/);
  });

  it("writes the offset the app reads when the stored one is unusable", async () => {
    // Every screen counts from the default there, so a raw "abc" would restore
    // a different pregnancy from the one the user was shown.
    await insertSetting(SettingsKeys.pregnancyStartDate, "2026-08-15");
    await insertSetting(SettingsKeys.pregnancyGestationOffsetDays, "abc");

    expect((await exported()).pregnancyAnchor).toEqual({
      startDateIso: "2026-08-15",
      gestationOffsetDays: 14,
    });
  });

  it("writes nothing for an offset with no start date", async () => {
    await seedCycleDays();
    await insertSetting(SettingsKeys.pregnancyStartDate, "");
    await insertSetting(SettingsKeys.pregnancyGestationOffsetDays, "40");

    expect(toJson(await exported())).toBe(
      JSON.stringify(cycleDaysJson, null, 2),
    );
  });
});

describe("an export from a phone with cycle markers, intercourse and entry detail", () => {
  beforeEach(async () => {
    await insertMood("Happy", true);
    await insertMood("Calm", true);
    await insertSymptom("Cramps", true);
    await insertMedication("Ibuprofen", true, "medication", "200 mg");
    await insertMedication("Pill", true, "birth control", "35 mcg");

    await insertDay("2026-08-01", 3, checkedOn, "", true, false, true);
    await insertDay("2026-08-02", 1, checkedOn, "", false, true, false);
    await insertDay("2026-08-03", 1, checkedOn, "", false, false, false);

    const aug1 = await idOf(getDay("2026-08-01"));
    const aug2 = await idOf(getDay("2026-08-02"));
    const happy = await idOf(getMood("Happy"));
    await insertMoodEntry(aug1, happy, 3, 'said "ok", then left');
    await insertMoodEntry(aug1, await idOf(getMood("Calm")));
    await insertMoodEntry(aug2, happy);
    await insertSymptomEntry(
      aug1,
      await idOf(getSymptom("Cramps")),
      undefined,
      "=HYPERLINK(1)",
    );
    await insertMedicationEntry(aug1, await idOf(getMedication("Ibuprofen")));
    await insertMedicationEntry(
      aug1,
      await idOf(getMedication("Pill")),
      "21:00",
      "with food",
    );
  });

  it("carries all of it in the JSON, and no key on a Day without it", async () => {
    expect(toJson(await exported())).toBe(
      JSON.stringify(
        {
          "2026-08-01": {
            date: "2026-08-01",
            flow_intensity: 3,
            notes: "",
            // Still names alone, as every file so far has them.
            moods: ["Happy", "Calm"],
            symptoms: ["Cramps"],
            medications: [{ name: "Ibuprofen", dose: "200 mg" }],
            birth_control: [
              {
                name: "Pill",
                time_taken: "21:00",
                notes: "with food",
                dose: "35 mcg",
              },
            ],
            is_cycle_start: true,
            intercourse: true,
            mood_details: [
              { name: "Happy", intensity: 3, notes: 'said "ok", then left' },
            ],
            symptom_details: [{ name: "Cramps", notes: "=HYPERLINK(1)" }],
          },
          "2026-08-02": {
            date: "2026-08-02",
            flow_intensity: 1,
            notes: "",
            moods: ["Happy"],
            symptoms: [],
            medications: [],
            birth_control: [],
            is_cycle_end: true,
          },
          "2026-08-03": {
            date: "2026-08-03",
            flow_intensity: 1,
            notes: "",
            moods: [],
            symptoms: [],
            medications: [],
            birth_control: [],
          },
        },
        null,
        2,
      ),
    );
  });

  it("carries all of it in the CSV, with a column only for what is there", async () => {
    // No mood.Calm.intensity or symptom.Cramps.intensity: nothing recorded one.
    expect(toCsv(await exported()).split("\n")).toEqual([
      "Date,Flow Intensity,Notes,Cycle Start,Cycle End,Intercourse,symptom.Cramps,symptom.Cramps.notes,mood.Happy,mood.Happy.intensity,mood.Happy.notes,mood.Calm,medication.Ibuprofen,medication.Ibuprofen.dose,birth_control.Pill,birth_control.Pill.notes",
      `2026-08-01,3,"",x,,x,x,"'=HYPERLINK(1)",x,3,"said ""ok"", then left",x,x,"200 mg",x,"Time: 21:00, Dose: 35 mcg, Notes: with food"`,
      '2026-08-02,1,"",,x,,,,x,,,,,,,',
      '2026-08-03,1,"",,,,,,,,,,,,,',
    ]);
  });
});

describe("detail on one of two rows for the same mood", () => {
  it("is not lost to the row without any", async () => {
    // mood_entries has no unique index, so nothing in the schema rules it out.
    await insertMood("Happy", true);
    await insertDay("2026-08-01", 1, checkedOn);
    const day_id = await idOf(getDay("2026-08-01"));
    const mood_id = await idOf(getMood("Happy"));
    getTestDatabase()
      .insert(moodEntries)
      .values([
        { day_id, mood_id },
        { day_id, mood_id, intensity: 0 },
      ])
      .run();

    const data = await exported();
    const day = data.dailyData["2026-08-01"];

    expect(day.moods).toEqual(["Happy"]);
    expect(day.mood_details).toEqual([{ name: "Happy", intensity: 0 }]);
    expect(toCsv(data)).toBe(
      'Date,Flow Intensity,Notes,mood.Happy,mood.Happy.intensity\n2026-08-01,1,"",x,0',
    );
  });
});

describe("detail that says nothing the export can use", () => {
  it("adds no key for a dose or a note stored as an empty string", async () => {
    await insertMood("Happy", true);
    await insertMedication("Ibuprofen", true, "medication", "");
    await insertMedication("Pill", true, "birth control", "");
    await insertDay("2026-08-01", 1, checkedOn);
    const day = await idOf(getDay("2026-08-01"));
    await insertMoodEntry(day, await idOf(getMood("Happy")), undefined, "");
    await insertMedicationEntry(day, await idOf(getMedication("Ibuprofen")));
    await insertMedicationEntry(day, await idOf(getMedication("Pill")));

    expect(JSON.parse(toJson(await exported()))["2026-08-01"]).toEqual({
      date: "2026-08-01",
      flow_intensity: 1,
      notes: "",
      moods: ["Happy"],
      symptoms: [],
      medications: [{ name: "Ibuprofen" }],
      birth_control: [{ name: "Pill" }],
    });
  });

  it("leaves out an Entry whose Catalogue item is gone, as its name is", async () => {
    // Foreign keys are off on device, so a phone can hold such a row.
    await insertDay("2026-08-01", 1, checkedOn);
    const day_id = await idOf(getDay("2026-08-01"));
    const db = getTestDatabase();
    db.run("PRAGMA foreign_keys = OFF");
    try {
      db.insert(moodEntries)
        .values({ day_id, mood_id: 99, intensity: 3 })
        .run();
      db.insert(symptomEntries)
        .values({ day_id, symptom_id: 99, notes: "gone" })
        .run();
    } finally {
      db.run("PRAGMA foreign_keys = ON");
    }

    const day = (await exported()).dailyData["2026-08-01"];

    expect(day.mood_details).toBeUndefined();
    expect(day.symptom_details).toBeUndefined();
  });
});
