import { fireEvent, render, screen } from "@testing-library/react-native";
import { PaperProvider } from "react-native-paper";
import ExportData from "@/components/settings/ExportData";

jest.mock("@/db/operations/setup", () =>
  jest.requireActual("@/__tests__/helpers/testDatabase"),
);

describe("Export Data", () => {
  it.each(["CSV", "PDF", "JSON"])(
    "says under %s that intercourse and pregnancy data go into the file",
    async (format) => {
      // An export made in cycle mode carries pregnancy data too, which cycle
      // mode never shows, and every export carries intercourse. The user picks
      // where the file goes, so the modal says what is in it before they do.
      await render(
        <PaperProvider>
          <ExportData />
        </PaperProvider>,
      );
      await fireEvent.press(screen.getByText("Export Data"));
      await fireEvent.press(screen.getByText(format));

      expect(
        screen.getByText(
          /also includes any intercourse you logged and any pregnancy start or due date, days and appointments, whichever tracking mode is on\.$/,
        ),
      ).toBeTruthy();
    },
  );
});
