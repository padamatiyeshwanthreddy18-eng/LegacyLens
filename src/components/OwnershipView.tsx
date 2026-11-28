import { useState } from 'react';
import { api } from '../lib/api';
import type { BusFactorGroup, HotspotItem, ReviewerRecommendation } from '../types/legacylens';

interface OwnershipViewProps {
  repoId: number;
  groups: BusFactorGroup[];
  files: HotspotItem[];
  loading: boolean;
  onSelectFile: (fileId: number) => void;
}

export function OwnershipView({
  repoId,
  groups,
  files,
  loading,
  onSelectFile,
}: OwnershipViewProps) {
  const [selectedPaths, setSelectedPaths] = useState<string[]>(() =>
    files.slice(0, 2).map((f) => f.path),
  );
  const [recommendations, setRecommendations] = useState<ReviewerRecommendation[]>([]);
  const [recommending, setRecommending] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  function togglePath(path: string) {
    setSelectedPaths((prev) =>
      prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path],
    );
    setRecError(null);
  }

  async function handleRecommend() {
    if (selectedPaths.length === 0) {
      setRecError('Select at least one file to recommend reviewers.');
      return;
    }
    setRecommending(true);
    setRecError(null);
    try {
      const res = await api.recommendReviewers(repoId, selectedPaths);
      setRecommendations(res);
      setHasSearched(true);
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Unable to fetch reviewer recommendations.');
    } finally {
      setRecommending(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
        <div className="h-64 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Module Bus Factor & Knowledge Concentration
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Minimum contributors accounting for at least 50% of touches in each module.
            </p>
          </div>
          <span className="text-xs text-slate-500 tabular-nums">
            {groups.filter((g) => g.busFactor <= 1).length} of {groups.length} modules at single-owner risk
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-2.5">Module</th>
                <th className="px-4 py-2.5 text-right">Files</th>
                <th className="px-4 py-2.5 text-right">Contributors</th>
                <th className="px-4 py-2.5 text-right">Bus Factor</th>
                <th className="px-4 py-2.5">Risk Status</th>
                <th className="px-4 py-2.5">Top Owner</th>
                <th className="px-5 py-2.5 text-right">Total Churn</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {groups.map((g) => {
                const isSingle = g.busFactor <= 1;
                return (
                  <tr key={g.key} className="hover:bg-slate-50">
                    <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900">
                      {g.key}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {g.fileCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {g.authorCount}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                      {g.busFactor}
                    </td>
                    <td className={`px-4 py-3 text-xs font-medium ${isSingle ? 'text-red-700' : 'text-emerald-700'}`}>
                      {isSingle ? 'Critical (Single Owner)' : 'Distributed'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">
                      {g.topOwnerName} · {Math.round(g.topOwnerShare * 100)}%
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                      {g.totalChurn}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between pb-3 border-b border-slate-200">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Reviewer Recommender
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Select changed PR files to rank reviewers by ownership share and recency.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRecommend}
              disabled={recommending}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {recommending ? 'Ranking...' : 'Recommend Reviewers'}
            </button>
          </div>

          {recError && (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600">
              {recError}
            </p>
          )}

          <div className="mt-3 max-h-72 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {files.map((file) => {
              const checked = selectedPaths.includes(file.path);
              return (
                <label
                  key={file.fileId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => togglePath(file.path)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                    />
                    <span className="font-mono text-slate-800 truncate">{file.path}</span>
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      onSelectFile(file.fileId);
                    }}
                    className="text-blue-700 hover:underline shrink-0"
                  >
                    Inspect
                  </button>
                </label>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-6 rounded-xl border border-slate-200 bg-white p-5">
          <div className="pb-3 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Ranked Reviewer Candidates
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Scored across {selectedPaths.length} selected file{selectedPaths.length === 1 ? '' : 's'}.
            </p>
          </div>

          {!hasSearched ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-600">
                Choose files on the left and click Recommend Reviewers to rank candidates.
              </p>
            </div>
          ) : recommendations.length === 0 ? (
            <div className="py-12 text-center">
              <p className="text-sm text-slate-600">
                No historical commit owners found for the selected paths.
              </p>
            </div>
          ) : (
            <div className="mt-3 divide-y divide-slate-200">
              {recommendations.map((rec, index) => (
                <div key={rec.authorId} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {index + 1}. {rec.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 font-mono">
                      {rec.email} · {rec.touchedFilesCount}/{selectedPaths.length} files · {rec.totalCommitsOnSelection} commits
                    </p>
                    <p className="text-xs text-slate-600 mt-1 truncate font-mono">
                      {rec.matchingFiles.join(', ')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                      {(rec.score * 100).toFixed(0)} pts
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {Math.round(rec.ownershipShare * 100)}% share
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
