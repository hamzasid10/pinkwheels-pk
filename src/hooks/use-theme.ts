import { useEffect, useState } from "react";

const KEY = "pw-theme";
export type Theme = "light" | "dark";

function apply(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

function savedTheme(): Theme {
  const stored = localStorage.getItem(KEY) as Theme | null;
  if (stored === "dark" || stored === "light") return stored;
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
