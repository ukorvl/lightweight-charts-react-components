import { useLayoutEffect, useRef } from "react";
import { useLatestRef } from "@/_shared/useLatestRef";
import { useSafeContext } from "@/_shared/useSafeContext";
import { SeriesContext } from "@/series/SeriesContext";
import type { PriceLineApiRef, PriceLineProps } from "./types";

export const usePriceLine = ({ options, price }: PriceLineProps) => {
  const { isReady: seriesIsReady, seriesApiRef: series } = useSafeContext(SeriesContext);
  const priceRef = useLatestRef(price);
  const optionsRef = useLatestRef(options);

  const priceLineApiRef = useRef<PriceLineApiRef>({
    _priceLine: null,
    api() {
      return this._priceLine;
    },
    init() {
      if (!this._priceLine) {
        const seriesApi = series?.api();

        if (!seriesApi) {
          return null;
        }

        this._priceLine = seriesApi.createPriceLine({
          price: priceRef.current,
          ...optionsRef.current,
        });
      }

      return this._priceLine;
    },
    clear() {
      if (this._priceLine !== null) {
        series?.api()?.removePriceLine(this._priceLine);
        this._priceLine = null;
      }
    },
  });

  useLayoutEffect(() => {
    if (!seriesIsReady) return;

    priceLineApiRef.current.init();
  }, [seriesIsReady]);

  useLayoutEffect(() => {
    return () => {
      priceLineApiRef.current.clear();
    };
  }, []);

  useLayoutEffect(() => {
    if (!series) return;

    if (options) {
      priceLineApiRef.current.api()?.applyOptions(options);
    }
  }, [options]);

  useLayoutEffect(() => {
    if (!series) return;

    priceLineApiRef.current.api()?.applyOptions({ price });
  }, [price]);

  return priceLineApiRef;
};
