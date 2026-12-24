import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTheme } from "@/hooks/use-theme";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});
afterEach(cleanup);

describe("app appearance", () => {
  it("defaults to dark even when the device prefers light", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });
  it("keeps a deliberate light choice on reopening", () => {
    const first = renderHook(() => useTheme());
    act(() => first.result.current.toggle());
    expect(localStorage.getItem("pw-theme")).toBe("light");
    first.unmount();
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });
  it("uses dark for an invalid saved preference", () => {
    localStorage.setItem("pw-theme", "invalid");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });
});