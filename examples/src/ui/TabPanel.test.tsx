import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getTabA11yProps, TabPanel } from "./TabPanel";

describe("TabPanel accessibility", () => {
  it("normalizes whitespace in tab labels so tabs and panels stay linked", () => {
    const a11y = getTabA11yProps("tooltips", "Multiple series");

    expect(a11y.id).toBe("tooltips-tab-multiple-series");
    expect(a11y["aria-controls"]).toBe("tooltips-tabpanel-multiple-series");

    render(
      <TabPanel sampleId="tooltips" tabValue="Multiple series">
        content
      </TabPanel>
    );

    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe(a11y["aria-controls"]);
    expect(panel.getAttribute("aria-labelledby")).toBe(a11y.id);
  });

  it("collapses surrounding and repeated whitespace", () => {
    expect(getTabA11yProps("chart-types", "  Yield   curve  ").id).toBe(
      "chart-types-tab-yield-curve"
    );
  });
});
