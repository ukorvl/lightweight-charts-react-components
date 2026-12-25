import {
  createChartEx,
  type DeepPartial,
  type IChartApiBase,
  type IHorzScaleBehavior,
} from "lightweight-charts";
import { forwardRef, useCallback } from "react";
import React from "react";
import { useWarnOnConstructorOnlyChange } from "@/_shared/useWarnOnConstructorOnlyChange";
import { ChartComponent } from "./ChartComponent";
import { ChartContainer } from "./ChartContainer";
import type { ChartApiRef, CustomChartProps } from "./types";
import type { ForwardedRef, JSX, RefAttributes } from "react";

type CustomChartForwardRefComponent = (<
  HorzScaleItem,
  THorzScaleBehavior extends IHorzScaleBehavior<HorzScaleItem>,
>(
  props: CustomChartProps<HorzScaleItem, THorzScaleBehavior> &
    RefAttributes<ChartApiRef<HorzScaleItem, IChartApiBase<HorzScaleItem>>>
) => JSX.Element) & {
  displayName: string;
};

const CustomChartRenderFunction = <
  HorzScaleItem,
  THorzScaleBehavior extends IHorzScaleBehavior<HorzScaleItem>,
>(
  {
    children,
    containerProps,
    containerRef,
    horzScaleBehavior,
    ...rest
  }: CustomChartProps<HorzScaleItem, THorzScaleBehavior>,
  ref: ForwardedRef<ChartApiRef<HorzScaleItem, IChartApiBase<HorzScaleItem>>>
): JSX.Element => {
  useWarnOnConstructorOnlyChange(
    "CustomChart",
    "horzScaleBehavior",
    horzScaleBehavior,
    containerProps?.key
  );

  const createCustomChart = useCallback(
    (
      chartContainer: HTMLElement,
      options?: DeepPartial<ReturnType<THorzScaleBehavior["options"]>>
    ) => {
      return createChartEx<HorzScaleItem, THorzScaleBehavior>(
        chartContainer,
        horzScaleBehavior,
        options
      );
    },
    [horzScaleBehavior]
  );

  return (
    <ChartContainer containerProps={containerProps} containerRef={containerRef}>
      {container => (
        <ChartComponent<
          HorzScaleItem,
          IChartApiBase<HorzScaleItem>,
          ReturnType<THorzScaleBehavior["options"]>
        >
          ref={ref}
          container={container}
          createChartApi={createCustomChart}
          chartKind="custom"
          {...rest}
        >
          {children}
        </ChartComponent>
      )}
    </ChartContainer>
  );
};

/**
 * CustomChart component that can be used to create a chart with a custom horizontal scale behavior.
 *
 * @param props - The properties for the custom chart.
 * @param ref - The ref to access the chart API.
 * Use `containerRef` to access the wrapper div element.
 * @returns A React component that renders the custom chart.
 * @see {@link https://ukorvl.github.io/lightweight-charts-react-components/docs/chart | Chart documentation}
 * @see {@link https://tradingview.github.io/lightweight-charts/docs/chart-types#custom-horizontal-scale-chart | TradingView documentation for custom horizontal scale charts}
 * @example
 * ```tsx
 * // Create the behavior once per component instance. It is only used when the chart is created.
 * const [horzScaleBehavior] = useState(() => new (defaultHorzScaleBehavior())());
 *
 * <CustomChart horzScaleBehavior={horzScaleBehavior}>
 *   <LineSeries data={[{ time: "2025-01-01", value: 100 }]} />
 * </CustomChart>
 * ```
 */
export const CustomChart = forwardRef(
  CustomChartRenderFunction
) as CustomChartForwardRefComponent;
CustomChart.displayName = "CustomChart";
