import { useEffect, useRef } from "react";

/**
 * Development-only check for props that are read once, when the native instance is created.
 * Warns (once) if the identity of `value` changes after the first render, because the new value
 * is silently ignored. The check is dead code in production bundles of the consumer app.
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
    if (process.env.NODE_ENV === "production") return;

    if (!hasWarnedRef.current && !Object.is(initialValueRef.current, value)) {
      hasWarnedRef.current = true;
      // eslint-disable-next-line no-console
      console.warn(
        `[lightweight-charts-react-components] The \`${propName}\` prop of <${componentName}> ` +
          "is only used when the native instance is created, so changing it later has no effect. " +
          "Create the value once (module constant, `useMemo` or `useState`), or change the " +
          "`key` of the component to recreate it."
      );
    }
  }, [componentName, propName, value]);
};
