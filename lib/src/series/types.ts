import type {
  ICustomSeriesPaneView,
  ISeriesApi,
  SeriesDataItemTypeMap,
  SeriesPartialOptionsMap,
  SeriesType,
  Time,
} from "lightweight-charts";
import type { ReactElement, ReactNode, RefAttributes } from "react";

/**
 * Unique properties for the custom series component.
 */
export type CustomSeriesUniqueProps<HorzScaleItem = Time> = {
  /**
   * Required custom pane view plugin instance used to render the custom series.
   * Used only when the series is created: changing it later has no effect.
   * Create it once per component instance (`useState(() => new X())` or `useMemo`; do not share
   * one instance between charts), or change the component `key` to recreate the series. Unlike `SeriesPrimitive.plugin`, a new object does not recreate the series.
   */
  plugin: ICustomSeriesPaneView<HorzScaleItem>;
};

type SeriesParameters<T extends SeriesType, HorzScaleItem = Time> = {
  /**
   * Full data for this series.
   *
   * When `reactive` is `true` (the default), treat this prop as the source of truth for the
   * whole series. In other words, pass the complete array you want to see on the chart, not just
   * the last point.
   *
   * For performance, the wrapper will use `series.update()` only in the two safe cases below:
   * - you append exactly one new last item with a later `time`, and every earlier item is the same
   * object as before
   * - the array length stays the same, only the last item changes, and that last item has the same
   * `time` as before.
   *
   * Times are compared the way the chart compares them, so a `yyyy-mm-dd` string and a
   * `BusinessDay` for the same day are the same time, and custom horizontal scales use their own
   * keys. The new last item must also be a plain object whose own fields are all enumerable; class
   * instances and items with fields added through `Object.defineProperty` use `setData()`.
   *
   * In every other case, the wrapper calls `series.setData(data)` so the chart matches the new
   * array exactly. Which is slower but does not leave the stale data on the chart.
   *
   * The wrapper compares the new array with the previous `data` prop, not with the chart's own
   * copy of the data, so the check costs one reference comparison per item and does not allocate.
   * Treat data items as immutable: an earlier item changed in place keeps its reference, so the
   * change is not detected. Use `alwaysReplaceData` if your feed changes items in place.
   * Data items are never modified: `update()` receives a shallow copy of the last item, so frozen
   * arrays (for example Immer or Redux Toolkit state) are fine.
   *
   * Practical rule of thumb:
   * - if you want the fastest realtime updates, keep earlier items by reference and only replace or
   * append the last item
   * - if you replace history, refetch data, or build a fresh array from scratch, that is fine too;
   * the wrapper will fall back to `setData()` for correctness.
   * - do not call `update()` or `setData()` through the series API ref while `reactive` is `true`:
   * the wrapper does not see those calls and keeps diffing against the previous `data` prop.
   *
   * If you want to skip the optimization and always replace the full dataset, use
   * `alwaysReplaceData`.
   */
  data: SeriesDataItemTypeMap<HorzScaleItem>[T][];
  /**
   * Whether the series should react to `data` prop changes.
   *
   * Defaults to `true`. Set this to `false` if you want to manage data updates imperatively
   * through the series API ref instead of syncing from React props, for example for
   * high-frequency feeds where re-rendering React on every tick is too costly. `data` is still
   * used to initialize the series. Switching `reactive` back to `true` immediately replaces the
   * whole dataset with the current `data` through `setData()`, even if the array is unchanged, so
   * points added imperatively in the meantime are dropped.
   *
   * Hiding a chart with React's `<Activity>` also tears down the chart. When shown again,
   * the series starts from `data` and the previous zoom is lost. Keep a snapshot of live
   * bars outside the chart and pass it as `data` when remounting.
   */
  reactive?: boolean;
  /**
   * Options for the series.
   *
   * Options are applied again when their object reference changes. Memoize this object when
   * other props update frequently, or omit it when there are no series options.
   *
   * Updates merge with existing options. Omitted keys keep their values. To reset an option,
   * pass its default value explicitly or change the component `key` to start over.
   */
  options?: SeriesOptions<T>;
  seriesOrder?: ReturnType<ISeriesApi<T>["seriesOrder"]>;
  /**
   * If true, the series will replace its data on every reactive update by calling `setData(data)`.
   * If your feed mutates items in place, pass a new array (e.g. `data={[...bars]}`).
   * Reusing the same array skips the update even when `alwaysReplaceData` is true.
   *
   * If false, the wrapper follows the incremental update rules documented on `data` and uses
   * `update()` only for a safe last-bar replace or a pure append.
   *
   * @see {@link https://tradingview.github.io/lightweight-charts/docs#updating-the-data-in-a-series | TradingView documentation for updating series data}
   */
  alwaysReplaceData?: boolean;
} & (T extends "Custom" ? CustomSeriesUniqueProps<HorzScaleItem> : {});

/**
 * Properties of a series template component that can be used to create a series of a specific type.
 */
export type SeriesTemplateProps<T extends SeriesType, HorzScaleItem = Time> = {
  type: T;
  children?: ReactNode;
} & SeriesParameters<T, HorzScaleItem>;

/**
 * Series API reference type that can be used to access the series plugin API.
 */
export type SeriesApiRef<T extends SeriesType, HorzScaleItem = Time> = {
  /**
   * Internal reference to the series API instance.
   *
   * @internal
   */
  _series: ISeriesApi<T, HorzScaleItem> | null;
  /**
   * Function to get the series API instance.
   */
  api: () => ISeriesApi<T, HorzScaleItem> | null;
  /**
   * Function to initialize the series API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  init: () => ISeriesApi<T, HorzScaleItem> | null;
  /**
   * Function to clear the series API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  clear: () => void;
};

/**
 * Context for the series component that provides access to the series API and readiness state.
 */
export interface ISeriesContext<HorzScaleItem = Time> {
  /**
   * Reference to the series API.
   */
  seriesApiRef: SeriesApiRef<SeriesType, HorzScaleItem> | null;
  /**
   * Readiness state of the series component.
   */
  isReady: boolean;
}

/**
 * Series options that can be used to customize the appearance and behavior of a series.
 */
export type SeriesOptions<T extends SeriesType> = SeriesPartialOptionsMap[T];

/**
 * Series component properties that can be used to create a series of a specific type.
 */
export type SeriesProps<T extends SeriesType, HorzScaleItem = Time> = Omit<
  SeriesTemplateProps<T, HorzScaleItem>,
  "type"
>;

/**
 * Forward ref component type for a series component.
 */
export type SeriesForwardRefComponent<T extends SeriesType> = (<HorzScaleItem = Time>(
  props: SeriesProps<T, HorzScaleItem> & RefAttributes<SeriesApiRef<T, HorzScaleItem>>
) => ReactElement | null) & {
  displayName?: string;
};
