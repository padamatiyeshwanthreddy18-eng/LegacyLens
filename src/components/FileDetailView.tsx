import { ArrowLeft } from 'lucide-react';
import type { FileDetail } from '../types/legacylens';

interface FileDetailViewProps {
  detail: FileDetail | null;
  loading: boolean;
  error: string | null;
  onBack: () => void;
  onSelectFile: (fileId: number) => void;
}

export function FileDetailView({
  detail,
  loading,
  error,
  onBack,
  onSelectFile,
}: FileDetailViewProps) {
  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (error || !detail) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-medium text-red-700">{error || 'File details unavailable.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Hotspots
        </button>
      </div>
    );
  }

  const { metrics, authors, recentCommits, coupledFiles } = detail;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Hotspots
          </button>
          <h2 className="mt-2 font-mono text-lg font-semibold text-slate-900 break-all">
            {metrics.path}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.language} · Module {metrics.module} · {metrics.currentLoc} LOC
          </p>
        </div>
      </div>

      <section className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Hotspot Score</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.hotspotScore.toFixed(3)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Complexity (CCN)</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.complexity.toFixed(1)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Total Churn</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.churn}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Commits</p>
          <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
            {metrics.commitCount}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Bus Factor</p>
          <p
            className={`mt-1 font-mono text-xl font-bold tabular-nums ${
              metrics.busFactor <= 1 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {metrics.busFactor}
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Contributor Ownership ({authors.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-200">
            {authors.map((a) => (
              <div key={a.authorId} className="px-5 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{a.name}</p>
                  <p className="text-xs text-slate-500 font-mono truncate">{a.email}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                    {Math.round(a.share * 100)}%
                  </p>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {a.commitCount} commits · {a.linesChanged} lines
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Coupled Files ({coupledFiles.length})
            </h3>
          </div>
          {coupledFiles.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">
              No co-change coupling pairs recorded for this file.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {coupledFiles.map((cf) => (
                <div key={cf.fileId} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onSelectFile(cf.fileId)}
                      className="font-mono text-xs font-medium text-blue-700 hover:underline text-left truncate block max-w-full"
                    >
                      {cf.path}
                    </button>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {cf.module} · {cf.hasImportLink ? 'Import + Co-Change' : 'Hidden Temporal'}
                    </p>
                  </div>
                  <div className="text-right shrink-0 font-mono text-xs tabular-nums">
                    <span className="font-semibold text-slate-900">
                      {Math.round(cf.confidence * 100)}% confidence
                    </span>
                    <p className="text-slate-500">{cf.coChanges} co-changes</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Commit History ({recentCommits.length})
          </h3>
        </div>
        <div className="divide-y divide-slate-200">
          {recentCommits.map((commit) => (
            <div key={commit.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{commit.message}</p>
                <p className="mt-1 text-xs text-slate-500 font-mono">
                  {commit.sha.slice(0, 7)} · {commit.authorName} · {commit.committedAt.slice(0, 10)}
                  {commit.isBugfix ? ' · Bugfix' : ''}
                </p>
              </div>
              <div className="font-mono text-xs tabular-nums shrink-0">
                <span className="text-emerald-700">+{commit.linesAdded}</span>
                <span className="text-slate-400"> / </span>
                <span className="text-red-700">-{commit.linesDeleted}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
