import "vitest-canvas-mock";
import { render } from "@testing-library/react";
import React, { createRef, useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { Chart } from "@/chart";
import { Pane } from "@/pane";
import { PriceLine, type PriceLineApiRef } from "@/priceLine";
import { TimeScale, type TimeScaleApiRef } from "@/scales";
import { LineSeries, type SeriesApiRef } from "@/series";
import type { UTCTimestamp } from "lightweight-charts";

// Renders a real lightweight-charts instance. Props change in a mount effect, before the parent
// series or pane is ready, so native objects must be created with the latest values.

const chartOptions = { width: 400, height: 300 };

const data = Array.from({ length: 100 }, (_, index) => ({
  time: (1_700_000_000 + index * 60) as UTCTimestamp,
  value: index,
}));

const ChangeOnMount = <T,>({
  initial,
  next,
  children,
}: {
  initial: T;
  next: T;
  children: (value: T) => React.ReactNode;
}) => {
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(next), []);

  return <>{children(value)}</>;
};

describe("Props changed before the parent is ready, with a real chart", () => {
  it("creates a price line with the latest price and options", () => {
    const priceLineRef = createRef<PriceLineApiRef>();

    render(
      <Chart options={chartOptions}>
        <LineSeries data={data}>
          <ChangeOnMount
            initial={{ price: 10, options: { color: "#ff0000" } }}
            next={{ price: 20, options: { color: "#0000ff" } }}
          >
            {props => <PriceLine ref={priceLineRef} {...props} />}
          </ChangeOnMount>
        </LineSeries>
      </Chart>
    );

    expect(priceLineRef.current!.api()!.options()).toMatchObject({
      price: 20,
      color: "#0000ff",
    });
  });

  it("creates a series inside a pane with the latest options and order", () => {
    const seriesRef = createRef<SeriesApiRef<"Line">>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <ChangeOnMount
            initial={{ seriesOrder: 1, options: { color: "#ff0000" } }}
            next={{ seriesOrder: 0, options: { color: "#0000ff" } }}
          >
            {props => <LineSeries ref={seriesRef} data={data} {...props} />}
          </ChangeOnMount>
        </Pane>
      </Chart>
    );

    expect(seriesRef.current!.api()!.options().color).toBe("#0000ff");
    expect(seriesRef.current!.api()!.seriesOrder()).toBe(0);
  });

  it("initializes a time scale inside a pane with the latest options", () => {
    const timeScaleRef = createRef<TimeScaleApiRef>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <ChangeOnMount initial={{ rightOffset: 1 }} next={{ rightOffset: 5 }}>
            {options => <TimeScale ref={timeScaleRef} options={options} />}
          </ChangeOnMount>
        </Pane>
      </Chart>
    );

    expect(timeScaleRef.current!.api()!.options().rightOffset).toBe(5);
  });
});
