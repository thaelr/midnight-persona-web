import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {config} from '../lib/config';
import {backgroundComposition, bufferedThroughEnd, canPrepareAmbient} from '../lib/backgroundVideo';

const prefersStatic = matchMedia('(prefers-reduced-motion: reduce)');
const connection = (navigator as Navigator & {connection?: EventTarget & {saveData?: boolean}}).connection;
const staticRequested = () => prefersStatic.matches || Boolean(connection?.saveData);
const viewportComposition = () => backgroundComposition(innerWidth, innerHeight);
const sourceFor = (portrait: boolean, landscapeSource?: string, portraitSource?: string) =>
  (portrait ? portraitSource || landscapeSource : landscapeSource || portraitSource) || '';

type ClipProps = {
  kind: 'intro' | 'ambient';
  src: string;
  active: boolean;
  preload: boolean;
  suspended: boolean;
  visible: boolean;
  onFrame: () => void;
  onEmpty: () => void;
  onError: (autoplayDenied: boolean) => void;
  onBuffer?: (video: HTMLVideoElement, playing: boolean) => void;
  onEnded?: () => void;
  onFaded?: () => void;
};

function BackgroundClip(props: ClipProps) {
  const {kind, src, active, preload, suspended, visible, onFaded} = props;
  const ref = useRef<HTMLVideoElement>(null);
  const resumeTime = useRef<number | null>(null);
  const callbacks = useRef(props);
  useLayoutEffect(() => { callbacks.current = props; });

  useLayoutEffect(() => {
    const video = ref.current!;
    if (suspended) {
      video.pause();
      video.preload = 'none';
      if ((active || preload) && video.networkState === video.NETWORK_LOADING && video.hasAttribute('src')) {
        if (active && video.readyState >= video.HAVE_METADATA) resumeTime.current ??= video.currentTime;
        video.removeAttribute('src');
        video.load();
        callbacks.current.onEmpty();
      }
      return;
    }
    if (!active && !preload) {
      // The outgoing intro holds its last frame until the ambient fades in.
      video.pause();
      return;
    }

    let disposed = false;
    let playingIntent = false;
    let reportedFrame = false;
    let frame: number | undefined;
    let cancelFrame: ((id: number) => void) | undefined;
    const live = () => !disposed && !document.hidden && !staticRequested() && video.getAttribute('src') === src;
    const buffer = (event?: Event) => {
      if (event?.type === 'waiting') playingIntent = false;
      if (live()) callbacks.current.onBuffer?.(video, playingIntent);
    };
    const error = () => { if (live()) callbacks.current.onError(false); };
    const ended = () => { if (live() && active && video.ended) callbacks.current.onEnded?.(); };
    const playing = () => {
      playingIntent = true;
      buffer();
      if (!live() || !active || reportedFrame || frame !== undefined) return;
      const decoded = () => {
        frame = undefined;
        if (!live() || video.paused || video.seeking || video.readyState < video.HAVE_CURRENT_DATA) return;
        reportedFrame = true;
        callbacks.current.onFrame();
      };
      if (typeof video.requestVideoFrameCallback === 'function') {
        cancelFrame = id => video.cancelVideoFrameCallback?.(id);
        frame = video.requestVideoFrameCallback(decoded);
      } else {
        cancelFrame = cancelAnimationFrame;
        frame = requestAnimationFrame(decoded);
      }
    };
    const play = () => {
      if (!live()) return;
      resumeTime.current = null;
      if (video.ended && kind === 'intro') {
        ended();
        return;
      }
      void video.play().catch((reason: DOMException) => {
        if (live() && reason.name !== 'AbortError') callbacks.current.onError(reason.name === 'NotAllowedError');
      });
    };
    const restore = () => {
      if (!live()) return;
      const time = resumeTime.current;
      if (time !== null && video.currentTime !== time) {
        video.addEventListener('seeked', play, {once: true});
        video.currentTime = time;
        if (video.seeking) return;
        video.removeEventListener('seeked', play);
      }
      play();
    };

    const bufferEvents = ['progress', 'timeupdate', 'waiting', 'stalled', 'canplay'];
    for (const event of bufferEvents) video.addEventListener(event, buffer);
    video.addEventListener('error', error);
    video.addEventListener('playing', playing);
    video.addEventListener('ended', ended);
    video.preload = 'auto';
    if (video.getAttribute('src') !== src) video.setAttribute('src', src);

    if (active) {
      if (resumeTime.current !== null && video.readyState < video.HAVE_METADATA) {
        video.addEventListener('loadedmetadata', restore, {once: true});
      } else restore();
    }
    return () => {
      disposed = true;
      if (frame !== undefined) cancelFrame?.(frame);
      for (const event of bufferEvents) video.removeEventListener(event, buffer);
      video.removeEventListener('error', error);
      video.removeEventListener('playing', playing);
      video.removeEventListener('ended', ended);
      video.removeEventListener('loadedmetadata', restore);
      video.removeEventListener('seeked', play);
    };
  }, [active, kind, preload, suspended, src]);

  useLayoutEffect(() => {
    const video = ref.current!;
    return () => queueMicrotask(() => {
      // StrictMode replays effects without removing the video element.
      if (video.isConnected) return;
      video.pause();
      if (video.hasAttribute('src')) {
        video.removeAttribute('src');
        video.load();
      }
    });
  }, []);

  return <video ref={ref} data-background={kind} className={visible ? 'visible' : ''}
    muted playsInline loop={kind === 'ambient'} preload="none"
    onTransitionEnd={e => {if (!visible && e.propertyName === 'opacity') onFaded?.();}}/>;
}

export function Background({covered, onReady}: {covered: boolean; onReady: () => void}) {
  const [composition, setComposition] = useState(viewportComposition);
  const [staticMode, setStaticMode] = useState(staticRequested);
  const [posterComposition, setPosterComposition] = useState(viewportComposition);
  const [hidden, setHidden] = useState(() => document.hidden);
  const portrait = composition === 'portrait';
  const intro = sourceFor(portrait, config.introVideo, config.introVideoMobile);
  const ambient = sourceFor(portrait, config.ambientVideo, config.ambientVideoMobile);
  const [phase, setPhase] = useState<'intro'|'ambient'>(intro && !staticMode ? 'intro' : 'ambient');
  const [preparation, setPreparation] = useState<'idle'|'loading'|'ready'|'spent'>('idle');
  const [introFrame, setIntroFrame] = useState(false);
  const [ambientFrame, setAmbientFrame] = useState('');
  const [retiredIntro, setRetiredIntro] = useState(staticMode);
  const [failed, setFailed] = useState(false);
  const suspended = covered || hidden;
  const wasSuspended = useRef(suspended);
  const activeSource = phase === 'intro' ? intro : ambient;
  const canPlay = !staticMode && !failed && Boolean(activeSource);
  const showAmbient = Boolean(ambient && ambientFrame === ambient);
  const showPosterComposition = staticMode ? posterComposition : composition;
  const poster = sourceFor(showPosterComposition === 'portrait',
    config.backgroundPoster || '/assets/video/poster-desktop.webp',
    config.backgroundPosterMobile || '/assets/video/poster-mobile.webp');

  // Choose the next source before any video effect can resume the old one.
  if (!suspended && wasSuspended.current && phase === 'ambient' && (retiredIntro || !intro || showAmbient)) {
    const next = viewportComposition();
    if (next !== composition) {
      setComposition(next);
      setRetiredIntro(true);
    }
  }
  useLayoutEffect(() => { wasSuspended.current = suspended; }, [suspended]);

  useEffect(() => {
    const updatePreference = () => {
      const next = staticRequested();
      setStaticMode(next);
      if (next) {
        setPosterComposition(viewportComposition());
        setPhase('ambient');
        setRetiredIntro(true);
        setIntroFrame(false);
        setAmbientFrame('');
      } else if (!document.hidden && !covered) {
        setComposition(viewportComposition());
      }
    };
    const updateVisibility = () => setHidden(document.hidden);
    prefersStatic.addEventListener('change', updatePreference);
    connection?.addEventListener('change', updatePreference);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      prefersStatic.removeEventListener('change', updatePreference);
      connection?.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, [covered]);
  useEffect(() => {
    if (!staticMode) return;
    const resize = () => setPosterComposition(viewportComposition());
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [staticMode]);
  useLayoutEffect(() => {
    if (!suspended && !canPlay) onReady();
  }, [suspended, canPlay, onReady]);

  const updateIntroBuffer = (video: HTMLVideoElement, playing: boolean) => {
    if (canPrepareAmbient(video)) {
      if (playing) setPreparation(previous => previous === 'idle' ? 'loading' : previous);
    } else if (!video.paused && !video.seeking && video.currentTime >= 2 && video.duration - video.currentTime > .25) {
      setPreparation(previous => previous === 'loading' ? 'spent' : previous);
    }
  };

  return <div id="ambient-backdrop" className="ambient" aria-hidden="true" data-background-phase={canPlay ? phase : 'static'}>
    <img src={poster} alt="" fetchPriority="high"/>
    {canPlay && ambient && (phase === 'ambient' || preparation === 'loading' || preparation === 'ready') &&
      <BackgroundClip key={`ambient:${ambient}`} kind="ambient" src={ambient} active={phase === 'ambient'} preload={phase === 'intro'} suspended={suspended}
        visible={phase === 'ambient' && showAmbient} onFrame={() => {setAmbientFrame(ambient);onReady();}}
        onEmpty={() => {
          setAmbientFrame('');
          if (phase === 'intro') setPreparation(previous => previous === 'ready' ? 'loading' : previous);
        }} onError={() => {
          if (phase === 'intro') setPreparation('spent');
          else setFailed(true);
        }}
        onBuffer={phase === 'intro' ? video => {
          if (bufferedThroughEnd(video.buffered, 0, video.duration)) {
            setPreparation(previous => previous === 'loading' ? 'ready' : previous);
          }
        } : undefined}/>}
    {canPlay && intro && !retiredIntro && (phase === 'intro' || introFrame) &&
      <BackgroundClip key={`intro:${intro}`} kind="intro" src={intro} active={phase === 'intro'} preload={false} suspended={suspended}
        visible={introFrame && !showAmbient} onFrame={() => {setIntroFrame(true);onReady();}}
        onEmpty={() => setIntroFrame(false)} onError={autoplayDenied => {
          if (autoplayDenied) setFailed(true);
          else {setRetiredIntro(true);setIntroFrame(false);setPhase('ambient');}
        }}
        onBuffer={ambient && phase === 'intro' ? updateIntroBuffer : undefined}
        onEnded={() => setPhase('ambient')}
        onFaded={() => {if (showAmbient) setRetiredIntro(true);}}/>}
  </div>;
}
