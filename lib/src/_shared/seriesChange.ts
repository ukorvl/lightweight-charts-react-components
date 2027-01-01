const listenersByChart = new WeakMap<object, Set<() => void>>();

// Listeners run after a series component adds or removes its native series, or applies options to
// it. Price scales use this to notice that an overlay scale was removed or created again.
export const subscribeToSeriesChange = (chart: object, listener: () => void) => {
  const listeners = listenersByChart.get(chart) ?? new Set();
  listenersByChart.set(chart, listeners);
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export const notifySeriesChange = (chart: object) => {
  listenersByChart.get(chart)?.forEach(listener => {
    listener();
  });
};
