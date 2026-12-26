import { useEffect, useRef } from "react";

/**
 * Development-only check for props that are read once, when the native instance is created.
 * Warns (once) if the identity of `value` changes after the native instance was created, because
 * the new value is silently ignored. The warning text is removed from production bundles of the
 * consumer app; `process.env` is read only when a change was actually detected, so apps loading the
 * library without a bundler are not affected unless the prop changes.
 *
 * @param componentName - Component name shown in the warning.
 * @param propName - Prop name shown in the warning.
 * @param value - Current prop value.
 * @example
 * ```ts
 * useWarnOnConstructorOnlyChange("CustomSeries", "plugin", plugin);
 * ```
 */
export const useWarnOnConstructorOnlyChange = (
  componentName: string,
  propName: string,
  value: unknown
): void => {
  const initialValueRef = useRef(value);
  const hasWarnedRef = useRef(false);

  useEffect(() => {
    if (hasWarnedRef.current || Object.is(initialValueRef.current, value)) return;

    if (process.env.NODE_ENV !== "production") {
      hasWarnedRef.current = true;
      // eslint-disable-next-line no-console
      console.warn(
        `[lightweight-charts-react-components] The \`${propName}\` prop of <${componentName}> ` +
          "is only used when the native instance is created, so changing it later has no effect. " +
          "Create the value once per component instance (`useState(() => new X())` or `useMemo`; " +
          "do not share one instance between charts), or change the `key` of the component to " +
          "recreate it."
      );
    }
  }, [componentName, propName, value]);
};
