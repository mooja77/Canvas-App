import { useEffect, useRef, useState } from 'react';

function IconSvg({ d, className }: { d: string; className: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={1.75}
      stroke="currentColor"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

const ICON_PATHS = {
  play: 'M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z',
  pause: 'M15.75 5.25v13.5m-7.5-13.5v13.5',
  folder:
    'M2.25 12.75V12A2.25 2.25 0 0 1 4.5 9.75h15A2.25 2.25 0 0 1 21.75 12v.75m-8.69-6.44-2.12-2.12a1.5 1.5 0 0 0-1.061-.44H4.5A2.25 2.25 0 0 0 2.25 6v12a2.25 2.25 0 0 0 2.25 2.25h15A2.25 2.25 0 0 0 21.75 18V9a2.25 2.25 0 0 0-2.25-2.25h-5.379a1.5 1.5 0 0 1-1.06-.44Z',
  doc: 'M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z',
  table:
    'M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 0 1-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0 1 12 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25',
} as const;

interface ProductScreenshotProps {
  stem: string;
  alt: string;
  width?: number;
  height?: number;
  priority?: boolean;
  sizes?: string;
  className?: string;
}

export function ProductScreenshot({
  stem,
  alt,
  width = 1600,
  height = 1000,
  priority = false,
  sizes = '(min-width: 1024px) 640px, calc(100vw - 32px)',
  className = '',
}: ProductScreenshotProps) {
  return (
    <picture>
      <source
        type="image/webp"
        srcSet={`/product/${stem}-800.webp 800w, /product/${stem}-1600.webp 1600w`}
        sizes={sizes}
      />
      <img
        src={`/product/${stem}-1600.webp`}
        width={width}
        height={height}
        {...(priority ? { fetchpriority: 'high' } : { loading: 'lazy' })}
        decoding="async"
        alt={alt}
        className={`block w-full h-auto ${className}`}
      />
    </picture>
  );
}

interface ProductClipProps {
  videoSrc: string;
  posterStem: string;
  alt: string;
  label: string;
  priority?: boolean;
  className?: string;
}

/**
 * Looping real-app video clip with crisp WebP poster fallback, accessible
 * play/pause control, and automatic prefers-reduced-motion handling.
 */
export function ProductClip({ videoSrc, posterStem, alt, label, priority = false, className = '' }: ProductClipProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [playing, setPlaying] = useState(true);
  const [shouldLoadVideo, setShouldLoadVideo] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const apply = (matches: boolean) => {
      setReducedMotion(matches);
      if (matches) {
        setPlaying(false);
        videoRef.current?.pause();
      }
    };
    apply(mq.matches);
    const handler = (event: MediaQueryListEvent) => apply(event.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  useEffect(() => {
    if (reducedMotion || videoFailed || shouldLoadVideo || typeof window === 'undefined') return;
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;

    if (priority) {
      let idleId: number | undefined;
      let timerId: ReturnType<typeof setTimeout> | undefined;
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      };
      const schedule = () => {
        if (typeof win.requestIdleCallback === 'function') {
          idleId = win.requestIdleCallback(() => setShouldLoadVideo(true), { timeout: 2000 });
        } else {
          timerId = setTimeout(() => setShouldLoadVideo(true), 1500);
        }
      };
      if (document.readyState === 'complete') {
        schedule();
      } else {
        window.addEventListener('load', schedule, { once: true });
      }
      return () => {
        window.removeEventListener('load', schedule);
        if (idleId !== undefined && typeof win.cancelIdleCallback === 'function') {
          win.cancelIdleCallback(idleId);
        }
        if (timerId !== undefined) clearTimeout(timerId);
      };
    }

    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldLoadVideo(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [priority, reducedMotion, shouldLoadVideo, videoFailed]);

  const togglePlayback = () => {
    if (!shouldLoadVideo) {
      setShouldLoadVideo(true);
      setPlaying(true);
      return;
    }
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play();
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const showingPlaying = playing && shouldLoadVideo;

  const poster = (
    <ProductScreenshot
      stem={posterStem}
      alt={alt}
      priority={priority}
      sizes="(min-width: 1024px) 1040px, calc(100vw - 32px)"
    />
  );

  if (videoFailed || reducedMotion) {
    return <div className={`relative overflow-hidden ${className}`}>{poster}</div>;
  }

  const webmSrc = videoSrc.endsWith('.mp4') ? videoSrc.replace(/\.mp4$/, '.webm') : undefined;
  const pauseTopRight = import.meta.env.VITE_VIDEO_PAUSE_TOP_RIGHT_ENABLED === 'true';

  return (
    <div ref={containerRef} className={`relative overflow-hidden ${className}`}>
      <div aria-hidden={videoReady ? true : undefined}>{poster}</div>
      {shouldLoadVideo && (
        <video
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          preload="none"
          aria-label={alt}
          onCanPlay={() => setVideoReady(true)}
          onError={() => setVideoFailed(true)}
          className={`absolute inset-0 block h-full w-full object-cover transition-opacity duration-200 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {webmSrc && <source src={webmSrc} type="video/webm" />}
          <source src={videoSrc} type="video/mp4" />
        </video>
      )}
      <button
        type="button"
        onClick={togglePlayback}
        aria-label={showingPlaying ? `Pause ${label}` : `Play ${label}`}
        aria-pressed={!showingPlaying}
        className={
          pauseTopRight
            ? 'absolute top-3 right-3 inline-flex items-center justify-center gap-1.5 min-h-11 min-w-11 px-3 rounded-full bg-ink-950/85 hover:bg-ink-950 text-white text-xs font-medium ring-1 ring-white/20 shadow-md transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2'
            : `
          absolute bottom-3 right-3
          inline-flex items-center justify-center gap-1.5
          min-h-[44px] min-w-[44px] px-3
          rounded-full
          bg-ink-950/85 hover:bg-ink-950
          text-white text-xs font-medium
          ring-1 ring-white/20 shadow-md
          transition-colors duration-150
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ochre-400 focus-visible:ring-offset-2
        `
        }
      >
        {showingPlaying ? (
          <>
            <IconSvg d={ICON_PATHS.pause} className="h-4 w-4" />
            <span className="hidden sm:inline">Pause</span>
          </>
        ) : (
          <>
            <IconSvg d={ICON_PATHS.play} className="h-4 w-4" />
            <span className="hidden sm:inline">Play</span>
          </>
        )}
      </button>
    </div>
  );
}

/**
 * Clean diagrammatic view of the traditional nested-folder & split-table workflow
 * used in classic desktop qualitative software, placed beside the real QualCanvas
 * spatial canvas for side-by-side comparison.
 */
export function OldWayDiagram() {
  return (
    <div
      role="img"
      aria-label="Diagram of a traditional list-and-folder qualitative coding layout with nested folder trees on the left, a single narrow document in the middle, and cramped coding stripes and rows on the right"
      className="rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-900 overflow-hidden shadow-sm select-none"
    >
      {/* Window chrome */}
      <div className="flex items-center justify-between px-3 py-2 bg-gray-200/90 dark:bg-gray-800 border-b border-gray-300 dark:border-gray-700 text-[11px] font-medium text-gray-600 dark:text-gray-300">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full bg-gray-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-gray-400/70" />
          <span className="h-2.5 w-2.5 rounded-full bg-gray-400/70" />
        </div>
        <span>Project_Final_v4.nvp</span>
        <span className="text-gray-600 dark:text-gray-300">Desktop</span>
      </div>

      {/* Rigid 3-pane split */}
      <div className="grid grid-cols-[120px_minmax(0,1fr)_76px] sm:grid-cols-[150px_minmax(0,1fr)_96px] min-h-[250px] sm:min-h-[290px] text-xs">
        {/* Pane 1: Nested folders */}
        <div className="border-r border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/80 p-2.5 space-y-1.5 text-gray-600 dark:text-gray-400">
          <div className="flex items-center gap-1.5 font-semibold text-gray-700 dark:text-gray-300">
            <IconSvg d={ICON_PATHS.folder} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Data</span>
          </div>
          <div className="pl-3 flex items-center gap-1.5">
            <IconSvg d={ICON_PATHS.doc} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">P01.docx</span>
          </div>
          <div className="pl-3 flex items-center gap-1.5">
            <IconSvg d={ICON_PATHS.doc} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">P02.docx</span>
          </div>
          <div className="pl-3 flex items-center gap-1.5">
            <IconSvg d={ICON_PATHS.doc} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">P03.docx</span>
          </div>
          <div className="pt-2 flex items-center gap-1.5 font-semibold text-gray-700 dark:text-gray-300">
            <IconSvg d={ICON_PATHS.folder} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Nodes</span>
          </div>
          <div className="pl-3 space-y-1 text-[11px]">
            <div className="truncate">Access_Friction</div>
            <div className="pl-2 truncate">Callback_delay</div>
            <div className="pl-2 truncate">Call_surge</div>
            <div className="truncate">Workarounds</div>
            <div className="pl-2 truncate">Shared_notes</div>
          </div>
          <div className="pt-2 flex items-center gap-1.5">
            <IconSvg d={ICON_PATHS.table} className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Memos (hidden)</span>
          </div>
        </div>

        {/* Pane 2: Single document + bottom code table */}
        <div className="flex flex-col border-r border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950">
          <div className="px-3 py-1.5 border-b border-gray-200 dark:border-gray-800 text-[11px] font-medium text-gray-500 dark:text-gray-400">
            P01.docx (1 document open)
          </div>
          <div className="p-3 space-y-2 text-[11px] leading-relaxed text-gray-600 dark:text-gray-400 flex-1">
            <p>Between eight and ten the phones never stop ringing. Patients wait up to three hours for a callback.</p>
            <p className="bg-gray-200/80 dark:bg-gray-800 px-1 py-0.5 rounded">
              We try to leave short shared notes on the patient record so the duty nurse can step in.
            </p>
            <p>When someone calls back a second time, you can hear the anxiety...</p>
          </div>
          <div className="border-t border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900 px-2.5 py-2 text-[10px] text-gray-500 dark:text-gray-400">
            <div className="grid grid-cols-3 font-semibold border-b border-gray-200 dark:border-gray-800 pb-1 mb-1">
              <span>Node</span>
              <span>Files</span>
              <span>Refs</span>
            </div>
            <div className="grid grid-cols-3 py-0.5">
              <span className="truncate">Callback_delay</span>
              <span>3</span>
              <span>3</span>
            </div>
            <div className="grid grid-cols-3 py-0.5">
              <span className="truncate">Shared_notes</span>
              <span>2</span>
              <span>2</span>
            </div>
          </div>
        </div>

        {/* Pane 3: Cramped margin stripes */}
        <div className="bg-gray-50 dark:bg-gray-900/60 p-2 flex flex-col justify-between text-[10px] text-gray-500 dark:text-gray-400">
          <div className="font-semibold text-center border-b border-gray-200 dark:border-gray-800 pb-1">Stripes</div>
          <div className="flex-1 flex items-stretch justify-center gap-2 py-3" aria-hidden="true">
            <div className="w-1.5 rounded-full bg-amber-500/70 my-2" />
            <div className="w-1.5 rounded-full bg-sky-500/70 my-8" />
            <div className="w-1.5 rounded-full bg-rose-500/70 mt-14 mb-2" />
            <div className="w-1.5 rounded-full bg-gray-400/50 my-4" />
          </div>
          <div className="text-center truncate">4 hidden</div>
        </div>
      </div>
    </div>
  );
}
