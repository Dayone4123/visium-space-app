export interface ZoomView { zoom: number; x: number; y: number }
export interface ZoomBounds { width: number; height: number; contentWidth: number; contentHeight: number }
export const boundZoom = (view: ZoomView, bounds: ZoomBounds): ZoomView => {
  const x = Math.max(0, (bounds.contentWidth * view.zoom - bounds.width) / 2);
  const y = Math.max(0, (bounds.contentHeight * view.zoom - bounds.height) / 2);
  return { zoom: view.zoom, x: Math.max(-x, Math.min(x, view.x)), y: Math.max(-y, Math.min(y, view.y)) };
};
export const zoomAround = (view: ZoomView, zoom: number, from: { x: number; y: number }, to: { x: number; y: number }, bounds: ZoomBounds): ZoomView =>
  boundZoom({ zoom, x: to.x - bounds.width / 2 - (from.x - bounds.width / 2 - view.x) * zoom / view.zoom,
    y: to.y - bounds.height / 2 - (from.y - bounds.height / 2 - view.y) * zoom / view.zoom }, bounds);
