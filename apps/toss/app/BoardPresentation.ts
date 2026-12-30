/** The same measured visual frame for quick matches and tournament boards. */
export function measureBoardFrame(board: HTMLElement, cells: number): { cellSize: number; boardWidth: number } {
  const wrap = board.parentElement;
  const pixels = (value: string) => Number.parseFloat(value) || 0;
  let available: number;
  if (wrap && wrap.clientWidth > 0) {
    const style = window.getComputedStyle(wrap);
    available = Math.max(0, wrap.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight));
  } else {
    const width = window.innerWidth;
    available = Math.max(0, Math.min(width <= 640 ? 480 : width, width) - (width <= 640 ? 32 : 48));
  }
  const style = window.getComputedStyle(board);
  const chrome = pixels(style.borderLeftWidth) + pixels(style.borderRightWidth) + pixels(style.paddingLeft) + pixels(style.paddingRight) + pixels(style.columnGap) * (cells - 1);
  const cellSize = Math.max(1, Math.min(64, Math.floor(Math.max(0, available - chrome) / cells)));
  return { cellSize, boardWidth: cellSize * cells + chrome };
}
