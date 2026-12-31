import type { IPaneApi, Time } from "lightweight-charts";
import type { ReactNode } from "react";

/**
 * Pane component props.
 */
export type PaneProps = {
  /**
   * Children of the pane component.
   */
  children?: ReactNode;
  /**
   * Stretch factor for the pane, which determines how much space the pane should take relative to other panes.
   */
  stretchFactor?: number;
};

/**
 * Pane API reference type that can be used to access the pane plugin API.
 */
export type PaneApiRef<HorzScaleItem = Time> = {
  /**
   * Reference to the pane API.
   *
   * @internal
   */
  _pane: IPaneApi<HorzScaleItem> | null;
  /**
   * Function to get the pane API.
   */
  api: () => IPaneApi<HorzScaleItem> | null;
  /**
   * Function to initialize the pane API.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it. The new pane is added last: to keep the pane order, change the
   * `key` of the chart instead.
   */
  init: () => IPaneApi<HorzScaleItem> | null;
  /**
   * Function to clear the pane API.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it. The new pane is added last: to keep the pane order, change the
   * `key` of the chart instead.
   */
  clear: () => void;
};

/**
 * Pane context that provides access to the pane API and readiness state.
 */
export interface IPaneContext<HorzScaleItem = Time> {
  /**
   * Reference to the pane API.
   */
  paneApiRef?: PaneApiRef<HorzScaleItem>;
  /**
   * Readiness state of the pane component.
   */
  isReady: boolean;
}
