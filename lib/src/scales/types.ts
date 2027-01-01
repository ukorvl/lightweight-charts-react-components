import type {
  DeepPartial,
  IPriceScaleApi,
  ITimeScaleApi,
  LogicalRangeChangeEventHandler,
  IRange,
  SizeChangeEventHandler,
  Time,
  TimeRangeChangeEventHandler,
  TimeScaleOptions as TimeScaleNativeOptions,
  PriceScaleOptions as PriceScaleNativeOptions,
} from "lightweight-charts";
import type { DependencyList, ReactNode } from "react";

type TimeScaleOptions = DeepPartial<TimeScaleNativeOptions>;
type PriceScaleOptions = DeepPartial<PriceScaleNativeOptions>;

/**
 * Time scale API reference type that can be used to access the time scale plugin API.
 */
export type TimeScaleApiRef<HorzScaleItem = Time> = {
  /**
   * Reference to the time scale API.
   *
   * @internal
   */
  _timeScale: ITimeScaleApi<HorzScaleItem> | null;
  /**
   * Function to get the time scale API.
   */
  api: () => ITimeScaleApi<HorzScaleItem> | null;
  /**
   * Function to initialize the time scale API.
   *
   * @deprecated Will be removed from the public type in the next major version. The chart owns this
   * scale: change the React `key` of the chart to recreate it.
   */
  init: () => ITimeScaleApi<HorzScaleItem> | null;
  /**
   * Function to clear the time scale API.
   *
   * @deprecated Will be removed from the public type in the next major version. The chart owns this
   * scale: change the React `key` of the chart to recreate it.
   */
  clear: () => void;
};

/**
 * Price scale API reference type that can be used to access the price scale plugin API.
 */
export type PriceScaleApiRef = {
  /**
   * Reference to the price scale API.
   *
   * @internal
   */
  _priceScale: IPriceScaleApi | null;
  /**
   * Function to get the price scale API.
   */
  api: () => IPriceScaleApi | null;
  /**
   * Function to initialize the price scale API.
   *
   * @deprecated Will be removed from the public type in the next major version. The chart owns this
   * scale: change the React `key` of the chart to recreate it.
   */
  init: () => IPriceScaleApi | null;
  /**
   * Function to set the ID of the price scale.
   *
   * @deprecated Will be removed from the public type in the next major version. Use the `id` prop
   * instead: it overrides the value set here when `id` or `options` change.
   */
  setId: (id: string) => void;
  /**
   * Function to clear the price scale API.
   *
   * @deprecated Will be removed from the public type in the next major version. The chart owns this
   * scale: change the React `key` of the chart to recreate it.
   */
  clear: () => void;
};

/**
 * Props for the TimeScale component that controls chart time scale behavior.
 *
 * Use this component to configure how the chart's visible time/logical range is initialized
 * and updated, and to react to time scale updates via event handlers.
 */
export type TimeScaleProps<HorzScaleItem = Time> = {
  /**
   * Callback for when the visible time range changes.
   */
  onVisibleTimeRangeChange?: TimeRangeChangeEventHandler<HorzScaleItem>;
  /**
   * Callback for when the visible logical range changes.
   */
  onVisibleLogicalRangeChange?: LogicalRangeChangeEventHandler;
  /**
   * Callback for when the size of the time scale changes.
   */
  onSizeChange?: SizeChangeEventHandler;
  /**
   * The visible time range for the time scale.
   *
   * While the chart has no data or is hidden, the latest range is kept and applied once
   * the chart has data and a non-zero width.
   */
  visibleRange?: IRange<HorzScaleItem>;
  /**
   * The visible logical range for the time scale.
   *
   * While the chart has no data or is hidden, the latest range is kept and applied once
   * the chart has data and a non-zero width.
   */
  visibleLogicalRange?: IRange<number>;
  /**
   * Options for the time scale.
   *
   * Options are applied again when their object reference changes. Memoize this object when
   * other props update frequently, or omit it when there are no time scale options.
   *
   * Updates merge with existing options. Omitted keys keep their values. To reset an option,
   * pass its default value explicitly or change the chart's `key` to start over.
   */
  options?: TimeScaleOptions;
  /**
   * Children of the time scale component.
   */
  children?: ReactNode;
};

/**
 * PriceScale component props.
 */
export type PriceScaleProps = {
  /**
   * Options for the price scale.
   *
   * Options are applied again when their object reference changes. Memoize this object when
   * other props update frequently, or omit it when there are no price scale options.
   *
   * Updates merge with existing options. Omitted keys keep their values. To reset an option,
   * pass its default value explicitly or change the chart's `key` to start over.
   */
  options?: PriceScaleOptions;
  /**
   * The ID of the price scale: `"left"`, `"right"`, or a custom `priceScaleId` of a series in the same pane.
   *
   * A custom (overlay) price scale exists only while a series in the pane uses it. `options` are
   * applied every time a series component creates it, also when its last series is removed and
   * added again. Creating it imperatively, with `chart.addSeries()` or by changing `priceScaleId`
   * in `series.applyOptions()`, is not tracked.
   */
  id: string;
};

/**
 * TimeScaleFitContentTriggerProps component props.
 */
export type TimeScaleFitContentTriggerProps = {
  /**
   * List of dependencies that trigger the time scale to fit content.
   */
  deps: DependencyList;
};

/**
 * TimeScaleContext that provides access to the time scale API and readiness state.
 */
export interface ITimeScaleContext<HorzScaleItem = Time> {
  /**
   * Reference to the time scale API.
   */
  timeScaleApiRef: TimeScaleApiRef<HorzScaleItem> | null;
  /**
   * Readiness state of the time scale component.
   */
  isReady: boolean;
}
