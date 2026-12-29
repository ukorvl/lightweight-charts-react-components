import type { ITimeScaleApi } from "lightweight-charts";

// Applies a range once, as soon as the time scale has both data and a non-zero width. Before that
// setVisibleRange() throws without data, and a zero width turns any range into a wrong bar spacing.
// Returns a function that cancels the range if it is still pending.
export const applyRangeWhenAvailable = <HorzScaleItem>(
  timeScale: ITimeScaleApi<HorzScaleItem>,
  applyRange: () => void
) => {
  let isPending = true;

  const cancel = () => {
    isPending = false;
    timeScale.unsubscribeVisibleLogicalRangeChange(scheduleApply);
  };

  const tryApply = () => {
    if (!isPending || !timeScale.getVisibleLogicalRange()) return;

    cancel();
    applyRange();
  };

  // The event fires inside the first setData() call. Wait until every series rendered in the same
  // commit has its data, otherwise bar indexes of the range can shift.
  const scheduleApply = () => queueMicrotask(tryApply);

  tryApply();

  if (isPending) {
    timeScale.subscribeVisibleLogicalRangeChange(scheduleApply);
  }

  return cancel;
};
