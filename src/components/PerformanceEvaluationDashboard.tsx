import React, { useState, useEffect } from 'react';
import {
  Activity,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  CheckCircle2,
  Target,
  BarChart2,
  Database,
  TrendingUp,
  Layers,
  AlertTriangle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, query, orderBy, onSnapshot } from 'firebase/firestore';

export interface PerformanceEvaluationRecord {
  id: string;
  timestamp: string;
  statementName: string;
  statementType: string;
  precision: number;
  recall: number;
  f1: number;
  totalExtracted: number;
  sourceCandidateCount: number;
  verifiedCount: number;
  uncertainCount: number;
  flaggedCount: number;
  cyclesCount: number;
  processingTimeMs: number;
}

interface PerformanceEvaluationDashboardProps {
  onBack: () => void;
}

type MetricKey = 'precision' | 'recall' | 'f1';

interface MetricMeta {
  key: MetricKey;
  title: string;
  subtitle: string;
  color: string;
  strokeClass: string;
  badgeBg: string;
  dotFill: string;
  formulaLabel: string;
}

const METRICS_META: MetricMeta[] = [
  {
    key: 'precision',
    title: 'Precision',
    subtitle: 'Source-verified & decisively classified transactions out of total extracted entries',
    color: '#34d399', // emerald-400
    strokeClass: 'text-emerald-400',
    badgeBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    dotFill: 'fill-emerald-400',
    formulaLabel: 'TP / (TP + FP)'
  },
  {
    key: 'recall',
    title: 'Recall',
    subtitle: 'Percentage of detectable source ledger rows captured without omission',
    color: '#60a5fa', // blue-400
    strokeClass: 'text-blue-400',
    badgeBg: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    dotFill: 'fill-blue-400',
    formulaLabel: 'TP / (TP + FN)'
  },
  {
    key: 'f1',
    title: 'F1 Score',
    subtitle: 'Harmonic balance between Extraction Recall and Classification Precision',
    color: '#a78bfa', // violet-400
    strokeClass: 'text-violet-400',
    badgeBg: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    dotFill: 'fill-violet-400',
    formulaLabel: '2 × (P × R) / (P + R)'
  }
];

function formatDateTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return iso;
  }
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export const PerformanceEvaluationDashboard: React.FC<PerformanceEvaluationDashboardProps> = ({ onBack }) => {
  const [evaluations, setEvaluations] = useState<PerformanceEvaluationRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [openMenus, setOpenMenus] = useState<Record<MetricKey, boolean>>({
    precision: true,
    recall: true,
    f1: true
  });

  useEffect(() => {
    const path = 'performanceEvaluations';
    const q = query(collection(db, path), orderBy('timestamp', 'asc'));

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const records: PerformanceEvaluationRecord[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data() as PerformanceEvaluationRecord;
          records.push({
            ...data,
            id: docSnap.id
          });
        });
        setEvaluations(records);
        setLoading(false);
        setFetchError(null);
      },
      (err) => {
        setLoading(false);
        setFetchError(err.message || 'Unable to load evaluation records from Firestore.');
        try {
          handleFirestoreError(err, OperationType.LIST, path);
        } catch {
          // Handled via local fetchError banner so UI remains usable
        }
      }
    );

    return () => unsubscribe();
  }, []);

  const toggleMenu = (key: MetricKey) => {
    setOpenMenus((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getAvg = (key: MetricKey) => {
    if (evaluations.length === 0) return 0;
    return evaluations.reduce((sum, item) => sum + (item[key] || 0), 0) / evaluations.length;
  };

  const getLatest = (key: MetricKey) => {
    if (evaluations.length === 0) return 0;
    return evaluations[evaluations.length - 1][key] || 0;
  };

  const renderMetricLineGraph = (meta: MetricMeta) => {
    const width = 760;
    const height = 210;
    const padLeft = 46;
    const padRight = 24;
    const padTop = 24;
    const padBottom = 34;
    const chartW = width - padLeft - padRight;
    const chartH = height - padTop - padBottom;

    if (evaluations.length === 0) {
      return (
        <div className="h-52 flex flex-col items-center justify-center text-slate-500 text-xs border border-dashed border-slate-800 rounded-xl bg-slate-950/40">
          <Activity className="w-6 h-6 text-slate-600 mb-2" />
          <span>No processing hits recorded yet. Run an analysis on the main dashboard to track {meta.title}.</span>
        </div>
      );
    }

    const avgVal = getAvg(meta.key);
    const avgY = padTop + (1 - avgVal) * chartH;

    const points = evaluations.map((ev, idx) => {
      const val = Math.max(0, Math.min(1, ev[meta.key] || 0));
      const x =
        evaluations.length === 1
          ? padLeft + chartW / 2
          : padLeft + (idx / (evaluations.length - 1)) * chartW;
      const y = padTop + (1 - val) * chartH;
      return { x, y, val, ev, hitNumber: idx + 1 };
    });

    const linePath = points.reduce(
      (acc, pt, i) => (i === 0 ? `M ${pt.x} ${pt.y}` : `${acc} L ${pt.x} ${pt.y}`),
      ''
    );

    const areaPath =
      points.length > 1
        ? `${linePath} L ${points[points.length - 1].x} ${padTop + chartH} L ${points[0].x} ${padTop + chartH} Z`
        : '';

    const gradientId = `grad-${meta.key}`;

    return (
      <div className="space-y-2">
        <div className="w-full overflow-x-auto">
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-56 min-w-[480px] overflow-visible">
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={meta.color} stopOpacity="0.25" />
                <stop offset="100%" stopColor={meta.color} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Horizontal reference lines (0%, 25%, 50%, 75%, 100%) */}
            {[0, 0.25, 0.5, 0.75, 1].map((tick) => {
              const y = padTop + (1 - tick) * chartH;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#1e293b"
                    strokeWidth="1"
                    strokeDasharray={tick === 0 ? undefined : '4 4'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {Math.round(tick * 100)}%
                  </text>
                </g>
              );
            })}

            {/* Average baseline */}
            {evaluations.length > 1 && (
              <g>
                <line
                  x1={padLeft}
                  y1={avgY}
                  x2={width - padRight}
                  y2={avgY}
                  stroke={meta.color}
                  strokeOpacity="0.35"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x={width - padRight}
                  y={avgY - 5}
                  textAnchor="end"
                  fill={meta.color}
                  fillOpacity="0.8"
                  className="text-[9px] font-mono"
                >
                  Avg {(avgVal * 100).toFixed(1)}%
                </text>
              </g>
            )}

            {/* Area fill */}
            {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}

            {/* Metric Trend Line */}
            {points.length > 1 && (
              <path
                d={linePath}
                fill="none"
                stroke={meta.color}
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Data Points & X-axis labels */}
            {points.map((pt, i) => {
              const showXLabel =
                evaluations.length <= 10 ||
                i === 0 ||
                i === evaluations.length - 1 ||
                i % Math.ceil(evaluations.length / 8) === 0;

              return (
                <g key={pt.ev.id} className="group cursor-pointer">
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="5.5"
                    fill={meta.color}
                    stroke="#020617"
                    strokeWidth="2.5"
                    className="transition-transform duration-150 group-hover:scale-125"
                  />

                  {showXLabel && (
                    <text
                      x={pt.x}
                      y={height - 10}
                      textAnchor="middle"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      #{pt.hitNumber} ({formatShortTime(pt.ev.timestamp)})
                    </text>
                  )}

                  {/* Hover Tooltip */}
                  <foreignObject
                    x={Math.min(width - 175, Math.max(padLeft, pt.x - 85))}
                    y={Math.max(0, pt.y - 64)}
                    width="175"
                    height="58"
                    className="opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none overflow-visible"
                  >
                    <div className="bg-slate-950/95 border border-slate-700 rounded-lg p-2 shadow-xl text-left">
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className="text-[10px] font-bold text-white truncate">
                          Hit #{pt.hitNumber}: {pt.ev.statementName}
                        </span>
                        <span className="text-[11px] font-mono font-bold" style={{ color: meta.color }}>
                          {(pt.val * 100).toFixed(1)}%
                        </span>
                      </div>
                      <div className="text-[9px] font-mono text-slate-400 truncate">
                        {formatDateTime(pt.ev.timestamp)}
                      </div>
                    </div>
                  </foreignObject>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 font-sans selection:bg-indigo-500 selection:text-white pb-20">
      {/* Header */}
      <header className="relative overflow-hidden bg-slate-950 border-b border-slate-800">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(120,119,198,0.28),rgba(255,255,255,0))]"></div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Activity className="w-6 h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white flex items-center gap-2">
                  Performance Evaluation
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                    PUBLIC TELEMETRY
                  </span>
                </h1>
                <p className="text-xs sm:text-sm text-slate-400">
                  Precision, Recall &amp; F1 Tracking Across Every Processing Hit
                </p>
              </div>
            </div>

            <a
              href="#/"
              onClick={(e) => {
                e.preventDefault();
                onBack();
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-slate-200 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-xl transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4 text-indigo-400" />
              <span>Back to Statement Summariser</span>
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-8">
        {fetchError && (
          <div className="p-4 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm">
              <span className="font-semibold block">Firestore Sync Notice</span>
              {fetchError}
            </div>
          </div>
        )}

        {/* Overview KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
            <div className="flex items-center justify-between text-slate-400 mb-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider">Total Processing Hits</span>
              <div className="w-7 h-7 rounded-md bg-indigo-500/10 text-indigo-400 flex items-center justify-center">
                <Database className="w-3.5 h-3.5" />
              </div>
            </div>
            <div className="text-2xl font-bold font-mono text-white">
              {loading ? '...' : evaluations.length}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Stored permanently in Firestore</div>
          </div>

          {METRICS_META.map((meta) => {
            const latest = getLatest(meta.key);
            const avg = getAvg(meta.key);
            return (
              <div key={meta.key} className="bg-slate-900 p-4 rounded-xl border border-slate-800 shadow-md">
                <div className="flex items-center justify-between text-slate-400 mb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider">Latest {meta.title}</span>
                  <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${meta.badgeBg}`}>
                    {meta.formulaLabel}
                  </span>
                </div>
                <div className="text-2xl font-bold font-mono text-white">
                  {evaluations.length === 0 ? '—' : `${(latest * 100).toFixed(1)}%`}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  Avg across runs: {evaluations.length === 0 ? '—' : `${(avg * 100).toFixed(1)}%`}
                </div>
              </div>
            );
          })}
        </div>

        {/* SECTION 1 (ABOVE COLLAPSIBLE MENUS): LINE GRAPHS FOR EACH EVAL */}
        <section className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <TrendingUp className="w-5 h-5 text-indigo-400" />
                Evaluation Trend Line Graphs
              </h2>
              <p className="text-xs text-slate-400">
                Chronological progression of Precision, Recall, and F1 with every statement processing run.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-400 bg-slate-950 px-3 py-1.5 rounded-lg border border-slate-800">
              {evaluations.length} Data {evaluations.length === 1 ? 'Point' : 'Points'}
            </span>
          </div>

          <div className="space-y-6">
            {METRICS_META.map((meta) => {
              const latestPct = (getLatest(meta.key) * 100).toFixed(1);
              return (
                <div
                  key={meta.key}
                  className="bg-slate-900 rounded-2xl border border-slate-800 shadow-lg p-6"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: meta.color }}
                        ></span>
                        {meta.title} Progression Line Graph
                      </h3>
                      <p className="text-xs text-slate-400">{meta.subtitle}</p>
                    </div>
                    {evaluations.length > 0 && (
                      <span className={`text-xs font-mono font-bold px-3 py-1 rounded-full border self-start sm:self-auto ${meta.badgeBg}`}>
                        Latest: {latestPct}%
                      </span>
                    )}
                  </div>

                  {renderMetricLineGraph(meta)}
                </div>
              );
            })}
          </div>
        </section>

        {/* SECTION 2 (BELOW LINE GRAPHS): COLLAPSIBLE MENU FOR EACH METRIC */}
        <section className="space-y-4">
          <div>
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-indigo-400" />
              Per-Hit Metric Logs (Collapsible Breakdown)
            </h2>
            <p className="text-xs text-slate-400">
              Expand each metric menu below to inspect the recorded value, date, time, and audit details for every processing hit.
            </p>
          </div>

          {METRICS_META.map((meta) => {
            const isOpen = openMenus[meta.key];
            const avg = getAvg(meta.key);
            const sortedDesc = [...evaluations].reverse(); // Newest hits first inside logs

            return (
              <div
                key={meta.key}
                className="bg-slate-900 rounded-2xl border border-slate-800 shadow-lg overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleMenu(meta.key)}
                  className="w-full px-6 py-4 flex items-center justify-between bg-slate-900 hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 text-left">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center border border-slate-700 bg-slate-950"
                      style={{ color: meta.color }}
                    >
                      {meta.key === 'precision' ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : meta.key === 'recall' ? (
                        <Target className="w-4 h-4" />
                      ) : (
                        <BarChart2 className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{meta.title} — Hit-by-Hit Values</h3>
                        <span className={`text-[10px] font-mono px-2 py-0.5 rounded border ${meta.badgeBg}`}>
                          Avg: {evaluations.length === 0 ? '—' : `${(avg * 100).toFixed(1)}%`}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        {evaluations.length} stored processing {evaluations.length === 1 ? 'record' : 'records'}
                      </p>
                    </div>
                  </div>
                  {isOpen ? (
                    <ChevronUp className="w-5 h-5 text-slate-400 shrink-0" />
                  ) : (
                    <ChevronDown className="w-5 h-5 text-slate-400 shrink-0" />
                  )}
                </button>

                <AnimatePresence>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="border-t border-slate-800"
                    >
                      {sortedDesc.length === 0 ? (
                        <div className="py-8 px-6 text-center text-xs text-slate-500">
                          No processing hits stored yet for {meta.title}.
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="bg-slate-950/70 border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                                <th className="py-3 px-6">Hit #</th>
                                <th className="py-3 px-6">Date &amp; Time Processed</th>
                                <th className="py-3 px-6">Statement Source</th>
                                <th className="py-3 px-6">Diagnostic Breakdown</th>
                                <th className="py-3 px-6 text-right">{meta.title} Value</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-800/80 text-xs text-slate-300">
                              {sortedDesc.map((ev, idx) => {
                                const hitNum = evaluations.length - idx;
                                const rawVal = ev[meta.key] || 0;
                                return (
                                  <tr key={ev.id} className="hover:bg-slate-800/40 transition-colors">
                                    <td className="py-3.5 px-6 font-mono font-bold text-slate-400">
                                      #{hitNum}
                                    </td>
                                    <td className="py-3.5 px-6 font-mono whitespace-nowrap text-slate-300">
                                      <span className="inline-flex items-center gap-1.5">
                                        <Clock className="w-3.5 h-3.5 text-slate-500" />
                                        {formatDateTime(ev.timestamp)}
                                      </span>
                                    </td>
                                    <td className="py-3.5 px-6">
                                      <div className="font-semibold text-white">{ev.statementName}</div>
                                      <div className="text-[10px] text-slate-500">
                                        {ev.statementType} • {ev.cyclesCount} {ev.cyclesCount === 1 ? 'cycle' : 'cycles'}
                                      </div>
                                    </td>
                                    <td className="py-3.5 px-6 font-mono text-[11px] text-slate-400">
                                      {meta.key === 'precision' && (
                                        <span>
                                          {ev.verifiedCount}/{ev.totalExtracted} verified ({ev.uncertainCount} uncertain)
                                        </span>
                                      )}
                                      {meta.key === 'recall' && (
                                        <span>
                                          {ev.totalExtracted} extracted vs {ev.sourceCandidateCount} source rows
                                        </span>
                                      )}
                                      {meta.key === 'f1' && (
                                        <span>
                                          P={(ev.precision * 100).toFixed(1)}% · R={(ev.recall * 100).toFixed(1)}% · {(ev.processingTimeMs / 1000).toFixed(2)}s
                                        </span>
                                      )}
                                    </td>
                                    <td className="py-3.5 px-6 text-right font-mono whitespace-nowrap">
                                      <span
                                        className="font-bold text-sm"
                                        style={{ color: meta.color }}
                                      >
                                        {(rawVal * 100).toFixed(1)}%
                                      </span>
                                      <span className="text-[10px] text-slate-500 ml-1.5">
                                        ({rawVal.toFixed(3)})
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </section>
      </main>
    </div>
  );
};
