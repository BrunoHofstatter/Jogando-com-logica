export interface Rect { left: number; top: number; width: number; height: number }
const round = (n: number) => Math.round(n * 10) / 10;
const point = (x: number, y: number) => `${round(x)} ${round(y)}`;

/** Scene-local coordinates; no nonuniform SVG scaling or percentage stroke units. */
export function arrowPath(from: Rect, to: Rect, gap: number): string | null {
  if (from.width <= 0 || from.height <= 0 || to.width <= 0 || to.height <= 0) return null;
  const sx = from.left + from.width / 2, sy = from.top + from.height / 2;
  const tx = to.left + to.width / 2, ty = to.top + to.height / 2;
  // Sending to the same board needs a loop, rather than a zero-length line.
  if (from.left >= to.left && from.top >= to.top && from.left + from.width <= to.left + to.width && from.top + from.height <= to.top + to.height) {
    const right = to.left + to.width, endY = to.top + to.height * .22;
    const outside = right + Math.max(gap * 4, to.width * .16);
    return `M ${point(from.left + from.width + gap, sy)} C ${point(outside, sy)} ${point(outside, endY)} ${point(right + gap, endY)}`;
  }
  const dx = tx - sx, dy = ty - sy, length = Math.hypot(dx, dy);
  if (!length) return null;
  const edgeDistance = (rect: Rect) => Math.min(dx ? rect.width * length / (2 * Math.abs(dx)) : Infinity, dy ? rect.height * length / (2 * Math.abs(dy)) : Infinity);
  const start = edgeDistance(from) + gap, end = length - edgeDistance(to) - gap;
  if (end <= start) return null;
  return `M ${point(sx + dx / length * start, sy + dy / length * start)} L ${point(sx + dx / length * end, sy + dy / length * end)}`;
}
/** Keep the primary popup near its subject on each layout axis. */
export function popupSides(board: number, opposite = false): string[] {
  const left = board % 3 !== 2;
  const above = board < 6;
  return [(opposite ? !left : left) ? "left" : "right", (opposite ? !above : above) ? "above" : "below"];
}
