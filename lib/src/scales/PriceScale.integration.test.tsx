import "vitest-canvas-mock";
import { render } from "@testing-library/react";
import { act, Component, createRef, memo, useState } from "react";
import React from "react";
import { describe, expect, it, vi } from "vitest";
import { Chart } from "@/chart";
import type { ChartApiRef } from "@/chart/types";
import { Pane } from "@/pane";
import { HistogramSeries, LineSeries } from "@/series";
import { PriceScale } from "./PriceScale";
import type { PriceScaleApiRef } from "./types";
import type { IChartApi, Time } from "lightweight-charts";
import type { ReactNode } from "react";

// Renders a real lightweight-charts instance (development build, which throws on unknown
// price scale ids) to cover the upstream lookup that the mocked unit tests cannot reach.

const data = [
  { time: "2025-01-01", value: 100 },
  { time: "2025-01-02", value: 101 },
];
const chartOptions = { width: 400, height: 300 };
const overlayOptions = { scaleMargins: { top: 0.8, bottom: 0 } };

// React has no function component equivalent of an error boundary
class ErrorBoundary extends Component<{ children: ReactNode; fallback: string }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    return this.state.hasError ? this.props.fallback : this.props.children;
  }
}

describe("PriceScale with a real chart", () => {
  it("applies options to an overlay price scale declared inside its series", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();

    render(
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <HistogramSeries data={data} options={{ priceScaleId: "volume" }}>
            <PriceScale id="volume" options={overlayOptions} />
          </HistogramSeries>
        </Pane>
      </Chart>
    );

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("volume", 0).options().scaleMargins).toEqual(
      overlayOptions.scaleMargins
    );
  });

  it("applies options to an overlay price scale in a non-first pane", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();

    render(
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
        </Pane>
        <Pane>
          <HistogramSeries data={data} options={{ priceScaleId: "volume" }} />
          <PriceScale id="volume" options={overlayOptions} />
        </Pane>
      </Chart>
    );

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("volume", 1).options().scaleMargins).toEqual(
      overlayOptions.scaleMargins
    );
  });

  it("applies default price scale options to its own pane only", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();

    render(
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
        </Pane>
        <Pane>
          <LineSeries data={data} />
          <PriceScale id="right" options={{ invertScale: true }} />
        </Pane>
      </Chart>
    );

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("right", 0).options().invertScale).toBe(false);
    expect(chart.priceScale("right", 1).options().invertScale).toBe(true);
  });

  it("keeps applying options after a pane above is removed", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const nextOptions = { scaleMargins: { top: 0.3, bottom: 0.1 } };
    const TwoPanes = ({
      showFirst,
      options,
    }: {
      showFirst: boolean;
      options: object;
    }) => (
      <Chart ref={chartRef} options={chartOptions}>
        {showFirst && (
          <Pane key="first">
            <LineSeries data={data} />
          </Pane>
        )}
        <Pane key="second">
          <LineSeries data={data} />
          <PriceScale id="right" options={options} />
        </Pane>
      </Chart>
    );

    const { rerender } = render(<TwoPanes showFirst options={overlayOptions} />);
    rerender(<TwoPanes showFirst={false} options={overlayOptions} />);
    rerender(<TwoPanes showFirst={false} options={nextOptions} />);

    const chart = chartRef.current!.api()!;
    expect(chart.panes()).toHaveLength(1);
    expect(chart.priceScale("right", 0).options().scaleMargins).toEqual(
      nextOptions.scaleMargins
    );
  });

  it("resolves api() to the current pane after a pane above is removed", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const priceScaleRef = createRef<PriceScaleApiRef>();
    const options = { invertScale: false };
    const TwoPanes = ({ showFirst }: { showFirst: boolean }) => (
      <Chart ref={chartRef} options={chartOptions}>
        {showFirst && (
          <Pane key="first">
            <LineSeries data={data} />
          </Pane>
        )}
        <Pane key="second">
          <LineSeries data={data} />
          <PriceScale ref={priceScaleRef} id="right" options={options} />
        </Pane>
      </Chart>
    );

    const { rerender } = render(<TwoPanes showFirst />);
    rerender(<TwoPanes showFirst={false} />);
    priceScaleRef.current!.api()!.applyOptions({ invertScale: true });

    const chart = chartRef.current!.api()!;
    expect(chart.panes()).toHaveLength(1);
    expect(chart.priceScale("right", 0).options().invertScale).toBe(true);
  });

  it("follows a nested overlay price scale when its id changes", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const Overlay = ({ scaleId }: { scaleId: string }) => (
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <HistogramSeries data={data} options={{ priceScaleId: scaleId }}>
            <PriceScale id={scaleId} options={overlayOptions} />
          </HistogramSeries>
        </Pane>
      </Chart>
    );

    const { rerender } = render(<Overlay scaleId="volume" />);
    rerender(<Overlay scaleId="other" />);

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("other", 0).options().scaleMargins).toEqual(
      overlayOptions.scaleMargins
    );
  });

  it("binds a nested PriceScale mounted while its series switches to that scale", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const Volume = ({ overlay }: { overlay: boolean }) => (
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <HistogramSeries
            data={data}
            options={{ priceScaleId: overlay ? "volume" : "right" }}
          >
            {overlay && <PriceScale id="volume" options={overlayOptions} />}
          </HistogramSeries>
        </Pane>
      </Chart>
    );

    const { rerender } = render(<Volume overlay={false} />);
    rerender(<Volume overlay />);

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("volume", 0).options().scaleMargins).toEqual(
      overlayOptions.scaleMargins
    );
  });

  describe("when the overlay price scale is removed and created again", () => {
    const volumeOptions = { priceScaleId: "volume" };
    const rightOptions = { priceScaleId: "right" };

    type OverlayProps = {
      nested?: boolean;
      inlineChartOptions?: boolean;
      showSeries?: boolean;
      showPriceScale?: boolean;
      seriesKey?: string;
      seriesOptions?: { priceScaleId: string };
      options?: { scaleMargins: { top: number; bottom: number } };
    };

    const renderOverlay = (initialProps: OverlayProps = {}) => {
      const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
      const Overlay = ({
        nested = false,
        inlineChartOptions = false,
        showSeries = true,
        showPriceScale = true,
        seriesKey = "initial",
        seriesOptions = volumeOptions,
        options = overlayOptions,
      }: OverlayProps) => {
        const priceScale = showPriceScale && <PriceScale id="volume" options={options} />;

        return (
          <Chart
            ref={chartRef}
            options={
              inlineChartOptions
                ? {
                    ...chartOptions,
                    overlayPriceScales: { scaleMargins: { top: 0.3, bottom: 0.1 } },
                  }
                : chartOptions
            }
          >
            <Pane>
              <LineSeries data={data} />
              {showSeries && (
                <HistogramSeries key={seriesKey} data={data} options={seriesOptions}>
                  {nested && priceScale}
                </HistogramSeries>
              )}
              {!nested && priceScale}
            </Pane>
          </Chart>
        );
      };
      const { rerender } = render(<Overlay {...initialProps} />);
      // Throws while the price scale does not exist, in every supported lightweight-charts version
      const getPriceScale = () =>
        chartRef.current!.api()!.panes()[0].priceScale("volume");

      return {
        update: (props: OverlayProps) =>
          rerender(<Overlay {...initialProps} {...props} />),
        getPriceScale,
        getMargins: () => getPriceScale().options().scaleMargins,
      };
    };

    describe.each<[string, OverlayProps]>([
      ["next to the series", {}],
      ["inside the series", { nested: true }],
      ["next to the series, with inline Chart options", { inlineChartOptions: true }],
      [
        "inside the series, with inline Chart options",
        { nested: true, inlineChartOptions: true },
      ],
    ])("and PriceScale is %s", (_label, initialProps) => {
      it.each<[string, OverlayProps]>([
        ["is hidden and shown", { showSeries: false }],
        ["moves to another price scale and back", { seriesOptions: rightOptions }],
      ])("keeps the options when the series %s", (_action, props) => {
        const { update, getPriceScale, getMargins } = renderOverlay(initialProps);

        update(props);
        expect(getPriceScale).toThrow("Cannot find price scale");

        update({});
        expect(getMargins()).toEqual(overlayOptions.scaleMargins);
      });

      it("keeps the options when the series key changes", () => {
        const { update, getMargins } = renderOverlay(initialProps);

        update({ seriesKey: "next" });

        expect(getMargins()).toEqual(overlayOptions.scaleMargins);
      });
    });

    it("applies options that changed while the price scale did not exist", () => {
      const nextOptions = { scaleMargins: { top: 0.5, bottom: 0.2 } };
      const { update, getMargins } = renderOverlay();

      update({ showSeries: false });
      update({ showSeries: false, options: nextOptions });
      update({ options: nextOptions });

      expect(getMargins()).toEqual(nextOptions.scaleMargins);
    });

    it("stops applying options after PriceScale unmounts", () => {
      const { update, getMargins } = renderOverlay();

      update({ showPriceScale: false });
      update({ showPriceScale: false, showSeries: false });
      update({ showPriceScale: false });

      expect(getMargins()).not.toEqual(overlayOptions.scaleMargins);
    });
  });

  it("throws on invalid options from PriceScale, not from the series that creates the price scale", () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    // lightweight-charts requires both margins, although its types allow only one
    const invalidOptions = { scaleMargins: { top: 0.8 } };
    const App = ({ showSeries }: { showSeries: boolean }) => (
      <Chart options={chartOptions}>
        <Pane>
          <LineSeries data={data} />
          <ErrorBoundary fallback="series failed">
            {showSeries && (
              <HistogramSeries data={data} options={{ priceScaleId: "volume" }} />
            )}
          </ErrorBoundary>
          <ErrorBoundary fallback="price scale failed">
            <PriceScale id="volume" options={invalidOptions} />
          </ErrorBoundary>
        </Pane>
      </Chart>
    );

    const { container, rerender } = render(<App showSeries={false} />);
    rerender(<App showSeries />);
    consoleError.mockRestore();

    expect(container).toHaveTextContent("price scale failed");
    expect(container).not.toHaveTextContent("series failed");
  });

  it("applies options when a series is added later without rerendering PriceScale", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    let showSeries: (value: boolean) => void;
    const Volume = memo(() => {
      const [isVisible, setIsVisible] = useState(false);
      showSeries = setIsVisible;

      return isVisible ? (
        <HistogramSeries data={data} options={{ priceScaleId: "volume" }} />
      ) : null;
    });
    Volume.displayName = "Volume";

    render(
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <PriceScale id="volume" options={overlayOptions} />
          <LineSeries data={data} />
          <Volume />
        </Pane>
      </Chart>
    );
    act(() => showSeries(true));

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("volume", 0).options().scaleMargins).toEqual(
      overlayOptions.scaleMargins
    );
  });

  // Not wrapped in StrictMode: its extra remount recreates the series and hides this bug.
  it.each([
    ["is recreated with a new key", { seriesKey: "initial" }],
    ["is added", { showSeries: false }],
  ])(
    "does not apply options of the next id to the previous price scale when its series %s in the same update",
    (_action, initialSeries) => {
      const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
      const volumeOptions = { priceScaleId: "volume" };
      const App = ({
        id,
        invertScale,
        seriesKey = "next",
        showSeries = true,
      }: {
        id: string;
        invertScale: boolean;
        seriesKey?: string;
        showSeries?: boolean;
      }) => (
        <Chart ref={chartRef} options={chartOptions}>
          <Pane>
            <LineSeries data={data} />
            {showSeries && (
              <HistogramSeries key={seriesKey} data={data} options={volumeOptions} />
            )}
            <PriceScale id={id} options={{ invertScale }} />
          </Pane>
        </Chart>
      );

      const { rerender } = render(
        <App id="volume" invertScale={false} {...initialSeries} />
      );
      rerender(<App id="right" invertScale />);

      const chart = chartRef.current!.api()!;
      expect(chart.priceScale("right", 0).options().invertScale).toBe(true);
      expect(chart.priceScale("volume", 0).options().invertScale).toBe(false);
    }
  );

  it("keeps its options when Chart options for the same price scale change in the same update", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const App = ({ width }: { width: number }) => (
      <Chart
        ref={chartRef}
        options={{ width, height: 300, rightPriceScale: { invertScale: false } }}
      >
        <Pane>
          <LineSeries data={data} />
          <PriceScale id="right" options={{ invertScale: true }} />
        </Pane>
      </Chart>
    );

    const { rerender } = render(<App width={400} />);
    rerender(<App width={500} />);

    const chart = chartRef.current!.api()!;
    expect(chart.priceScale("right", 0).options().invertScale).toBe(true);
  });

  it("does not reapply options while the price scale stays in use", () => {
    const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
    const imperativeMargins = { top: 0.4, bottom: 0.3 };
    const Overlay = ({ showSecond }: { showSecond: boolean }) => (
      <Chart ref={chartRef} options={chartOptions}>
        <Pane>
          <HistogramSeries data={data} options={{ priceScaleId: "volume" }} />
          {showSecond && <LineSeries data={data} options={{ priceScaleId: "volume" }} />}
          <PriceScale id="volume" options={overlayOptions} />
        </Pane>
      </Chart>
    );

    const { rerender } = render(<Overlay showSecond={false} />);
    const priceScale = chartRef.current!.api()!.priceScale("volume", 0);
    priceScale.applyOptions({ scaleMargins: imperativeMargins });
    rerender(<Overlay showSecond />);
    rerender(<Overlay showSecond={false} />);

    expect(priceScale.options().scaleMargins).toEqual(imperativeMargins);
  });
});
