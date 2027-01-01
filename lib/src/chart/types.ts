import {
  type ChartOptions as TimeChartOptions,
  type ChartOptionsBase,
  type ChartOptionsImpl,
  type DeepPartial,
  type IChartApiBase,
  type IHorzScaleBehavior,
  type MouseEventHandler,
  type PriceChartOptions,
  type Time,
  type YieldCurveChartOptions,
} from "lightweight-charts";
import type { JSX, ReactNode, Ref } from "react";

/**
 * Supported internal chart kinds.
 */
export type ChartKind = "time" | "options" | "yield-curve" | "custom";

/**
 * Common chart API surface used by the React wrapper.
 */
export type ChartApiInstance<HorzScaleItem = Time> = Pick<
  IChartApiBase<HorzScaleItem>,
  | "applyOptions"
  | "chartElement"
  | "remove"
  | "subscribeClick"
  | "unsubscribeClick"
  | "subscribeCrosshairMove"
  | "unsubscribeCrosshairMove"
  | "subscribeDblClick"
  | "unsubscribeDblClick"
>;

/**
 * Generic chart component props.
 */
export type GenericChartProps<
  HorzScaleItem = Time,
  TOptions extends ChartOptionsImpl<HorzScaleItem> = ChartOptionsImpl<HorzScaleItem>,
> = {
  /**
   * Children of the chart component.
   */
  children?: ReactNode;
  /**
   * The props for the container element on which the chart will be rendered.
   * Use `containerRef` to access the wrapper div element.
   * The native layout table is presentational so the attribution link stays accessible.
   * To give the chart a text alternative, use `role="group"` with an accessible name
   * and point `aria-describedby` at a text summary of the data. For example,
   * `containerProps={{ role: "group", "aria-label": "Daily readings", "aria-describedby": "summary" }}`.
   * Avoid `aria-hidden` when the chart contains a focusable link.
   */
  containerProps?: Omit<JSX.IntrinsicElements["div"], "ref">;
  /**
   * Ref for the container element rendered by the chart wrapper component.
   * The element is available in a parent layout effect on mount.
   * If a callback ref returns a cleanup function, that function runs on detach and
   * the ref is not called with `null`, on every supported React version.
   */
  containerRef?: Ref<HTMLDivElement>;
  /**
   * Callback function that is called when the chart is clicked.
   */
  onClick?: MouseEventHandler<HorzScaleItem>;
  /**
   * Callback function that is called when the crosshair moves.
   */
  onCrosshairMove?: MouseEventHandler<HorzScaleItem>;
  /**
   * Options for the chart.
   *
   * Options are applied again when their object reference changes. Memoize this object when
   * other props update frequently, or omit it when there are no chart options.
   *
   * Updates merge with existing options. Omitted keys keep their values. To reset an option,
   * pass its default value explicitly or change the component `key` to start over.
   */
  options?: DeepPartial<TOptions>;
  /**
   * Callback function that is called when the chart is double-clicked.
   */
  onDblClick?: MouseEventHandler<HorzScaleItem>;
};

/**
 * Chart component props.
 */
export type ChartProps = GenericChartProps<Time, TimeChartOptions>;

/**
 * OptionsChart component props.
 */
export type OptionsChartProps = GenericChartProps<number, PriceChartOptions>;

/**
 * YieldCurveChart component props.
 */
export type YieldCurveChartProps = GenericChartProps<number, YieldCurveChartOptions>;

/**
 * CustomChart component props.
 */
export type CustomChartProps<
  HorzScaleItem = Time,
  THorzScaleBehavior extends
    IHorzScaleBehavior<HorzScaleItem> = IHorzScaleBehavior<HorzScaleItem>,
> = GenericChartProps<HorzScaleItem, ReturnType<THorzScaleBehavior["options"]>> & {
  /**
   * Horizontal scale behavior instance passed to `createChartEx`.
   * Used only when the chart is created: changing it later has no effect.
   * Create it once per component instance (`useState(() => new X())` or `useMemo`; do not share
   * one instance between charts, it stores the chart's options), or change the component `key` or
   * `containerProps.key` to recreate the chart.
   */
  horzScaleBehavior: THorzScaleBehavior;
};

/**
 * Chart constructor signature.
 */
export type CreateChartApi<
  HorzScaleItem = Time,
  TChartApi extends ChartApiInstance<HorzScaleItem> = ChartApiInstance<HorzScaleItem>,
  TOptions extends ChartOptionsImpl<HorzScaleItem> = ChartOptionsImpl<HorzScaleItem>,
> = (container: HTMLElement, options?: DeepPartial<TOptions>) => TChartApi;

/**
 * Shared default chart options supported by all chart constructors.
 */
export type DefaultChartOptions = DeepPartial<ChartOptionsBase>;

/**
 * Chart API reference type that can be used to access the chart API.
 */
export type ChartApiRef<
  HorzScaleItem = Time,
  TChartApi extends ChartApiInstance<HorzScaleItem> = ChartApiInstance<HorzScaleItem>,
> = {
  /**
   * Internal reference to the chart API instance.
   *
   * @internal
   */
  _chart: TChartApi | null;
  /**
   * Internal flag set while the chart is being removed along with its children.
   *
   * @internal
   */
  _isDisposing: boolean;
  /**
   * Function to get the chart API instance.
   */
  api: () => TChartApi | null;
  /**
   * Function to initialize the chart API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  init: () => TChartApi | null;
  /**
   * Function to clear the chart API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  clear: () => void;
};

/**
 * Chart context that provides access to the chart API and readiness state.
 */
export interface IChartContext<
  HorzScaleItem = Time,
  TChartApi extends ChartApiInstance<HorzScaleItem> = ChartApiInstance<HorzScaleItem>,
> {
  /**
   * Reference to the chart API.
   */
  chartApiRef: ChartApiRef<HorzScaleItem, TChartApi> | null;
  /**
   * Readiness state of the chart component.
   */
  isReady: boolean;
  /**
   * Runtime chart kind used for chart-specific guards.
   */
  chartKind: ChartKind;
}

/**
 * Chart component properties that can be used to create a chart.
 */
export type ChartComponentProps<
  HorzScaleItem = Time,
  TChartApi extends ChartApiInstance<HorzScaleItem> = ChartApiInstance<HorzScaleItem>,
  TOptions extends ChartOptionsImpl<HorzScaleItem> = ChartOptionsImpl<HorzScaleItem>,
> = {
  container: HTMLElement;
  /**
   * Runtime chart kind used for chart-specific guards.
   */
  chartKind?: ChartKind;
  /**
   * Chart constructor function.
   */
  createChartApi?: CreateChartApi<HorzScaleItem, TChartApi, TOptions>;
} & Omit<GenericChartProps<HorzScaleItem, TOptions>, "containerProps" | "containerRef">;

/**
 * Options for the useChart hook.
 */
export type UseChartOptions<
  HorzScaleItem = Time,
  TChartApi extends ChartApiInstance<HorzScaleItem> = ChartApiInstance<HorzScaleItem>,
  TOptions extends ChartOptionsImpl<HorzScaleItem> = ChartOptionsImpl<HorzScaleItem>,
> = {
  container: HTMLElement;
  /**
   * Chart constructor function.
   */
  createChartApi?: CreateChartApi<HorzScaleItem, TChartApi, TOptions>;
} & Omit<
  GenericChartProps<HorzScaleItem, TOptions>,
  "children" | "containerProps" | "containerRef"
>;
