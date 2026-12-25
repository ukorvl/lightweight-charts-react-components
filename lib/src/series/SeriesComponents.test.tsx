import { render } from "@testing-library/react";
import React from "react";
import { beforeEach } from "vitest";
import { describe, expect, it, vi } from "vitest";
import { AreaSeries } from "./AreaSeries";
import { BarSeries } from "./BarSeries";
import { BaselineSeries } from "./BaselineSeries";
import { CandlestickSeries } from "./CandlestickSeries";
import { CustomSeries } from "./CustomSeries";
import { HistogramSeries } from "./HistogramSeries";
import { LineSeries } from "./LineSeries";
import type { ICustomSeriesPaneView } from "lightweight-charts";

const mockSeriesTemplate = vi.fn(({ _props }) => <div>Mocked Series Template</div>);

vi.mock("./SeriesTemplate", () => ({
  SeriesTemplate: vi.fn(({ ...props }) => mockSeriesTemplate({ ...props })),
}));

const seriesTypesMap = {
  LineSeries: LineSeries,
  HistogramSeries: HistogramSeries,
  AreaSeries: AreaSeries,
  BarSeries: BarSeries,
  CandlestickSeries: CandlestickSeries,
  BaselineSeries: BaselineSeries,
} as const;

Object.keys(seriesTypesMap).forEach(seriesComponentName => {
  const SeriesComponent =
    seriesTypesMap[seriesComponentName as keyof typeof seriesTypesMap];

  describe(`${seriesComponentName} Series`, () => {
    beforeEach(() => {
      vi.clearAllMocks();
    });

    it("should have correct display name", () => {
      expect(SeriesComponent.displayName).toBe(seriesComponentName);
    });

    it(`should render ${seriesComponentName} series`, () => {
      render(<SeriesComponent data={[]}></SeriesComponent>);
      const type = seriesComponentName.replace("Series", "");

      expect(mockSeriesTemplate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: [],
          type,
        })
      );
    });
  });
});

describe("CustomSeries", () => {
  it("forwards the required plugin to the series template", () => {
    const plugin = {} as ICustomSeriesPaneView;
    render(<CustomSeries data={[]} plugin={plugin} />);

    expect(CustomSeries.displayName).toBe("CustomSeries");
    expect(mockSeriesTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ data: [], type: "Custom", plugin })
    );
  });

  it("warns in development when the plugin changes after creation", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { rerender } = render(
      <CustomSeries data={[]} plugin={{} as ICustomSeriesPaneView} />
    );

    rerender(<CustomSeries data={[]} plugin={{} as ICustomSeriesPaneView} />);
    rerender(<CustomSeries data={[]} plugin={{} as ICustomSeriesPaneView} />);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain("`plugin` prop of <CustomSeries>");
    warnSpy.mockRestore();
  });

  it("does not warn when the plugin is stable", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const plugin = {} as ICustomSeriesPaneView;
    const { rerender } = render(<CustomSeries data={[]} plugin={plugin} />);

    rerender(<CustomSeries data={[]} plugin={plugin} />);

    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });
});
