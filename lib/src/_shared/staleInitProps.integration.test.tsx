import "vitest-canvas-mock";
import { render, waitFor } from "@testing-library/react";
import {
  customSeriesDefaultOptions,
  type CustomData,
  type ICustomSeriesPaneView,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import React, { createRef, useEffect, useState } from "react";
import { describe, expect, it } from "vitest";
import { Chart } from "@/chart";
import { Pane } from "@/pane";
import { PriceLine, type PriceLineApiRef } from "@/priceLine";
import { TimeScale, type TimeScaleApiRef } from "@/scales";
import { CustomSeries, LineSeries, type SeriesApiRef } from "@/series";

// Renders a real lightweight-charts instance. Props change in a mount effect, before the parent
// series or pane is ready, so native objects must be created with the latest values.

const chartOptions = { width: 400, height: 300 };

const data = Array.from({ length: 100 }, (_, index) => ({
  time: (1_700_000_000 + index * 60) as UTCTimestamp,
  value: index,
}));

const visibleRange = { from: data[10].time, to: data[50].time };

const customSeriesPlugin: ICustomSeriesPaneView<Time, CustomData<Time>> = {
  renderer: () => ({ draw: () => {} }),
  update: () => {},
  priceValueBuilder: () => [0],
  isWhitespace: (_item): _item is CustomData<Time> => false,
  defaultOptions: () => customSeriesDefaultOptions,
};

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

  it("creates a custom series inside a pane with the latest options", () => {
    const seriesRef = createRef<SeriesApiRef<"Custom">>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <ChangeOnMount initial={{ color: "#ff0000" }} next={{ color: "#0000ff" }}>
            {options => (
              <CustomSeries
                ref={seriesRef}
                plugin={customSeriesPlugin}
                data={data}
                options={options}
              />
            )}
          </ChangeOnMount>
        </Pane>
      </Chart>
    );

    expect(seriesRef.current!.api()!.options().color).toBe("#0000ff");
  });

  it("applies a visible range set before the pane is ready", async () => {
    const timeScaleRef = createRef<TimeScaleApiRef>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <ChangeOnMount initial={undefined} next={visibleRange}>
            {range => <TimeScale ref={timeScaleRef} visibleRange={range} />}
          </ChangeOnMount>
        </Pane>
      </Chart>
    );

    // the chart applies the range on its next frame
    await waitFor(() =>
      expect(timeScaleRef.current!.api()!.getVisibleRange()).toEqual(visibleRange)
    );
  });

  it("renders when a visible range is set on a time scale before the series", () => {
    const timeScaleRef = createRef<TimeScaleApiRef>();
    const seriesRef = createRef<SeriesApiRef<"Line">>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <ChangeOnMount initial={undefined} next={visibleRange}>
            {range => <TimeScale ref={timeScaleRef} visibleRange={range} />}
          </ChangeOnMount>
          <LineSeries ref={seriesRef} data={data} />
        </Pane>
      </Chart>
    );

    expect(timeScaleRef.current!.api()).not.toBeNull();
    expect(seriesRef.current!.api()!.data()).toHaveLength(data.length);
  });

  it("renders when a visible range is set and the series has no data", () => {
    const timeScaleRef = createRef<TimeScaleApiRef>();

    render(
      <Chart options={chartOptions}>
        <Pane>
          <LineSeries data={[]} />
          <ChangeOnMount initial={undefined} next={visibleRange}>
            {range => <TimeScale ref={timeScaleRef} visibleRange={range} />}
          </ChangeOnMount>
        </Pane>
      </Chart>
    );

    expect(timeScaleRef.current!.api()!.getVisibleRange()).toBeNull();
  });
});
