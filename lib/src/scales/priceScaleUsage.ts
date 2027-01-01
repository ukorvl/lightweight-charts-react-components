// Overlay price scales are created with their first series and deleted with their last one.
// lightweight-charts has no event for that, so series report the changes here.
const listenersByChart = new WeakMap<object, Set<() => void>>();

// Calls `listener` after a series is added, removed or gets new options, until the returned
// function is called.
export const subscribePriceScaleUsage = (chartApi: object, listener: () => void) => {
  const listeners = listenersByChart.get(chartApi) ?? new Set();
  listenersByChart.set(chartApi, listeners);
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

// Call it after any change that can create or delete an overlay price scale.
export const notifyPriceScaleUsage = (chartApi: object) => {
  listenersByChart.get(chartApi)?.forEach(listener => listener());
};
