import "vitest-canvas-mock";
import { render } from "@testing-library/react";
import {
  defaultHorzScaleBehavior,
  type IHorzScaleBehavior,
  type Time,
} from "lightweight-charts";
import React from "react";
import { describe, expect, it } from "vitest";
import { LineSeries } from "@/series";
import { Chart, CustomChart, OptionsChart, YieldCurveChart } from "./index";

const options = { width: 400, height: 300 };
const series = <LineSeries data={[{ time: 1, value: 10 }]} />;
const ScaleBehavior = defaultHorzScaleBehavior();

describe("Chart accessibility with real Lightweight Charts markup", () => {
  it.each([
    { name: "Chart", chart: <Chart options={options}>{series}</Chart> },
    {
      name: "OptionsChart",
      chart: <OptionsChart options={options}>{series}</OptionsChart>,
    },
    {
      name: "YieldCurveChart",
      chart: <YieldCurveChart options={options}>{series}</YieldCurveChart>,
    },
    {
      name: "CustomChart",
      chart: (
        <CustomChart<Time, IHorzScaleBehavior<Time>>
          options={options}
          horzScaleBehavior={new ScaleBehavior()}
        >
          {series}
        </CustomChart>
      ),
    },
  ])("keeps the $name attribution accessible without a data table", async ({ chart }) => {
    const { container, findByRole, queryByRole } = render(chart);

    const link = await findByRole("link", { name: "Charting by TradingView" });
    expect(link.tabIndex).toBe(0);
    expect(container.querySelector("table")).toHaveAttribute("role", "presentation");
    expect(queryByRole("table")).not.toBeInTheDocument();
  });

  it("leaves a child table accessible even when its parent uses the chart class", () => {
    const { getByRole } = render(
      <Chart options={options}>
        <div className="tv-lightweight-charts">
          <table aria-label="Readings">
            <tbody>
              <tr>
                <td>10</td>
              </tr>
            </tbody>
          </table>
        </div>
        {series}
      </Chart>
    );

    expect(getByRole("table")).toHaveAccessibleName("Readings");
  });
});
