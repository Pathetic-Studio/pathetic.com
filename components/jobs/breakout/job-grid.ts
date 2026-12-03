export type JobGridSlot = { x: number; y: number; size: number; labelWidth: number };

/** Four columns, with incomplete rows centred and space reserved for site UI. */
export function jobGridSlots(count: number, width: number, height: number): JobGridSlot[] {
  if (!count) return [];
  const columns = 4, rows = Math.ceil(count / columns);
  const cellWidth = Math.min(1120, Math.max(1, width - (width < 800 ? 32 : 64))) / columns;
  const top = Math.min(140, height * .2), bottom = Math.min(110, height * .22);
  const available = Math.max(80, height - top - bottom);
  const size = Math.max(28, Math.min(170, cellWidth * .72, available / rows - 70));
  const rowHeight = Math.min(240, available / rows, size + 86);
  const startY = top + (available - rows * rowHeight) / 2 + size / 2;
  return Array.from({ length: count }, (_, index) => {
    const row = Math.floor(index / columns), column = index % columns;
    const inRow = Math.min(columns, count - row * columns);
    return { x: width / 2 + (column - (inRow - 1) / 2) * cellWidth,
      y: startY + row * rowHeight, size, labelWidth: cellWidth - 8 };
  });
}
