import { useEffect, useLayoutEffect, useRef } from "react";
import { emptyOptions } from "@/_shared/emptyOptions";
import { BaseInternalError } from "@/_shared/InternalError";
import { useLatestRef } from "@/_shared/useLatestRef";
import { useSafeContext } from "@/_shared/useSafeContext";
import { ChartContext } from "@/chart/ChartContext";
import { usePaneContext } from "@/pane/usePaneContext";
import { subscribePriceScaleUsage } from "./priceScaleUsage";
import type { PriceScaleProps, PriceScaleApiRef } from "./types";
import type { IPaneApi, Time } from "lightweight-charts";

export const usePriceScale = ({ options = emptyOptions, id }: PriceScaleProps) => {
  const { isReady: chartIsReady, chartApiRef: chart } = useSafeContext(ChartContext);
  const { isInsidePane, isPaneReady, paneApiRef } = usePaneContext();
  const optionsRef = useLatestRef(options);
  const latestIdRef = useLatestRef(id);
  const priceScaleIdRef = useRef(id);
  const paneIndexRef = useRef<number | undefined>(undefined);
  // Whether the current native scale has the latest options. A missing scale does not: when a
  // series creates it again, it starts with default options.
  const hasOptionsRef = useRef(false);

  function syncOptions() {
    const priceScaleApi = priceScaleApiRef.current.api();
    if (!priceScaleApi) return;

    const exists = hasNativePriceScale(paneApiRef?.api(), priceScaleIdRef.current);
    if (exists && !hasOptionsRef.current) {
      priceScaleApi.applyOptions(optionsRef.current);
    }
    hasOptionsRef.current = exists;
  }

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

        hasOptionsRef.current = false;
        syncOptions();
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
      hasOptionsRef.current = false;
      syncOptions();
    },
    clear() {
      this._priceScale = null;
      paneIndexRef.current = undefined;
    },
  });

  // These effects are passive, so they run after the layout effect in which Chart applies its own
  // options. Otherwise Chart options would override PriceScale options changed in the same update.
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

    if (!isPaneReady) {
      return;
    }

    priceScaleApiRef.current.init();
  }, [chartIsReady, isInsidePane, isPaneReady]);

  useEffect(() => {
    const chartApi = chart?.api();
    if (!chartApi) return;

    return subscribePriceScaleUsage(chartApi, () => {
      // A new `id` is bound in the effect below. Until then, `options` belong to the new scale.
      if (latestIdRef.current === id) syncOptions();
    });
  }, [chartIsReady, id]);

  useLayoutEffect(() => {
    return () => {
      priceScaleApiRef.current.clear();
    };
  }, []);

  // Rebinding on options updates reapplies them; api() also re-resolves the pane index if panes
  // above shift.
  useEffect(() => {
    if (!chart) return;

    priceScaleApiRef.current.setId(id);
  }, [id, options]);

  return priceScaleApiRef;
};

// `chart.priceScale(id)` also returns an API for a missing scale, while the pane method throws.
const hasNativePriceScale = (
  paneApi: Pick<IPaneApi<Time>, "priceScale"> | null | undefined,
  id: string
) => {
  try {
    return !!paneApi?.priceScale(id);
  } catch {
    return false;
  }
};
