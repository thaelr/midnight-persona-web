export type Composition = 'landscape' | 'portrait';

export function backgroundComposition(width: number, height: number): Composition {
  return width >= height ? 'landscape' : 'portrait';
}

export function bufferedThroughEnd(buffered: TimeRanges, playhead: number, duration: number): boolean {
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(playhead) || playhead < 0 || playhead > duration) return false;
  for (let index = 0; index < buffered.length; index++) {
    const end = buffered.end(index);
    if (buffered.start(index) <= playhead && playhead <= end && end >= duration - .25) return true;
  }
  return false;
}

export function canPrepareAmbient(video: Pick<HTMLVideoElement, 'buffered' | 'currentTime' | 'duration' | 'paused' | 'seeking' | 'readyState' | 'HAVE_FUTURE_DATA'>): boolean {
  return !video.paused && !video.seeking && video.currentTime >= 2 &&
    video.readyState >= video.HAVE_FUTURE_DATA && bufferedThroughEnd(video.buffered, video.currentTime, video.duration);
}
