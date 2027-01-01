/**
 * Utilities for compositing the WebGL canvas with 2D overlay canvases (e.g. ASCII effect)
 * so PNG exports match exactly what the user sees in the preview.
 *
 * Three.js post-processing (Bloom, Chromatic Aberration, Film Grain, Adjustments)
 * is applied inside the WebGL pipeline and is therefore already captured by the
 * raw WebGL canvas. Only 2D overlays (ASCII) need compositing here.
 */

export function getOverlayCanvas(): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  return document.querySelector(
    'canvas[data-ascii-overlay="true"]',
  ) as HTMLCanvasElement | null;
}

export function hasActiveOverlay(): boolean {
  const o = getOverlayCanvas();
  return !!(o && o.width > 0 && o.height > 0);
}

/**
 * Draws overlay (if present) on top of an already-drawn 2D context
 * at the given target dimensions.
 */
export function drawOverlayOnto(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): void {
  const overlay = getOverlayCanvas();
  if (!overlay || overlay.width === 0 || overlay.height === 0) return;
  try {
    ctx.drawImage(overlay, 0, 0, width, height);
  } catch {
    // ignore - overlay not ready
  }
}
