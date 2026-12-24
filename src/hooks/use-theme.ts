import { useEffect, useState } from "react";

const KEY = "pw-theme";
const LIGHT_DEFAULT_KEY = "pw-light-default-applied";
export type Theme = "light" | "dark";

function apply(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

function savedTheme(): Theme {
  try {
    if (localStorage.getItem(LIGHT_DEFAULT_KEY) !== "1") {
      localStorage.setItem(KEY, "light");
      localStorage.setItem(LIGHT_DEFAULT_KEY, "1");
      return "light";
    }
    const stored = localStorage.getItem(KEY);
    if (stored === "dark" || stored === "light") return stored;
  } catch {
    return "light";
  }
  return "light";
}

/** Theme preference, persisted per device, with light mode as the default. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    const t = savedTheme();
    setTheme(t);
    apply(t);
  }, []);
  function toggle() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    localStorage.setItem(KEY, next);
    apply(next);
  }
  return { theme, toggle };
}
