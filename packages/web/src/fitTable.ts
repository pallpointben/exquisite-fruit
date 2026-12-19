/** Matches the desktop breakpoint and column widths in game.css. */
const DESKTOP_MIN_WIDTH = 900;
const PHONE_MAX_WIDTH = 480;
const PHONE_PADDING = 16;
/** Table radius per pixel of window width, from the mockup (390px phone, 1280px desktop). */
const PHONE_RADIUS_RATIO = 480 / 390;
const DESKTOP_RADIUS_RATIO = 1500 / 1280;

/**
 * Sizes the round table, which rises from the bottom of the window, so the
 * whole content column sits on it: --tr is its radius, and --tp is how far
 * above the window's bottom edge the column must end to clear the curve.
 * --col is the desktop column width, which keeps the sheet's proportions as
 * rows shrink in short windows.
 */
function fit() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const desktop = width >= DESKTOP_MIN_WIDTH;
  const row = Math.min(Math.max((height - 226) / 8, 34), 60);
  const column = Math.min(Math.max(row * 9, 420), 540);
  const half = desktop ? column / 2 : Math.min(width, PHONE_MAX_WIDTH) / 2 - PHONE_PADDING;
  // Smallest circle tangent to the bottom edge that still covers the column's top corners.
  const needed = (half * half + height * height) / (2 * height);
  const radius = Math.ceil(Math.max(width * (desktop ? DESKTOP_RADIUS_RATIO : PHONE_RADIUS_RATIO), needed + 8));
  const clearance = Math.ceil(radius - Math.sqrt(radius * radius - half * half)) + 6;
  const root = document.documentElement.style;
  root.setProperty("--vh", `${height}px`);
  root.setProperty("--tr", `${radius}px`);
  root.setProperty("--tp", `${clearance}px`);
  root.setProperty("--col", `${column}px`);
}

export function fitTable() {
  fit();
  window.addEventListener("resize", fit);
}
