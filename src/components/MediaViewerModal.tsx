import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize2,
  ExternalLink,
  ZoomIn,
  ZoomOut,
  Download,
} from 'lucide-react';
import type { ScannedEntry } from '../types/flashmaster';
import { formatBytes } from '../utils/fileClassification';

interface MediaViewerModalProps {
  entry: ScannedEntry | null;
  onClose: () => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({ entry, onClose }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Media player states
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);

  // Image states
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);

  useEffect(() => {
    let activeUrl: string | null = null;
    let cancelled = false;

    async function loadMedia() {
      if (!entry || entry.kind !== 'file') return;
      setLoading(true);
      setError(null);
      setPlaying(false);
      setCurrentTime(0);
      setDuration(0);
      setPlaybackRate(1);
      setZoom(1);
      setRotation(0);

      try {
        const file = await (entry.handle as FileSystemFileHandle).getFile();
        if (cancelled) return;
        activeUrl = URL.createObjectURL(file);
        setObjectUrl(activeUrl);
        setMimeType(file.type || '');
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'تعذر تحميل الملف للتشغيل.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadMedia();

    return () => {
      cancelled = true;
      if (activeUrl) URL.revokeObjectURL(activeUrl);
      setObjectUrl(null);
    };
  }, [entry]);

  if (!entry) return null;

  const isImage = entry.category === 'images';
  const isVideo = entry.category === 'videos';
  const isAudio = entry.category === 'audio';

  const formatTime = (sec: number) => {
    if (!Number.isFinite(sec) || sec < 0) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const togglePlay = async () => {
    const el = mediaRef.current;
    if (!el) return;
    if (el.paused) {
      await el.play().catch(() => {});
      setPlaying(true);
    } else {
      el.pause();
      setPlaying(false);
    }
  };

  const seekBy = (delta: number) => {
    const el = mediaRef.current;
    if (!el) return;
    el.currentTime = Math.min(Math.max(0, el.currentTime + delta), el.duration || el.currentTime + delta);
    setCurrentTime(el.currentTime);
  };

  const changeSpeed = (rate: number) => {
    setPlaybackRate(rate);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = rate;
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    if (mediaRef.current) mediaRef.current.muted = next;
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    setMuted(val === 0);
    if (mediaRef.current) {
      mediaRef.current.volume = val;
      mediaRef.current.muted = val === 0;
    }
  };

  const handleFullscreen = () => {
    if (containerRef.current?.requestFullscreen) {
      void containerRef.current.requestFullscreen();
    }
  };

  const handlePopOutWindow = () => {
    if (!objectUrl) return;
    const popup = window.open('', '_blank', 'width=960,height=640,resizable=yes');
    if (!popup) return;
    const safeTitle = entry.name.replace(/[<>&"]/g, '');
    const doc = popup.document;
    doc.open();
    doc.write(`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${safeTitle} — FlashMaster Pro</title>
<style>
  body { margin:0; background:#061433; color:#f8fafc; font-family:system-ui,sans-serif; display:flex; flex-direction:column; height:100vh; }
  header { padding:12px 16px; background:rgba(14,42,105,0.65); border-bottom:1px solid rgba(255,255,255,0.18); display:flex; justify-content:space-between; align-items:center; }
  main { flex:1; display:flex; align-items:center; justify-content:center; padding:16px; overflow:auto; }
  video, img { max-width:100%; max-height:100%; border-radius:12px; }
  audio { width:min(540px, 95%); }
  .controls { padding:12px 16px; background:rgba(10,32,84,0.75); border-top:1px solid rgba(255,255,255,0.15); display:flex; flex-wrap:wrap; gap:8px; justify-content:center; align-items:center; }
  button, select { padding:8px 14px; border-radius:8px; border:1px solid rgba(255,255,255,0.25); background:rgba(255,255,255,0.1); color:#fff; cursor:pointer; font-size:14px; }
  button:hover { background:rgba(56,189,248,0.3); }
</style>
</head>
<body>
  <header>
    <strong>${safeTitle}</strong>
    <span>${formatBytes(entry.size)}</span>
  </header>
  <main id="stage"></main>
  <div class="controls" id="ctrl"></div>
</body>
</html>`);
    doc.close();

    const stage = doc.getElementById('stage');
    const ctrl = doc.getElementById('ctrl');
    if (!stage || !ctrl) return;

    if (isImage) {
      const img = doc.createElement('img');
      img.src = objectUrl;
      img.alt = safeTitle;
      stage.appendChild(img);
    } else {
      const media = doc.createElement(isVideo ? 'video' : 'audio');
      media.src = objectUrl;
      media.controls = true;
      media.autoplay = true;
      media.playbackRate = playbackRate;
      stage.appendChild(media);

      const back10 = doc.createElement('button');
      back10.textContent = 'تأخير 10 ثواني (-10s)';
      back10.onclick = () => { media.currentTime = Math.max(0, media.currentTime - 10); };

      const fwd10 = doc.createElement('button');
      fwd10.textContent = 'تقديم 10 ثواني (+10s)';
      fwd10.onclick = () => { media.currentTime = Math.min(media.duration || media.currentTime + 10, media.currentTime + 10); };

      const spd = doc.createElement('select');
      for (const r of SPEEDS) {
        const opt = doc.createElement('option');
        opt.value = String(r);
        opt.textContent = `السرعة ${r}x`;
        if (r === playbackRate) opt.selected = true;
        spd.appendChild(opt);
      }
      spd.onchange = () => { media.playbackRate = Number(spd.value); };

      ctrl.append(back10, fwd10, spd);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-md p-3 sm:p-6">
      <div
        ref={containerRef}
        className="fluent-modal w-full max-w-4xl rounded-2xl p-4 sm:p-6 text-slate-100 flex flex-col max-h-[92vh]"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-3">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white truncate">{entry.name}</h3>
            <p className="text-xs text-sky-200/80 font-mono-tabular">
              {formatBytes(entry.size)} {mimeType ? `· ${mimeType}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {objectUrl && (
              <>
                <button
                  type="button"
                  onClick={handlePopOutWindow}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-300/40 bg-sky-500/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500/35 transition whitespace-nowrap cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  فتح في نافذة منفصلة
                </button>
                <a
                  href={objectUrl}
                  download={entry.name}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20 transition whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  تنزيل
                </a>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="mt-4 flex-1 min-h-[260px] flex items-center justify-center rounded-xl border border-white/15 bg-slate-950/65 overflow-hidden p-3">
          {loading && <div className="text-sm text-sky-200">جاري تجهيز المعاينة من الفلاشة...</div>}
          {error && <div className="text-sm text-rose-300">{error}</div>}

          {!loading && !error && objectUrl && isImage && (
            <img
              src={objectUrl}
              alt={entry.name}
              className="max-h-[60vh] max-w-full object-contain transition-transform duration-200"
              style={{ transform: `scale(${zoom}) rotate(${rotation}deg)` }}
            />
          )}

          {!loading && !error && objectUrl && isVideo && (
            <video
              ref={mediaRef as React.RefObject<HTMLVideoElement>}
              src={objectUrl}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                setDuration(e.currentTarget.duration);
                e.currentTarget.playbackRate = playbackRate;
              }}
              onEnded={() => setPlaying(false)}
              onClick={togglePlay}
              className="max-h-[58vh] w-full rounded-lg cursor-pointer"
            />
          )}

          {!loading && !error && objectUrl && isAudio && (
            <div className="w-full max-w-md text-center space-y-4 py-8">
              <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-2xl bg-sky-500/20 border border-sky-300/35 text-sky-300">
                <Volume2 className="h-10 w-10" />
              </div>
              <div className="text-sm font-bold text-white truncate px-4">{entry.name}</div>
              <audio
                ref={mediaRef as React.RefObject<HTMLAudioElement>}
                src={objectUrl}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  setDuration(e.currentTarget.duration);
                  e.currentTarget.playbackRate = playbackRate;
                }}
                onEnded={() => setPlaying(false)}
              />
            </div>
          )}
        </div>

        {/* Interactive Controls */}
        {!loading && !error && objectUrl && isImage && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20 cursor-pointer"
            >
              <ZoomIn className="h-4 w-4" /> تكبير
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20 cursor-pointer"
            >
              <ZoomOut className="h-4 w-4" /> تصغير
            </button>
            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20 cursor-pointer"
            >
              <RotateCw className="h-4 w-4" /> تدوير 90°
            </button>
            <button
              type="button"
              onClick={() => { setZoom(1); setRotation(0); }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold hover:bg-white/20 cursor-pointer"
            >
              إعادة ضبط
            </button>
          </div>
        )}

        {!loading && !error && objectUrl && (isVideo || isAudio) && (
          <div className="mt-4 space-y-3">
            {/* Timeline Scrubber */}
            <div className="flex items-center gap-3" dir="ltr">
              <span className="text-xs font-mono-tabular text-sky-200 w-12 text-right">
                {formatTime(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.1}
                value={currentTime}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setCurrentTime(val);
                  if (mediaRef.current) mediaRef.current.currentTime = val;
                }}
                className="flex-1 accent-sky-400 cursor-pointer"
              />
              <span className="text-xs font-mono-tabular text-slate-300 w-12">
                {formatTime(duration)}
              </span>
            </div>

            {/* Playback & Speed Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-300 transition cursor-pointer"
                >
                  {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
                  {playing ? 'إيقاف مؤقت' : 'تشغيل'}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-10)}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  تأخير 10ث (-10s)
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(10)}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  تقديم 10ث (+10s)
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="speed-select" className="text-xs text-sky-200">
                    السرعة:
                  </label>
                  <select
                    id="speed-select"
                    value={playbackRate}
                    onChange={(e) => changeSpeed(Number(e.target.value))}
                    className="rounded-xl border border-white/25 bg-slate-900/80 px-2.5 py-1.5 text-sm font-mono-tabular text-white focus:outline-none"
                  >
                    {SPEEDS.map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={toggleMute}
                  className="rounded-xl border border-white/20 bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
                  aria-label="كتم الصوت"
                >
                  {muted ? <VolumeX className="h-4 w-4 text-rose-300" /> : <Volume2 className="h-4 w-4 text-sky-300" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-20 accent-sky-400 cursor-pointer"
                  aria-label="مستوى الصوت"
                />

                {isVideo && (
                  <button
                    type="button"
                    onClick={handleFullscreen}
                    className="rounded-xl border border-white/20 bg-white/10 p-2 text-white hover:bg-white/20 cursor-pointer"
                    aria-label="ملء الشاشة"
                  >
                    <Maximize2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
