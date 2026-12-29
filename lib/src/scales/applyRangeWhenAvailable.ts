import type { ITimeScaleApi } from "lightweight-charts";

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

  // The event fires inside setData(), before other series in the same commit receive their data.
  const scheduleApply = () => queueMicrotask(tryApply);

  tryApply();

  if (isPending) {
    timeScale.subscribeVisibleLogicalRangeChange(scheduleApply);
  }

  return cancel;
};
