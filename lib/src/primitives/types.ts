import type {
  IChartApiBase,
  IPaneApi,
  IPanePrimitive,
  ISeriesApi,
  ISeriesPrimitive,
  SeriesType,
  Time,
} from "lightweight-charts";

/**
 * Shared API reference shape for reactive primitives.
 */
type ReactivePrimitiveApiRef<TPrimitive> = {
  /**
   * Internal reference to the primitive API instance.
   *
   * @internal
   */
  _primitive: TPrimitive | null;
  /**
   * Function to get the primitive API instance.
   */
  api(): TPrimitive | null;
  /**
   * Function to initialize the primitive API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  init(): TPrimitive | null;
  /**
   * Function to clear the primitive API instance.
   *
   * @deprecated Will be removed from the public type in the next major version. Change the React `key`
   * of the component to recreate it.
   */
  clear(): void;
};

type ReactivePrimitiveProps<TPrimitive, TRender> =
  | {
      /**
       * Function that creates the primitive. A new function (changed identity) recreates the
       * primitive. Keep it stable (module-level function or `useCallback`) to avoid recreating
       * it on every render.
       */
      render: TRender;
      plugin?: never;
    }
  | {
      /**
       * Primitive instance. A new object (changed identity) recreates the primitive, unlike
       * `CustomSeries.plugin` and `CustomChart.horzScaleBehavior`, which are read only once.
       * Keep the instance stable (`useState` or `useMemo`) to avoid recreating it on every render.
       */
      plugin: TPrimitive;
      render?: never;
    };

/**
 * Series primitive API reference type that can be used to access the series primitive plugin API.
 */
export type SeriesPrimitiveApiRef<HorzScaleItem = Time> = ReactivePrimitiveApiRef<
  ISeriesPrimitive<HorzScaleItem>
>;

/**
 * Render function type for series primitives.
 */
export type RenderPrimitive<T extends SeriesType = SeriesType, HorzScaleItem = Time> = ({
  chart,
  series,
}: {
  chart: IChartApiBase<HorzScaleItem>;
  series: ISeriesApi<T, HorzScaleItem>;
}) => ISeriesPrimitive<HorzScaleItem>;

/**
 * Pane primitive API reference type that can be used to access the pane primitive plugin API.
 */
export type PanePrimitiveApiRef<HorzScaleItem = Time> = ReactivePrimitiveApiRef<
  IPanePrimitive<HorzScaleItem>
>;

/**
 * Render function type for pane primitives.
 */
export type RenderPanePrimitive<HorzScaleItem = Time> = ({
  chart,
  pane,
}: {
  chart: IChartApiBase<HorzScaleItem>;
  pane: IPaneApi<HorzScaleItem>;
}) => IPanePrimitive<HorzScaleItem>;

/**
 * Series primitive properties that can be used to create a series primitive.
 */
export type SeriesPrimitiveProps<
  T extends SeriesType = SeriesType,
  HorzScaleItem = Time,
> = ReactivePrimitiveProps<
  ISeriesPrimitive<HorzScaleItem>,
  RenderPrimitive<T, HorzScaleItem>
>;

/**
 * Pane primitive properties that can be used to create a pane primitive.
 */
export type PanePrimitiveProps<HorzScaleItem = Time> = ReactivePrimitiveProps<
  IPanePrimitive<HorzScaleItem>,
  RenderPanePrimitive<HorzScaleItem>
>;
