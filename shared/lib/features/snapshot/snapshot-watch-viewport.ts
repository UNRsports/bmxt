/**
 * EN: Pure viewport / scroller intersection used by snapshot-watch visible-text extract.
 * JA: snapshot watch の可視テキスト抽出が使う、ビューポートとスクローラの交差判定。
 */

export type SnapshotWatchRect = {
  top: number
  right: number
  bottom: number
  left: number
  width: number
  height: number
}

export function snapshotWatchRectsOverlap(left: SnapshotWatchRect, right: SnapshotWatchRect): boolean {
  if (left.width === 0 && left.height === 0) {
    return false
  }
  return left.bottom > right.top && left.top < right.bottom && left.right > right.left && left.left < right.right
}

export function snapshotWatchRectVisibleInViewport(
  rect: SnapshotWatchRect,
  viewportWidth: number,
  viewportHeight: number
): boolean {
  if (rect.width === 0 && rect.height === 0) {
    return false
  }
  if (rect.bottom <= 0 || rect.top >= viewportHeight || rect.right <= 0 || rect.left >= viewportWidth) {
    return false
  }
  return true
}

export function snapshotWatchRectInVisibleRange(
  rect: SnapshotWatchRect,
  viewportWidth: number,
  viewportHeight: number,
  scrollerRect: SnapshotWatchRect | null
): boolean {
  if (!snapshotWatchRectVisibleInViewport(rect, viewportWidth, viewportHeight)) {
    return false
  }
  if (!scrollerRect) {
    return true
  }
  return snapshotWatchRectsOverlap(rect, scrollerRect)
}
