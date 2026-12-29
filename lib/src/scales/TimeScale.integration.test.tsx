import "vitest-canvas-mock";
import { act, render, waitFor } from "@testing-library/react";
import React, { createRef, Fragment, StrictMode } from "react";
import { describe, expect, it } from "vitest";
import { Chart, type ChartApiRef } from "@/chart";
import { Pane } from "@/pane";
import { LineSeries } from "@/series";
import { TimeScale } from "./TimeScale";
import type { TimeScaleProps } from "./types";
import type { IChartApi, Time, UTCTimestamp } from "lightweight-charts";

// Renders a real lightweight-charts instance. jsdom has no layout, so a chart without an explicit
// size has zero width, like a chart inside a `display: none` container.

const visibleChartOptions = { width: 600, height: 300 };

const data = Array.from({ length: 100 }, (_, index) => ({
  time: (1_700_000_000 + index * 60) as UTCTimestamp,
  value: index,
}));

const timeRange = (from: number, to: number) => ({
  from: data[from].time,
  to: data[to].time,
});

const nextFrame = () =>
  act(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));

const setup = () => {
  const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
  const chart = () => chartRef.current!.api()!;

  return {
    chartRef,
    timeScale: () => chart().timeScale(),
    show: () =>
      act(() => chart().resize(visibleChartOptions.width, visibleChartOptions.height)),
  };
};

describe("TimeScale ranges with a real chart", () => {
  describe.each<{ prop: string; range: (from: number, to: number) => TimeScaleProps }>([
    {
      prop: "visibleRange",
      range: (from, to) => ({ visibleRange: timeRange(from, to) }),
    },
    {
      prop: "visibleLogicalRange",
      range: (from, to) => ({ visibleLogicalRange: { from, to } }),
    },
  ])("$prop", ({ range }) => {
    it.each([
      { name: "without a pane", Wrapper: Fragment },
      { name: "inside a pane", Wrapper: Pane },
    ])("is applied when a hidden chart is shown, $name", async ({ Wrapper }) => {
      const { chartRef, timeScale, show } = setup();

      render(
        <StrictMode>
          <Chart ref={chartRef}>
            <Wrapper>
              <LineSeries data={data} />
              <TimeScale {...range(10, 50)} />
            </Wrapper>
          </Chart>
        </StrictMode>
      );
      await nextFrame();
      expect(timeScale().getVisibleRange()).toBeNull();

      show();

      await waitFor(() =>
        expect(timeScale().getVisibleRange()).toEqual(timeRange(10, 50))
      );
    });

    it("applies the latest value when it changes while the chart is hidden", async () => {
      const { chartRef, timeScale, show } = setup();
      const renderChart = (props: TimeScaleProps) => (
        <Chart ref={chartRef}>
          <LineSeries data={data} />
          <TimeScale {...props} />
        </Chart>
      );

      const { rerender } = render(renderChart(range(10, 50)));
      await nextFrame();
      rerender(renderChart(range(20, 40)));
      show();

      await waitFor(() =>
        expect(timeScale().getVisibleRange()).toEqual(timeRange(20, 40))
      );
    });

    it("drops the pending value when the prop or the component is removed", async () => {
      const removed = setup();
      const unmounted = setup();
      const untouched = setup();
      const renderCharts = (isPending: boolean) => (
        <>
          <Chart ref={removed.chartRef}>
            <LineSeries data={data} />
            <TimeScale {...(isPending ? range(10, 50) : {})} />
          </Chart>
          <Chart ref={unmounted.chartRef}>
            <LineSeries data={data} />
            {isPending && <TimeScale {...range(10, 50)} />}
          </Chart>
          <Chart ref={untouched.chartRef}>
            <LineSeries data={data} />
          </Chart>
        </>
      );

      const { rerender } = render(renderCharts(true));
      rerender(renderCharts(false));
      [removed, unmounted, untouched].forEach(({ show }) => show());
      await nextFrame();
      await nextFrame();

      const defaultRange = untouched.timeScale().getVisibleLogicalRange();
      expect(defaultRange).not.toBeNull();
      expect(removed.timeScale().getVisibleLogicalRange()).toEqual(defaultRange);
      expect(unmounted.timeScale().getVisibleLogicalRange()).toEqual(defaultRange);
    });

    it("is applied once and does not override later scrolling", async () => {
      const { chartRef, timeScale, show } = setup();

      render(
        <Chart ref={chartRef}>
          <LineSeries data={data} />
          <TimeScale {...range(10, 50)} />
        </Chart>
      );
      show();
      await waitFor(() =>
        expect(timeScale().getVisibleRange()).toEqual(timeRange(10, 50))
      );

      timeScale().setVisibleLogicalRange({ from: 60, to: 80 });
      await nextFrame();
      await nextFrame();

      await waitFor(() =>
        expect(timeScale().getVisibleRange()).toEqual(timeRange(60, 80))
      );
    });

    it("is applied when data arrives, after every series has received it", async () => {
      const { chartRef, timeScale } = setup();
      const renderChart = (isLoaded: boolean) => (
        <Chart ref={chartRef} options={visibleChartOptions}>
          <TimeScale {...range(10, 50)} />
          <LineSeries data={isLoaded ? data.slice(30) : []} />
          <LineSeries data={isLoaded ? data : []} />
        </Chart>
      );

      const { rerender } = render(renderChart(false));
      await nextFrame();
      rerender(renderChart(true));

      await waitFor(() =>
        expect(timeScale().getVisibleRange()).toEqual(timeRange(10, 50))
      );
    });
  });
});
