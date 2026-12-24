import { useCallback, useLayoutEffect, useRef, useState } from "react";
import React from "react";
import { assignRef } from "@/_shared/assignRef";
import type { GenericChartProps } from "./types";
import type { JSX, ReactNode, Ref, RefObject } from "react";

type ChartContainerProps = Pick<GenericChartProps, "containerProps" | "containerRef"> & {
  children: (container: HTMLDivElement) => ReactNode;
};

/**
 * Attaches a ref to the container node for as long as both stay the same.
 * Each ref gets its own effect, so replacing one ref never detaches another,
 * and a throwing cleanup cannot keep other refs attached.
 *
 * @param ref - The ref to attach.
 * @param nodeRef - The container node assigned during DOM attachment.
 * @example
 * ```ts
 * useAttachedRef(containerRef, nodeRef);
 * ```
 */
const useAttachedRef = (
  ref: Ref<HTMLDivElement> | undefined,
  nodeRef: RefObject<HTMLDivElement | null>
): void => {
  useLayoutEffect(() => {
    const node = nodeRef.current;
    if (!ref || !node) return;

    const cleanup = assignRef(ref, node);

    return typeof cleanup === "function"
      ? cleanup
      : () => {
          assignRef(ref, null);
        };
  }, [ref, nodeRef]);
};

const ContainerDiv = ({
  children,
  containerProps,
  containerRef,
}: ChartContainerProps & Required<Pick<ChartContainerProps, "containerProps">>) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const nodeRef = useRef<HTMLDivElement>(null);
  const { ref: legacyRef, ...divProps } = containerProps as JSX.IntrinsicElements["div"];

  const attachContainer = useCallback((node: HTMLDivElement | null) => {
    nodeRef.current = node;
    setContainer(node);
  }, []);

  // Read the node in this commit so parent layout effects can use the refs.
  useAttachedRef(containerRef, nodeRef);
  // The same ref passed through both props is attached only once.
  useAttachedRef(legacyRef === containerRef ? undefined : legacyRef, nodeRef);

  return (
    <div aria-hidden={true} {...divProps} ref={attachContainer}>
      {container && children(container)}
    </div>
  );
};

/**
 * Mounts the chart once its wrapper div is available.
 * A new `containerProps.key` resets the whole container, so the chart is always
 * created in the current div.
 *
 * @param props - The container attributes, refs, and chart render function.
 * @returns The wrapper div.
 * @example
 * ```tsx
 * const containerRef = React.createRef<HTMLDivElement>();
 *
 * <ChartContainer containerProps={{ className: "chart" }} containerRef={containerRef}>
 *   {container => <ChartComponent container={container} />}
 * </ChartContainer>
 * ```
 */
export const ChartContainer = ({ containerProps, ...rest }: ChartContainerProps) => {
  const { key, ...divProps } = containerProps ?? {};

  return <ContainerDiv key={key} containerProps={divProps} {...rest} />;
};
