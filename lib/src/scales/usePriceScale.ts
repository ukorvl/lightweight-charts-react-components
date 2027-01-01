import { useContext, useEffect, useLayoutEffect, useRef } from "react";
import { emptyOptions } from "@/_shared/emptyOptions";
import { BaseInternalError } from "@/_shared/InternalError";
import { subscribeToSeriesChange } from "@/_shared/seriesChange";
import { useLatestRef } from "@/_shared/useLatestRef";
import { useSafeContext } from "@/_shared/useSafeContext";
import { ChartContext } from "@/chart/ChartContext";
import { usePaneContext } from "@/pane/usePaneContext";
import { SeriesContext } from "@/series/SeriesContext";
import type { PriceScaleProps, PriceScaleApiRef } from "./types";
import type { IPriceScaleApi } from "lightweight-charts";

export const usePriceScale = ({ options = emptyOptions, id }: PriceScaleProps) => {
  const { isReady: chartIsReady, chartApiRef: chart } = useSafeContext(ChartContext);
  const { isInsidePane, isPaneReady, paneApiRef } = usePaneContext();
  // Custom (overlay) price scales exist only after a series that uses them is added,
  // so a PriceScale nested inside a series waits for that series.
  const { seriesApiRef: series, isReady: seriesIsReady } = useContext(SeriesContext);
  const isParentSeriesReady = series === null || seriesIsReady;
  const optionsRef = useLatestRef(options);
  const priceScaleIdRef = useRef(id);
  const paneIndexRef = useRef<number | undefined>(undefined);
  const areOptionsAppliedRef = useRef(false);

  // lightweight-charts deletes an overlay price scale together with its last series and creates a
  // new one with default options later. Options are applied once to each scale it creates, and
  // wait while there is none: applying them to a missing scale throws in the development build.
  const applyOptionsOnce = (priceScale: IPriceScaleApi) => {
    const currentId = priceScaleIdRef.current;
    const isScaleCreated =
      currentId === "left" ||
      currentId === "right" ||
      paneApiRef
        ?.api()
        ?.getSeries()
        .some(paneSeries => paneSeries.options().priceScaleId === currentId);

    if (!isScaleCreated) {
      areOptionsAppliedRef.current = false;
      return;
    }

    if (!areOptionsAppliedRef.current) {
      areOptionsAppliedRef.current = true;
      priceScale.applyOptions(optionsRef.current);
    }
  };

  const priceScaleApiRef = useRef<PriceScaleApiRef>({
    _priceScale: null,
    api() {
      if (this._priceScale === null) {
        return null;
      }

      const paneIndex = paneApiRef?.api()?.paneIndex();
      if (paneIndex === undefined || paneIndex === paneIndexRef.current) {
        return this._priceScale;
      }

      const chartApi = chart?.api();
      if (!chartApi) {
        return this._priceScale;
      }

      this._priceScale = chartApi.priceScale(priceScaleIdRef.current, paneIndex);
      paneIndexRef.current = paneIndex;

      return this._priceScale;
    },
    init() {
      if (!this._priceScale) {
        const chartApi = chart?.api();

        if (!chartApi) {
          return null;
        }

        paneIndexRef.current = paneApiRef?.api()?.paneIndex();
        this._priceScale = chartApi.priceScale(
          priceScaleIdRef.current,
          paneIndexRef.current
        );

        areOptionsAppliedRef.current = false;
        applyOptionsOnce(this._priceScale);
      }

      return this._priceScale;
    },
    setId(idToSet) {
      priceScaleIdRef.current = idToSet;

      if (this._priceScale === null || chart === null) {
        return;
      }

      paneIndexRef.current = paneApiRef?.api()?.paneIndex();
      this._priceScale = chart.api()!.priceScale(idToSet, paneIndexRef.current);
      areOptionsAppliedRef.current = false;
      applyOptionsOnce(this._priceScale);
    },
    clear() {
      this._priceScale = null;
      paneIndexRef.current = undefined;
    },
  });

  // Passive, so a series that switches to this custom priceScaleId while mounting it applies the switch first
  useEffect(() => {
    if (!chartIsReady) return;

    if (!isInsidePane) {
      // TODO: Replace the empty docsPath with the published price scale docs route.
      throw new BaseInternalError(
        "PriceScale must be used inside a pane. Please ensure that the component is wrapped in a pane component.",
        {
          isOperational: true,
          docsPath: "",
        }
      );
    }

    if (!isPaneReady || !isParentSeriesReady) {
      return;
    }

    priceScaleApiRef.current.init();
  }, [chartIsReady, isInsidePane, isPaneReady, isParentSeriesReady]);

  useEffect(() => {
    if (!chart) return;

    return subscribeToSeriesChange(chart, () => {
      const priceScale = priceScaleApiRef.current.api();

      if (priceScale !== null) {
        applyOptionsOnce(priceScale);
      }
    });
  }, [chart]);

  useLayoutEffect(() => {
    return () => {
      priceScaleApiRef.current.clear();
    };
  }, []);

  // Passive, so it runs after a parent series applies a new custom priceScaleId. Rebinding on
  // options updates reapplies them; api() also re-resolves the pane index if panes above shift.
  useEffect(() => {
    if (!chart) return;

    priceScaleApiRef.current.setId(id);
  }, [id, options]);

  return priceScaleApiRef;
};
