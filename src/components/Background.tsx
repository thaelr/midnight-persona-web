import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {config} from '../lib/config';

const mobileWidth = '(max-width: 600px)';
const prefersStatic = matchMedia('(prefers-reduced-motion: reduce)');
const connection = (navigator as Navigator & {connection?: EventTarget & {saveData?: boolean}}).connection;
const staticRequested = () => prefersStatic.matches || Boolean(connection?.saveData);

type ClipProps = {
  kind: 'intro' | 'ambient';
  src: string;
  active: boolean;
  suspended: boolean;
  visible: boolean;
  onFrame: () => void;
  onEmpty: () => void;
  onError: () => void;
  onApproachingEnd?: () => void;
  onEnded?: () => void;
  onFaded?: () => void;
};

function BackgroundClip({kind, src, active, suspended, visible, onFrame, onEmpty, onError, onApproachingEnd, onEnded, onFaded}: ClipProps) {
  const ref = useRef<HTMLVideoElement>(null);
  const resumeTime = useRef(0);
  const failure = useRef(onError);
  failure.current = onError;

  useLayoutEffect(() => {
    const video = ref.current!;
    if (suspended) {
      video.pause();
      video.preload = 'none';
      // An in-flight range can otherwise continue downloading behind an opaque dialogue.
      if (video.networkState === video.NETWORK_LOADING && video.getAttribute('src')) {
        if (video.readyState >= video.HAVE_METADATA) resumeTime.current = video.currentTime;
        video.removeAttribute('src');
        video.load();
      }
      return;
    }
    video.preload = active ? 'auto' : 'metadata';
    if (video.getAttribute('src') !== src) video.setAttribute('src', src);
    if (!active) return;
    let disposed = false;
    const play = () => {
      if (resumeTime.current > 0) {
        video.currentTime = resumeTime.current;
        resumeTime.current = 0;
      }
      void video.play().catch((error: DOMException) => {
        if (!disposed && error.name !== 'AbortError') failure.current();
      });
    };
    if (resumeTime.current && video.readyState < video.HAVE_METADATA) {
      video.addEventListener('loadedmetadata', play, {once: true});
    } else play();
    return () => { disposed = true; video.removeEventListener('loadedmetadata', play); };
  }, [active, suspended, src]);

  return <video ref={ref} data-background={kind} className={visible ? 'visible' : ''}
    muted playsInline loop={kind === 'ambient'} preload="none" onEmptied={onEmpty}
    onPlaying={e => {
      const video = e.currentTarget;
      const decoded = () => {if (!video.paused && video.readyState >= video.HAVE_CURRENT_DATA) onFrame();};
      if (typeof video.requestVideoFrameCallback === 'function') video.requestVideoFrameCallback(decoded);
      else decoded();
    }}
    onError={e => {if (e.currentTarget.hasAttribute('src')) onError();}}
    onTimeUpdate={e => {
      const video = e.currentTarget;
      if (onApproachingEnd && video.duration - video.currentTime < 3) onApproachingEnd();
    }}
    onEnded={onEnded} onTransitionEnd={e => {if (!visible && e.propertyName === 'opacity') onFaded?.();}}/>;
}

export function Background({covered, onReady}: {covered: boolean; onReady: () => void}) {
  const [mobile] = useState(() => matchMedia(mobileWidth).matches);
  const intro = (mobile && config.introVideoMobile) || config.introVideo || config.introVideoMobile;
  const ambient = (mobile && config.ambientVideoMobile) || config.ambientVideo || config.ambientVideoMobile;
  const [staticMode, setStaticMode] = useState(staticRequested);
  const [hidden, setHidden] = useState(() => document.hidden);
  const [phase, setPhase] = useState<'intro'|'ambient'>(intro ? 'intro' : 'ambient');
  const [prepareAmbient, setPrepareAmbient] = useState(false);
  const [introFrame, setIntroFrame] = useState(false);
  const [ambientFrame, setAmbientFrame] = useState(false);
  const [retiredIntro, setRetiredIntro] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const updatePreference = () => setStaticMode(staticRequested());
    const updateVisibility = () => setHidden(document.hidden);
    prefersStatic.addEventListener('change', updatePreference);
    connection?.addEventListener('change', updatePreference);
    document.addEventListener('visibilitychange', updateVisibility);
    return () => {
      prefersStatic.removeEventListener('change', updatePreference);
      connection?.removeEventListener('change', updatePreference);
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);
  const canPlay = !staticMode && !failed;
  const activeSource = phase === 'intro' ? intro : ambient;
  useLayoutEffect(() => {
    if (!covered && (!canPlay || !activeSource)) onReady();
  }, [covered, canPlay, activeSource, onReady]);
  return <div id="ambient-backdrop" className="ambient" aria-hidden="true" data-background-phase={canPlay ? phase : 'static'}>
    <picture><source media={mobileWidth} srcSet="/assets/video/poster-mobile.webp"/>
      <img src="/assets/video/poster-desktop.webp" alt="" fetchPriority="high"/></picture>
    {canPlay && ambient && (prepareAmbient || phase === 'ambient') &&
      <BackgroundClip kind="ambient" src={ambient} active={phase === 'ambient'} suspended={covered || hidden}
        visible={ambientFrame} onFrame={() => {setAmbientFrame(true);onReady();}}
        onEmpty={() => setAmbientFrame(false)} onError={() => setFailed(true)}/>}
    {canPlay && intro && !retiredIntro &&
      <BackgroundClip kind="intro" src={intro} active={phase === 'intro'} suspended={covered || hidden}
        visible={introFrame && !ambientFrame} onFrame={() => {setIntroFrame(true);onReady();}}
        onEmpty={() => setIntroFrame(false)} onError={() => setFailed(true)}
        onApproachingEnd={() => setPrepareAmbient(true)} onEnded={() => setPhase('ambient')}
        onFaded={() => {if (ambientFrame) setRetiredIntro(true);}}/>}
  </div>;
}
