import type { IPriceLine, PriceLineOptions } from "lightweight-charts";

/**
 * PriceLine component props.
 */
export type PriceLineProps = {
  /**
   * The price at which the price line should be drawn.
   */
  price: number;
  /**
   * Options for the price line.
   *
   * Updates merge with existing options. Omitted keys keep their values. To reset an option,
   * pass its default value explicitly or change the component `key` to start over.
   */
  options?: Omit<Partial<PriceLineOptions>, "price">;
};

/**
 * PriceLine API reference type that can be used to access the price line plugin API.
 */
export type PriceLineApiRef = {
  /**
   * Reference to the price line API.
   *
   * @internal
   */
  _priceLine: IPriceLine | null;
  /**
   * Function to get the price line API.
   */
  api: () => IPriceLine | null;
  /**
   * Function to initialize the price line API.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  init: () => IPriceLine | null;
  /**
   * Function to clear the price line API.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  clear: () => void;
};
