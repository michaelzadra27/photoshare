import type { CSSProperties } from "react";
import type { Theme } from "../shared/types";

/** Black or white, whichever contrasts more. The better one is always at least 4.5:1. */
export function inkFor(hex: string): "#000000" | "#ffffff" {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? "#000000" : "#ffffff";
}

function patternStyle(theme: Theme): CSSProperties {
  const line = inkFor(theme.background) === "#000000" ? "rgb(0 0 0 / 0.13)" : "rgb(255 255 255 / 0.16)";
  switch (theme.pattern) {
    case "stripes":
      return { backgroundImage: `repeating-linear-gradient(45deg, ${line} 0 12px, transparent 12px 24px)` };
    case "dots":
      return { backgroundImage: `radial-gradient(${line} 4px, transparent 4.5px)`, backgroundSize: "22px 22px" };
    case "grid":
      return {
        backgroundImage: `linear-gradient(${line} 1px, transparent 1px), linear-gradient(90deg, ${line} 1px, transparent 1px)`,
        backgroundSize: "20px 20px",
      };
    case "checks":
      return { backgroundImage: `repeating-conic-gradient(${line} 0 25%, transparent 0 50%)`, backgroundSize: "40px 40px" };
    case "none":
      return {};
  }
}

const FALLBACK: Record<Theme["font"], string> = {
  Arial: "Helvetica, sans-serif",
  Verdana: "Geneva, sans-serif",
  Georgia: "serif",
  "Times New Roman": "Times, serif",
  "Courier New": "Courier, monospace",
  "Comic Sans MS": '"Comic Sans", "Chalkboard SE", cursive',
};

/** Re-points the app's own color variables, so everything inside a profile follows its theme. */
export function themeStyle(theme: Theme, imageUrl?: string): CSSProperties {
  const ink = inkFor(theme.box);
  const image: CSSProperties = imageUrl
    ? theme.imageFit === "cover"
      ? { backgroundImage: `url("${imageUrl}")`, backgroundSize: "cover", backgroundPosition: "center", backgroundAttachment: "fixed" }
      : { backgroundImage: `url("${imageUrl}")`, backgroundSize: "300px auto" }
    : patternStyle(theme);
  return {
    "--surface": theme.box,
    "--ink": ink,
    "--muted": ink,
    "--link": ink,
    "--line": `color-mix(in srgb, ${ink} 30%, ${theme.box})`,
    "--field-line": ink,
    "--soft": `color-mix(in srgb, ${ink} 12%, ${theme.box})`,
    "--bar": theme.bar,
    "--on-bar": inkFor(theme.bar),
    "--button-line": ink,
    colorScheme: ink === "#000000" ? "light" : "dark",
    color: ink,
    fontFamily: `"${theme.font}", ${FALLBACK[theme.font]}`,
    backgroundColor: theme.background,
    ...image,
  } as CSSProperties;
}

export const PRESETS: Record<string, Pick<Theme, "background" | "box" | "bar" | "pattern">> = {
  Plain: { background: "#e9ebee", box: "#ffffff", bar: "#23272e", pattern: "none" },
  "Classic blue": { background: "#c3d4ea", box: "#ffffff", bar: "#2f5fa8", pattern: "none" },
  Midnight: { background: "#0b1026", box: "#161d3d", bar: "#e0b23c", pattern: "dots" },
  "Hot pink": { background: "#ff5fa8", box: "#fff0f7", bar: "#a80f5c", pattern: "stripes" },
  Backyard: { background: "#7fae62", box: "#f7fbea", bar: "#2f5a22", pattern: "checks" },
  Terminal: { background: "#000000", box: "#0a140a", bar: "#35d04f", pattern: "grid" },
};
