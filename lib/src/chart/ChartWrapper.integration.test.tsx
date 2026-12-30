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
    const { findByRole, queryByRole } = render(chart);

    await findByRole("link", { name: "Charting by TradingView" });
    expect(queryByRole("table")).not.toBeInTheDocument();
  });

  it("leaves a child table accessible", () => {
    const { getByRole } = render(
      <Chart options={options}>
        <table aria-label="Readings" />
        {series}
      </Chart>
    );

    expect(getByRole("table")).toHaveAccessibleName("Readings");
  });
});
