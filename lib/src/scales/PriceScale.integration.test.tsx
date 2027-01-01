import "vitest-canvas-mock";
import { render } from "@testing-library/react";
import { LineSeries as NativeLineSeries } from "lightweight-charts";
import { createRef } from "react";
import React from "react";
import { describe, expect, it } from "vitest";
import { Chart } from "@/chart";
import type { ChartApiRef } from "@/chart/types";
import { Pane } from "@/pane";
import { HistogramSeries, LineSeries } from "@/series";
import { PriceScale } from "./PriceScale";
import type { PriceScaleApiRef } from "./types";
import type { IChartApi, Time } from "lightweight-charts";

// Renders a real lightweight-charts instance (development build, which throws on unknown
// price scale ids) to cover the upstream lookup that the mocked unit tests cannot reach.

const data = [
  { time: "2025-01-01", value: 100 },
  { time: "2025-01-02", value: 101 },
];
const chartOptions = { width: 400, height: 300 };
const overlayOptions = { scaleMargins: { top: 0.8, bottom: 0 } };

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

  describe("overlay price scale that is removed and created again", () => {
    const nextOptions = { scaleMargins: { top: 0.3, bottom: 0.1 } };

    type OverlayProps = {
      show?: boolean;
      seriesKey?: string;
      scaleId?: string;
      nested?: boolean;
      getOptions?: () => typeof overlayOptions;
    };

    const setup = (initialProps: OverlayProps) => {
      const chartRef = createRef<ChartApiRef<Time, IChartApi>>();
      const Overlay = ({
        show = true,
        seriesKey = "first",
        scaleId = "volume",
        nested = false,
        getOptions = () => overlayOptions,
      }: OverlayProps) => {
        const priceScale = <PriceScale id="volume" options={getOptions()} />;

        return (
          <Chart ref={chartRef} options={chartOptions}>
            <Pane>
              <LineSeries data={data} />
              {show && (
                <HistogramSeries
                  key={seriesKey}
                  data={data}
                  options={{ priceScaleId: scaleId }}
                >
                  {nested && priceScale}
                </HistogramSeries>
              )}
              {!nested && priceScale}
            </Pane>
          </Chart>
        );
      };
      const { rerender } = render(<Overlay {...initialProps} />);
      const getMargins = () =>
        chartRef.current!.api()!.priceScale("volume", 0).options().scaleMargins;

      expect(getMargins()).toEqual(overlayOptions.scaleMargins);

      return {
        chartRef,
        getMargins,
        update: (props: OverlayProps) => {
          rerender(<Overlay {...initialProps} {...props} />);
        },
      };
    };

    const inlineOptions = () => ({ scaleMargins: { top: 0.8, bottom: 0 } });

    it.each<[string, OverlayProps, OverlayProps]>([
      ["a sibling series is hidden and shown", {}, { show: false }],
      [
        "a sibling series is hidden and shown with inline options",
        { getOptions: inlineOptions },
        { show: false },
      ],
      ["a parent series is hidden and shown", { nested: true }, { show: false }],
      ["a sibling series moves to another scale and back", {}, { scaleId: "right" }],
      [
        "a parent series moves to another scale and back",
        { nested: true },
        { scaleId: "right" },
      ],
      [
        "a parent series moves to another scale and back with inline options",
        { nested: true, getOptions: inlineOptions },
        { scaleId: "right" },
      ],
    ])("keeps the options when %s", (_label, initialProps, awayProps) => {
      const { getMargins, update } = setup(initialProps);

      update(awayProps);
      update({});

      expect(getMargins()).toEqual(overlayOptions.scaleMargins);
    });

    it.each([false, true])(
      "keeps the options when the series key changes (nested: %s)",
      nested => {
        const { getMargins, update } = setup({ nested });

        update({ seriesKey: "second" });

        expect(getMargins()).toEqual(overlayOptions.scaleMargins);
      }
    );

    it("applies the latest options that changed while the scale did not exist", () => {
      const { getMargins, update } = setup({});

      update({ show: false });
      update({ show: false, getOptions: () => nextOptions });
      update({ getOptions: () => nextOptions });

      expect(getMargins()).toEqual(nextOptions.scaleMargins);
    });

    it("does not overwrite native changes while the scale still has a series", () => {
      const { chartRef, getMargins, update } = setup({});
      const chart = chartRef.current!.api()!;
      const extraSeries = chart.addSeries(
        NativeLineSeries,
        { priceScaleId: "volume" },
        0
      );

      chart.priceScale("volume", 0).applyOptions(nextOptions);
      update({ show: false });
      update({});

      expect(getMargins()).toEqual(nextOptions.scaleMargins);
      chart.removeSeries(extraSeries);
    });
  });
});
