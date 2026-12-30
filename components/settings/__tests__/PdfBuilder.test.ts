import {
  PDFArray,
  PDFDocument,
  PDFRawStream,
  decodePDFRawStream,
} from "pdf-lib";
import { exportPDF } from "@/components/settings/PdfBuilder";
import type { ExportData, ExportDayEntry } from "@/constants/Interfaces";

const written: string[] = [];
const mockPaths = {
  writtenTo: [] as string[],
  deleted: [] as string[],
  shared: [] as string[],
};

jest.mock("expo-file-system/legacy", () => ({
  cacheDirectory: "file:///cache/",
  documentDirectory: "file:///documents/",
  EncodingType: { Base64: "base64" },
  writeAsStringAsync: async (path: string, contents: string) => {
    mockPaths.writtenTo.push(path);
    written.push(contents);
  },
  deleteAsync: async (path: string) => {
    mockPaths.deleted.push(path);
  },
}));
jest.mock("expo-sharing", () => ({
  shareAsync: async (path: string) => {
    mockPaths.shared.push(path);
  },
}));

/** The text drawn on each page of the PDF exportPDF wrote, one line per draw. */
async function pagesOfText(data: ExportData): Promise<string[]> {
  written.length = 0;
  await exportPDF(data);
  const doc = await PDFDocument.load(written[0]);

  return doc.getPages().map((page) => {
    const contents = page.node.Contents();
    const streams =
      contents instanceof PDFArray
        ? contents.asArray().map((ref) => doc.context.lookup(ref))
        : [contents];

    const lines: string[] = [];
    for (const stream of streams) {
      if (!(stream instanceof PDFRawStream)) continue;
      const operators = Buffer.from(decodePDFRawStream(stream).decode());
      // pdf-lib writes standard-font text as a hex string shown with Tj.
      for (const [, hex] of operators
        .toString("latin1")
        .matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) {
        lines.push(Buffer.from(hex, "hex").toString("latin1"));
      }
    }
    return lines.join("\n");
  });
}

const cycleDay: ExportDayEntry = {
  date: "2026-06-01",
  flow_intensity: 3,
  notes: "cramps all day",
  moods: ["Sad"],
  symptoms: ["Cramps"],
  medications: [{ name: "Ibuprofen" }],
  birth_control: [],
};

const data: ExportData = {
  headers: {
    base_header: [],
    moods: [],
    symptoms: [],
    medications: [],
    birth_control: [],
  },
  dailyData: { "2026-06-01": cycleDay },
  pregnancyDays: {
    "2026-09-15": {
      kicks: 14,
      symptoms: ["Heartburn"],
      moods: ["Anxious"],
      notes: "moved after dinner",
    },
  },
  pregnancyAppointments: {
    "2026-10-05": [{ title: "Checkup", type: "OB Visit" }],
  },
};

describe("exportPDF", () => {
  it("puts pregnancy data under its own heading, from a new page", async () => {
    const [cycle, pregnancy, ...rest] = await pagesOfText(data);

    expect(rest).toEqual([]);
    expect(cycle).toContain("cramps all day");
    expect(cycle).not.toContain("Pregnancy");
    expect(pregnancy.split("\n")[0]).toBe("Pregnancy");
    for (const text of [
      "Kicks",
      "Appointments",
      "14",
      "Heartburn",
      "Anxious",
      "moved after dinner",
      "Checkup (OB Visit)",
    ]) {
      expect(pregnancy).toContain(text);
    }
  });

  it("starts on the pregnancy heading when there are no cycle Days", async () => {
    const pages = await pagesOfText({ ...data, dailyData: {} });

    expect(pages).toHaveLength(1);
    expect(pages[0].split("\n")[0]).toBe("Pregnancy");
  });

  it("adds nothing when there is no pregnancy data", async () => {
    const pages = await pagesOfText({
      ...data,
      pregnancyDays: {},
      pregnancyAppointments: {},
    });

    expect(pages).toHaveLength(1);
    expect(pages[0]).not.toContain("Pregnancy");
    expect(pages[0]).not.toContain("Kicks");
  });
});

describe("the Pregnancy Anchor in the PDF", () => {
  const pregnancyAnchor = {
    startDateIso: "2026-06-01",
    gestationOffsetDays: 14,
  };

  /** Formats dates as a phone set to `locale` does, whatever this machine is. */
  const setPhoneLocale = (locale: string) => {
    const format = Date.prototype.toLocaleString;
    return jest
      .spyOn(Date.prototype, "toLocaleString")
      .mockImplementation(function (this: Date, locales, options) {
        return format.call(this, locales ?? locale, options);
      });
  };

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("prints both stored halves and the due date under the heading", async () => {
    setPhoneLocale("en");

    const [, pregnancy] = await pagesOfText({ ...data, pregnancyAnchor });

    expect(pregnancy.split("\n").slice(0, 3)).toEqual([
      "Pregnancy",
      "Start date: June 1, 2026 (14 days pregnant)",
      // 280 days from day zero, May 18.
      "Due date: February 22, 2027",
    ]);
  });

  it("prints its dates in English when the font cannot draw the phone's", async () => {
    const phone = setPhoneLocale("ru");

    const [, pregnancy] = await pagesOfText({ ...data, pregnancyAnchor });

    expect(phone).toHaveBeenCalledWith(undefined, expect.anything());
    expect(pregnancy).toContain("Start date: June 1, 2026");
    expect(pregnancy).toContain("Due date: February 22, 2027");
  });

  it("is enough for the heading when no pregnancy day was logged", async () => {
    setPhoneLocale("en");

    const pages = await pagesOfText({
      ...data,
      pregnancyDays: {},
      pregnancyAppointments: {},
      pregnancyAnchor,
    });

    expect(pages).toHaveLength(2);
    expect(pages[1]).toContain("Start date: June 1, 2026");
  });
});

describe("what a cycle Day carries beyond flow, names and notes", () => {
  const rowOf = async (more: Partial<ExportDayEntry>) => {
    const [page] = await pagesOfText({
      ...data,
      dailyData: { "2026-06-01": { ...cycleDay, ...more } },
    });
    // Cells wrap, and each wrapped line is a draw of its own.
    return page.split("\n").join(" ");
  };

  it("prints the cycle markers with the flow", async () => {
    expect(await rowOf({ is_cycle_start: true, is_cycle_end: true })).toContain(
      "Medium (cycle start) (cycle end) Sad",
    );
  });

  it("prints intercourse ahead of the notes", async () => {
    expect(await rowOf({ intercourse: true })).toContain(
      "Intercourse: yes; cramps all day",
    );
    expect(await rowOf({ intercourse: true, notes: "" })).toMatch(
      /Intercourse: yes(?!;)/,
    );
  });

  it("prints the detail after the name it belongs to", async () => {
    const row = await rowOf({
      moods: ["Sad", "Calm"],
      mood_details: [{ name: "Calm", intensity: 0, notes: "late" }],
      symptom_details: [{ name: "Cramps", notes: "left side" }],
      medications: [{ name: "Ibuprofen", dose: "200 mg" }],
    });

    expect(row).toContain("Sad, Calm (Intensity: 0, Notes: late)");
    expect(row).toContain("Cramps (Notes: left side)");
    expect(row).toContain("Ibuprofen (Dose: 200 mg)");
  });

  it("prints an intensity with no note on its own", async () => {
    expect(
      await rowOf({ mood_details: [{ name: "Sad", intensity: 3 }] }),
    ).toContain("Sad (Intensity: 3) Cramps");
  });

  it("prints a Day without any of it as it was", async () => {
    expect(await rowOf({})).toContain(
      "Medium Sad Cramps Ibuprofen cramps all day",
    );
  });
});

describe("text the PDF's font cannot draw", () => {
  it("is replaced rather than failing the whole export", async () => {
    // Helvetica draws WinAnsi only. One emoji in a note used to make pdf-lib
    // throw, and the user got "Something went wrong" instead of a PDF. The
    // JSON and CSV exports keep the text as written.
    const [cycle, pregnancy] = await pagesOfText({
      ...data,
      dailyData: {
        "2026-06-01": { ...cycleDay, notes: "cramps \u{1F622} all day" },
      },
      pregnancyDays: {
        "2026-09-15": {
          symptoms: [],
          moods: [],
          // A pasted accent can arrive as "e" plus a combining mark.
          notes: "kicked \u{1F495} hard, cafe\u0301",
        },
      },
      pregnancyAppointments: { "2026-10-05": [{ title: "УЗИ" }] },
    });

    expect(cycle).toContain("cramps ? all day");
    expect(pregnancy).toContain("kicked ? hard, café");
    expect(pregnancy).toContain("???");
  });
});

describe("where the PDF is written", () => {
  it("leaves it out of iOS backups and removes the copy an older export left", async () => {
    // It was written to Documents, which iOS backs up, and never removed, so
    // a backup held every Day in plaintext beside a database it cannot read.
    // The cache is not backed up; the CSV and JSON exports already use it.
    mockPaths.writtenTo.length = 0;
    mockPaths.deleted.length = 0;
    mockPaths.shared.length = 0;

    await exportPDF(data);

    expect(mockPaths.writtenTo).toEqual(["file:///cache/ephira.pdf"]);
    expect(mockPaths.shared).toEqual(["file:///cache/ephira.pdf"]);
    expect(mockPaths.deleted).toEqual(["file:///documents/ephira.pdf"]);
  });
});

describe("a flow the app never writes", () => {
  it("prints as blank rather than failing the export", async () => {
    // flowMap has five entries, so a 5 or a -1 gave undefined, which threw
    // before the file was saved: the whole PDF failed for one row.
    const page = (flow_intensity: number) =>
      pagesOfText({
        ...data,
        dailyData: { "2026-06-01": { ...cycleDay, flow_intensity } },
      });

    // The same page as a day with no flow logged, so nothing stands in for it.
    expect(await page(7)).toEqual(await page(0));
  });
});
