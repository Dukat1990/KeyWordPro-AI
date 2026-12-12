import React, { useState, useEffect, useRef } from 'react';
import { 
  Sparkles, Search, ExternalLink, X, Globe, 
  Tag, AlertCircle, ArrowUpRight, ChevronRight,
  TrendingUp, BarChart2, CheckCircle2, Copy
} from 'lucide-react';
import { SerpPreviewResult, SerpIntent } from '../types';
import { fetchSerpPreview } from '../geminiService';

interface SerpPreviewTooltipProps {
  query: string;
  theme?: string;
  anchorRect: DOMRect | null;
  isOpen: boolean;
  onClose: () => void;
  onMouseEnterPopup?: () => void;
  onMouseLeavePopup?: () => void;
  onAddAsNegative?: (phrase: string) => void;
}

// Memory cache on client for lightning-fast re-hovering
const clientSerpCache = new Map<string, SerpPreviewResult>();

const INTENT_COLORS = [
  { bg: 'bg-emerald-500', text: 'text-emerald-700', badge: 'bg-emerald-50 border-emerald-200 text-emerald-800' },
  { bg: 'bg-blue-500', text: 'text-blue-700', badge: 'bg-blue-50 border-blue-200 text-blue-800' },
  { bg: 'bg-purple-500', text: 'text-purple-700', badge: 'bg-purple-50 border-purple-200 text-purple-800' },
  { bg: 'bg-amber-500', text: 'text-amber-700', badge: 'bg-amber-50 border-amber-200 text-amber-800' },
  { bg: 'bg-rose-500', text: 'text-rose-700', badge: 'bg-rose-50 border-rose-200 text-rose-800' },
  { bg: 'bg-cyan-500', text: 'text-cyan-700', badge: 'bg-cyan-50 border-cyan-200 text-cyan-800' },
  { bg: 'bg-violet-500', text: 'text-violet-700', badge: 'bg-violet-50 border-violet-200 text-violet-800' },
  { bg: 'bg-orange-500', text: 'text-orange-700', badge: 'bg-orange-50 border-orange-200 text-orange-800' },
];

export const SerpPreviewTooltip: React.FC<SerpPreviewTooltipProps> = ({
  query,
  theme,
  anchorRect,
  isOpen,
  onClose,
  onMouseEnterPopup,
  onMouseLeavePopup,
  onAddAsNegative
}) => {
  const cacheKey = query.trim().toLowerCase();
  const cachedData = cacheKey ? clientSerpCache.get(cacheKey) || null : null;
  const [data, setData] = useState<SerpPreviewResult | null>(cachedData);
  const [loading, setLoading] = useState<boolean>(!cachedData && Boolean(query.trim()));
  const [activeIntentIndex, setActiveIntentIndex] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Synchronize state immediately during render when query prop changes
  // This guarantees old results NEVER linger for even a single frame
  const [prevQuery, setPrevQuery] = useState(query);
  if (prevQuery !== query) {
    setPrevQuery(query);
    const newKey = query.trim().toLowerCase();
    const hit = newKey ? clientSerpCache.get(newKey) || null : null;
    setData(hit);
    setLoading(!hit && Boolean(query.trim()));
    setActiveIntentIndex(null);
  }

  // Position calculation strictly clamped inside viewport
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 100,
    left: 100,
    width: 480
  });

  // Calculate coordinates whenever anchorRect changes
  useEffect(() => {
    if (!anchorRect || !isOpen) return;

    const popupWidth = Math.min(500, window.innerWidth - 32);
    const popupHeight = Math.min(540, window.innerHeight - 32);

    // Try placing to the right of anchor
    let left = anchorRect.right + 12;

    // If it overflows right screen boundary, flip to the left of the anchor
    if (left + popupWidth > window.innerWidth - 16) {
      left = anchorRect.left - popupWidth - 12;
    }

    // If it still overflows or goes offscreen to the left, clamp inside viewport
    if (left < 16) {
      left = Math.max(16, window.innerWidth - popupWidth - 16);
    }

    // Vertical placement: align top with anchor, but clamp within screen
    let top = anchorRect.top - 16;
    if (top + popupHeight > window.innerHeight - 16) {
      top = window.innerHeight - popupHeight - 16;
    }
    if (top < 16) {
      top = 16;
    }

    setCoords({ top, left, width: popupWidth });
  }, [anchorRect, isOpen]);

  // Fetch or retrieve from cache on query change (immediately clear previous data when moving between phrases)
  useEffect(() => {
    if (!isOpen || !query.trim()) {
      setData(null);
      setLoading(false);
      setActiveIntentIndex(null);
      return;
    }

    const cacheKey = query.trim().toLowerCase();
    if (clientSerpCache.has(cacheKey)) {
      setData(clientSerpCache.get(cacheKey)!);
      setLoading(false);
      setActiveIntentIndex(null);
      return;
    }

    // Immediately clear previous query's data so old results never hang while fetching
    setData(null);
    setLoading(true);
    setActiveIntentIndex(null);
    let isMounted = true;

    fetchSerpPreview(query, theme).then(result => {
      if (!isMounted) return;
      if (result) {
        clientSerpCache.set(cacheKey, result);
        setData(result);
      }
      setLoading(false);
    });

    return () => {
      isMounted = false;
    };
  }, [query, theme, isOpen]);

  if (!isOpen || !anchorRect) return null;

  const handleCopyQuery = () => {
    navigator.clipboard.writeText(query);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const googleSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;

  return (
    <div
      ref={tooltipRef}
      onMouseEnter={onMouseEnterPopup}
      onMouseLeave={onMouseLeavePopup}
      style={{
        position: 'fixed',
        top: `${coords.top}px`,
        left: `${coords.left}px`,
        width: `${coords.width}px`,
        zIndex: 9999,
      }}
      className="bg-white rounded-2xl shadow-2xl border border-slate-300/80 flex flex-col overflow-hidden text-slate-800 animate-in fade-in zoom-in-95 duration-150 backdrop-blur-sm ring-1 ring-black/5"
    >
      {/* Top Header Bar */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white px-4 py-3 border-b border-slate-700/60 flex items-center justify-between shrink-0 select-none">
        <div className="flex items-center gap-2 min-w-0 pr-2">
          {/* Google G icon badge */}
          <div className="w-6 h-6 rounded-lg bg-white/10 border border-white/20 flex items-center justify-center shrink-0 shadow-inner">
            <span className="text-[13px] font-black text-transparent bg-clip-text bg-gradient-to-r from-blue-400 via-red-400 to-amber-300">
              G
            </span>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[9px] uppercase font-black tracking-widest text-blue-300">
                Google Выдача & Интент
              </span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            </div>
            <h3 className="text-xs font-black text-white truncate max-w-[280px]" title={query}>
              «{query}»
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={googleSearchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="p-1.5 hover:bg-white/10 rounded-lg text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Открыть этот запрос в настоящем Google (в новой вкладке)"
          >
            <ExternalLink size={14} />
          </a>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 hover:bg-white/10 rounded-lg text-slate-300 hover:text-white transition-colors cursor-pointer"
            title="Закрыть (Esc)"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* TOP-LEFT INTENT PROBABILITY BAR (Вероятности намерений) */}
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200/80 shrink-0">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-500">
            <TrendingUp size={13} className="text-blue-600" />
            <span>Вероятности поисковых интентов:</span>
          </div>
          <span className="text-[9px] text-slate-400 font-bold">
            что скорее всего ищут
          </span>
        </div>

        {loading && !data ? (
          <div className="space-y-2 py-1 animate-pulse">
            <div className="h-2 bg-slate-200 rounded-full w-full" />
            <div className="flex flex-wrap gap-2">
              <div className="h-6 bg-slate-200 rounded-lg w-32" />
              <div className="h-6 bg-slate-200 rounded-lg w-28" />
              <div className="h-6 bg-slate-200 rounded-lg w-36" />
            </div>
          </div>
        ) : data && data.intents && data.intents.length > 0 ? (
          <div className="space-y-2">
            {/* Visual segmented bar */}
            <div className="h-2 w-full bg-slate-200 rounded-full overflow-hidden flex shadow-inner">
              {data.intents.map((intent, idx) => {
                const color = INTENT_COLORS[idx % INTENT_COLORS.length];
                return (
                  <div
                    key={idx}
                    style={{ width: `${Math.max(intent.percent, 3)}%` }}
                    className={`${color.bg} h-full transition-all duration-300 cursor-default hover:brightness-110 relative group/bar`}
                    title={`${intent.label}: ${intent.percent}%`}
                    onMouseEnter={() => setActiveIntentIndex(idx)}
                    onMouseLeave={() => setActiveIntentIndex(null)}
                  />
                );
              })}
            </div>

            {/* Non-clickable percentage pills with FULLY visible text */}
            <div className="flex flex-wrap items-center gap-1.5">
              {data.intents.map((intent, idx) => {
                const color = INTENT_COLORS[idx % INTENT_COLORS.length];
                const isActive = activeIntentIndex === idx;
                return (
                  <div
                    key={idx}
                    onMouseEnter={() => setActiveIntentIndex(idx)}
                    onMouseLeave={() => setActiveIntentIndex(null)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition-colors cursor-default select-text shadow-2xs ${
                      color.badge
                    } ${isActive ? 'ring-2 ring-blue-500' : ''}`}
                  >
                    <span className="text-slate-800 leading-tight">
                      {intent.label}
                    </span>
                    <span className="font-black px-1.5 py-0.5 rounded bg-white/90 shadow-2xs text-[10px] shrink-0 text-slate-900 font-mono">
                      {intent.percent}%
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Active Intent Explanation Box on Hover */}
            {activeIntentIndex !== null && data.intents[activeIntentIndex] && (
              <div className="p-2 bg-white rounded-xl border border-blue-200 text-[11px] text-slate-700 shadow-sm animate-in fade-in slide-in-from-top-1 duration-100 flex items-start gap-1.5">
                <ChevronRight size={13} className="text-blue-500 shrink-0 mt-0.5" />
                <div>
                  <strong className="text-slate-900 font-bold mr-1">
                    {data.intents[activeIntentIndex].label} ({data.intents[activeIntentIndex].percent}%):
                  </strong>
                  <span>{data.intents[activeIntentIndex].explanation}</span>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="text-[11px] text-slate-400 italic">Анализ намерений...</div>
        )}
      </div>

      {/* SCROLLABLE BODY (листание мини-страницы вверх и вниз) */}
      <div className="flex-1 overflow-y-auto max-h-[380px] p-4 space-y-4 custom-scrollbar bg-slate-50/40">
        {loading && !data ? (
          <div className="space-y-4 py-4 px-2 animate-pulse">
            <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
              <div className="h-4 bg-slate-200 rounded w-1/3" />
              <div className="h-3 bg-slate-100 rounded w-full" />
              <div className="h-3 bg-slate-100 rounded w-4/5" />
            </div>
            <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-2">
              <div className="h-3 bg-slate-200 rounded w-1/4" />
              <div className="h-3 bg-slate-100 rounded w-3/4" />
            </div>
          </div>
        ) : data ? (
          <>
            {/* GOOGLE AI OVERVIEW (ИИ-ответ Google - компактный, только самое вероятное) */}
            <div className="p-2.5 bg-gradient-to-br from-indigo-50/70 via-blue-50/30 to-white border border-blue-200/80 rounded-xl shadow-2xs space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-blue-900 font-black text-[11px]">
                  <Sparkles size={13} className="text-blue-600 animate-pulse" />
                  <span>ИИ-обзор Google: самое вероятное</span>
                </div>
                <span className="text-[9px] bg-blue-100 text-blue-700 font-bold px-1.5 py-0.2 rounded">
                  AI Overview
                </span>
              </div>
              <p className="text-[11px] text-slate-700 leading-snug font-medium">
                {data.aiOverview.summary}
              </p>
              {data.aiOverview.keyPoints && data.aiOverview.keyPoints.length > 0 && (
                <div className="space-y-0.5 pt-1 border-t border-blue-100/70">
                  {data.aiOverview.keyPoints.slice(0, 2).map((point, idx) => (
                    <div key={idx} className="text-[10px] text-slate-600 flex items-start gap-1.5 leading-tight">
                      <span className="w-1 h-1 rounded-full bg-blue-500 shrink-0 mt-1" />
                      <span>{point}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* GOOGLE ADS (Объявления, которые показываются в Google) */}
            {data.ads && data.ads.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">
                      Реклама в Google (Спонсировано)
                    </span>
                  </div>
                  <span className="text-[9px] bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold px-1.5 py-0.2 rounded">
                    Google Ads
                  </span>
                </div>

                <div className="space-y-2">
                  {data.ads.map((ad, idx) => (
                    <div
                      key={idx}
                      className="p-3 bg-white rounded-xl border border-slate-200/90 hover:border-slate-300 transition-all shadow-2xs space-y-1"
                    >
                      <div className="flex items-center gap-1 text-[10px] text-slate-500">
                        <span className="font-bold text-slate-900 text-[10px] bg-slate-100 px-1 py-0.2 rounded font-mono">
                          Спонсировано
                        </span>
                        <span>•</span>
                        <span className="truncate max-w-[260px] text-slate-500 font-mono text-[10px]">
                          {ad.displayedUrl}
                        </span>
                      </div>
                      <h4 className="text-xs font-bold text-blue-700 hover:underline cursor-pointer leading-snug">
                        {ad.title}
                      </h4>
                      <p className="text-[11px] text-slate-600 leading-snug">
                        {ad.description}
                      </p>
                      {ad.sitelinks && ad.sitelinks.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {ad.sitelinks.map((link, lIdx) => (
                            <span
                              key={lIdx}
                              className="text-[9px] font-bold text-blue-600 bg-blue-50/80 hover:bg-blue-100 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                            >
                              {link}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ORGANIC SEARCH RESULTS (Органическая выдача) */}
            {data.organicResults && data.organicResults.length > 0 && (
              <div className="space-y-2">
                <div className="px-1 text-[9px] font-black uppercase tracking-wider text-slate-400">
                  Органическая выдача Google
                </div>
                <div className="space-y-2">
                  {data.organicResults.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 bg-white rounded-xl border border-slate-100 hover:border-slate-200 transition-all shadow-2xs space-y-0.5"
                    >
                      <div className="text-[10px] text-slate-400 font-mono truncate" title={item.url}>
                        {item.url}
                      </div>
                      <h5 className="text-xs font-bold text-blue-800 hover:underline cursor-pointer leading-snug">
                        {item.title}
                      </h5>
                      <p className="text-[11px] text-slate-600 leading-snug line-clamp-2">
                        {item.snippet}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="py-8 text-center text-slate-400 text-xs">
            Не удалось загрузить предпросмотр выдачи
          </div>
        )}
      </div>

      {/* Quick Footer Action Bar */}
      <div className="p-2.5 bg-slate-100/90 border-t border-slate-200 flex items-center justify-between gap-2 shrink-0 select-none text-[10px]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyQuery}
            className="flex items-center gap-1 text-slate-600 hover:text-slate-900 font-bold transition-colors cursor-pointer"
            title="Скопировать поисковый запрос"
          >
            {copied ? <CheckCircle2 size={12} className="text-emerald-600" /> : <Copy size={12} />}
            <span>{copied ? 'Скопировано' : 'Скопировать'}</span>
          </button>
          {onAddAsNegative && (
            <button
              type="button"
              onClick={() => {
                onAddAsNegative(query);
                onClose();
              }}
              className="flex items-center gap-1 text-red-600 hover:text-red-700 font-bold transition-colors cursor-pointer ml-1"
              title="Добавить эту фразу в минус-слова"
            >
              <Tag size={12} />
              <span>В минус-слова</span>
            </button>
          )}
        </div>

        <a
          href={googleSearchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center gap-1 text-blue-600 hover:text-blue-800 font-bold transition-colors cursor-pointer"
        >
          <span>В Google Search</span>
          <ArrowUpRight size={12} />
        </a>
      </div>
    </div>
  );
};
