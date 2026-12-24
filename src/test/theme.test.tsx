import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTheme } from "@/hooks/use-theme";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.classList.remove("dark");
});
afterEach(cleanup);

describe("app appearance", () => {
  it("defaults to light without a saved preference", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });
  it("keeps a deliberate dark choice on reopening", () => {
    const first = renderHook(() => useTheme());
    act(() => first.result.current.toggle());
    expect(localStorage.getItem("pw-theme")).toBe("dark");
    first.unmount();
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("dark");
    expect(document.documentElement).toHaveClass("dark");
  });
  it("uses light for an invalid saved preference", () => {
    localStorage.setItem("pw-light-default-applied", "1");
    localStorage.setItem("pw-theme", "invalid");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");
  });
  it("switches an old saved dark default to light once", () => {
    localStorage.setItem("pw-theme", "dark");
    document.documentElement.classList.add("dark");
    const { result } = renderHook(() => useTheme());
    expect(result.current.theme).toBe("light");
    expect(document.documentElement).not.toHaveClass("dark");
    expect(localStorage.getItem("pw-theme")).toBe("light");
    expect(localStorage.getItem("pw-light-default-applied")).toBe("1");
  });
});