export const pdfGestureAction = (gesture: {
  dx: number; dy: number; distance: number; duration: number;
  pinched: boolean; cancelled: boolean; startZoom: number; zoom: number; mode: 'whole' | 'width';
}): 'tap' | 'previous' | 'next' | 'none' => {
  if (gesture.cancelled || gesture.pinched) return 'none';
  if (gesture.distance <= 8 && gesture.duration <= 450) return 'tap';
  if (gesture.startZoom !== 1 || gesture.zoom !== 1 || gesture.mode !== 'whole') return 'none';
  if (Math.abs(gesture.dx) > 55 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5)
    return gesture.dx < 0 ? 'next' : 'previous';
  return 'none';
};
