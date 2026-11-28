import { Download, Flame, GitFork, MessageSquareText, Users, X } from 'lucide-react';
import type { RepoSummary } from '../types/legacylens';

export type WorkspaceTab = 'hotspots' | 'coupling' | 'ownership' | 'ask' | 'file-detail';

interface SidebarProps {
  repos: RepoSummary[];
  selectedRepoId: number | null;
  onSelectRepo: (repoId: number) => void;
  activeTab: WorkspaceTab;
  onSelectTab: (tab: Exclude<WorkspaceTab, 'file-detail'>) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onExportJson: () => void;
  exporting: boolean;
  exportMessage: string | null;
  exportError: string | null;
}

const NAV_ITEMS: Array<{
  id: Exclude<WorkspaceTab, 'file-detail'>;
  label: string;
  icon: typeof Flame;
}> = [
  { id: 'hotspots', label: 'Hotspots', icon: Flame },
  { id: 'coupling', label: 'Coupling Graph', icon: GitFork },
  { id: 'ownership', label: 'Ownership', icon: Users },
  { id: 'ask', label: 'Ask History', icon: MessageSquareText },
];

export function Sidebar({
  repos,
  selectedRepoId,
  onSelectRepo,
  activeTab,
  onSelectTab,
  mobileOpen,
  onCloseMobile,
  onExportJson,
  exporting,
  exportMessage,
  exportError,
}: SidebarProps) {
  const selectedRepo = repos.find((r) => r.id === selectedRepoId) ?? null;

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 w-64">
      <div className="flex h-15 items-center justify-between px-5 border-b border-slate-200">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          LegacyLens
        </span>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="px-4 py-4 border-b border-slate-200">
        <label
          htmlFor="repo-selector"
          className="block text-xs font-medium text-slate-500 mb-1.5"
        >
          Repository
        </label>
        <select
          id="repo-selector"
          value={selectedRepoId ?? ''}
          onChange={(e) => onSelectRepo(Number(e.target.value))}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
        >
          {repos.map((repo) => (
            <option key={repo.id} value={repo.id}>
              {repo.name}
            </option>
          ))}
        </select>
        {selectedRepo && (
          <>
            <p className="mt-2 text-xs text-slate-500 truncate font-mono tabular-nums">
              {selectedRepo.defaultBranch} · {selectedRepo.status.toLowerCase()}
            </p>
            <button
              type="button"
              onClick={onExportJson}
              disabled={exporting}
              className="mt-3 w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span>{exporting ? 'Exporting...' : 'Export JSON Report'}</span>
            </button>
            {exportMessage && (
              <p role="status" className="mt-2 text-xs text-emerald-700 truncate">
                {exportMessage}
              </p>
            )}
            {exportError && (
              <p role="alert" className="mt-2 text-xs text-red-600">
                {exportError}
              </p>
            )}
          </>
        )}
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.id || (activeTab === 'file-detail' && item.id === 'hotspots');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-blue-50 text-blue-800'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-slate-200 text-xs text-slate-500">
        <p className="font-medium text-slate-700">Analysis Engine</p>
        <p className="mt-1 leading-relaxed">
          Churn × complexity with 90-day decay, 30-file coupling cap, and 384-d commit vectors.
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0">{content}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-50 h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
