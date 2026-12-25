import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useWarnOnConstructorOnlyChange } from "./useWarnOnConstructorOnlyChange";

describe("useWarnOnConstructorOnlyChange", () => {
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    warnSpy.mockRestore();
  });

  it("does not warn when the value stays the same", () => {
    const value = {};
    const { rerender } = renderHook(
      ({ v }) => useWarnOnConstructorOnlyChange("CustomSeries", "plugin", v),
      { initialProps: { v: value } }
    );

    rerender({ v: value });

    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("warns once when the value identity changes", () => {
    const { rerender } = renderHook(
      ({ v }) => useWarnOnConstructorOnlyChange("CustomSeries", "plugin", v),
      { initialProps: { v: {} } }
    );

    rerender({ v: {} });
    rerender({ v: {} });

    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0][0]).toContain("`plugin` prop of <CustomSeries>");
  });

  it("does not warn and resets the baseline when the instance key changes", () => {
    const { rerender } = renderHook(
      ({ v, k }) => useWarnOnConstructorOnlyChange("CustomChart", "behavior", v, k),
      { initialProps: { v: {}, k: "a" } }
    );

    const recreatedValue = {};
    rerender({ v: recreatedValue, k: "b" });
    rerender({ v: recreatedValue, k: "b" });
    expect(warnSpy).not.toHaveBeenCalled();

    rerender({ v: {}, k: "b" });
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("does not warn in production", () => {
    vi.stubEnv("NODE_ENV", "production");
    const { rerender } = renderHook(
      ({ v }) => useWarnOnConstructorOnlyChange("CustomSeries", "plugin", v),
      { initialProps: { v: {} } }
    );

    rerender({ v: {} });

    expect(warnSpy).not.toHaveBeenCalled();
  });
});
