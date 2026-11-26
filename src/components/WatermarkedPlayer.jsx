import React, { useEffect, useState } from 'react';
import { Radio, ShieldAlert, Clock } from 'lucide-react';

const WATERMARK_POSITIONS = [
  { top: '14%', left: '8%' },
  { top: '18%', left: '54%' },
  { top: '46%', left: '12%' },
  { top: '52%', left: '50%' },
  { top: '70%', left: '16%' },
  { top: '68%', left: '48%' },
  { top: '32%', left: '30%' },
];

export default function WatermarkedPlayer({
  youtubeLiveId,
  isLiveNow,
  studentProfile,
  batchTitle,
  scheduleText,
}) {
  const [posIndex, setPosIndex] = useState(0);

  // Smoothly shift watermark every 6 seconds to deter screen recording
  useEffect(() => {
    const timer = setInterval(() => {
      setPosIndex((prev) => {
        let next = Math.floor(Math.random() * WATERMARK_POSITIONS.length);
        if (next === prev) {
          next = (prev + 1) % WATERMARK_POSITIONS.length;
        }
        return next;
      });
    }, 6000);

    return () => clearInterval(timer);
  }, []);

  const currentPos = WATERMARK_POSITIONS[posIndex];
  const cleanId = (youtubeLiveId || '').trim();
  const embedSrc = cleanId
    ? `https://www.youtube-nocookie.com/embed/${cleanId}?modestbranding=1&rel=0&showinfo=0&controls=1&iv_load_policy=3`
    : '';

  return (
    <div className="bg-[#0F172A] rounded-2xl overflow-hidden shadow-lg border border-slate-800">
      {/* Player Header Bar */}
      <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isLiveNow ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-[#10B981]/20 text-[#10B981] border border-[#10B981]/40 shrink-0">
              <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
              LIVE NOW
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700 shrink-0">
              <Radio className="w-3.5 h-3.5" />
              Classroom Stream
            </span>
          )}
          <span className="text-xs sm:text-sm font-semibold text-white truncate">
            {batchTitle}
          </span>
        </div>
        <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-slate-400 shrink-0">
          <ShieldAlert className="w-3.5 h-3.5 text-indigo-400" />
          Protected Stream
        </span>
      </div>

      {/* 16:9 Protected Video Frame */}
      <div
        className="relative w-full aspect-video bg-black overflow-hidden no-select"
        onContextMenu={(e) => e.preventDefault()}
      >
        {cleanId ? (
          <>
            <iframe
              src={embedSrc}
              title={batchTitle || 'Protected Live Classroom'}
              className="absolute inset-0 w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />

            {/* Transparent top overlay blocking clicks on YouTube title / Share / Watch Later bar */}
            <div
              className="absolute top-0 left-0 right-0 h-16 z-20 bg-transparent"
              onContextMenu={(e) => e.preventDefault()}
              aria-hidden="true"
            />

            {/* Floating Dynamic Anti-Piracy Watermark (35% opacity, moves every 6s) */}
            <div
              className="pointer-events-none select-none absolute z-30 transition-all duration-1000 ease-in-out max-w-[78%] sm:max-w-[55%]"
              style={{
                top: currentPos.top,
                left: currentPos.left,
                opacity: 0.35,
              }}
            >
              <div className="bg-black/45 backdrop-blur-[1px] px-2.5 py-1.5 rounded-lg border border-white/15 text-white font-mono text-[10px] sm:text-xs leading-tight tracking-wide shadow">
                <p className="font-bold truncate">{studentProfile?.full_name || 'Verified Student'}</p>
                <p className="truncate">{studentProfile?.email || ''}</p>
                <p className="truncate">{studentProfile?.phone || ''}</p>
              </div>
            </div>
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6 bg-gradient-to-br from-slate-900 to-slate-950">
            <div className="w-12 h-12 rounded-2xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center mb-3">
              <Clock className="w-6 h-6 text-indigo-400" />
            </div>
            <h3 className="text-base sm:text-lg font-bold text-white">
              Next Live Class Starting Soon
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 mt-1 max-w-md">
              Your instructor has not published today&apos;s live stream yet. Check the{' '}
              <span className="text-slate-200 font-medium">Class Updates &amp; Timings</span> tab
              below for the latest schedule.
            </p>
            {scheduleText && (
              <p className="mt-3 text-xs font-semibold text-indigo-300 bg-indigo-500/10 border border-indigo-400/20 px-3 py-1 rounded-full">
                {scheduleText}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
