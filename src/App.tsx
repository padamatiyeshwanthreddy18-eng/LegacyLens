import { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { api } from './lib/api';
import type {
  BusFactorGroup,
  CouplingPair,
  FileDetail,
  HotspotItem,
  RepoSummary,
} from './types/legacylens';
import { Sidebar, type WorkspaceTab } from './components/Sidebar';
import { AnalyzeRepoModal } from './components/AnalyzeRepoModal';
import { HotspotTreemapView } from './components/HotspotTreemapView';
import { CouplingGraphView } from './components/CouplingGraphView';
import { OwnershipView } from './components/OwnershipView';
import { FileDetailView } from './components/FileDetailView';
import { AskHistoryView } from './components/AskHistoryView';

const TAB_LABELS: Record<WorkspaceTab, string> = {
  hotspots: 'Hotspots',
  coupling: 'Coupling Graph',
  ownership: 'Ownership',
  ask: 'Ask History',
  'file-detail': 'File Detail',
};

export default function App() {
  const [repos, setRepos] = useState<RepoSummary[]>([]);
  const [selectedRepoId, setSelectedRepoId] = useState<number | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('hotspots');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);

  const [hotspots, setHotspots] = useState<HotspotItem[]>([]);
  const [busFactorGroups, setBusFactorGroups] = useState<BusFactorGroup[]>([]);
  const [couplingPairs, setCouplingPairs] = useState<CouplingPair[]>([]);
  const [minConfidence, setMinConfidence] = useState(0.6);

  const [fileDetail, setFileDetail] = useState<FileDetail | null>(null);
  const [fileLoading, setFileLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [initialLoading, setInitialLoading] = useState(true);
  const [dataLoading, setDataLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const loadRepoData = useCallback(
    async (repoId: number, confidence: number) => {
      setDataLoading(true);
      setLoadError(null);
      try {
        const [hs, bf, cp] = await Promise.all([
          api.getHotspots(repoId, 100),
          api.getBusFactor(repoId, 'module'),
          api.getCoupling(repoId, confidence),
        ]);
        setHotspots(hs);
        setBusFactorGroups(bf);
        setCouplingPairs(cp);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Failed to load repository metrics.');
      } finally {
        setDataLoading(false);
      }
    },
    [],
  );

  const refreshRepos = useCallback(async (preferRepoId?: number) => {
    try {
      const list = await api.listRepos();
      setRepos(list);
      if (list.length > 0) {
        const targetId =
          preferRepoId && list.some((r) => r.id === preferRepoId)
            ? preferRepoId
            : list[0].id;
        setSelectedRepoId(targetId);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach LegacyLens API.');
    } finally {
      setInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshRepos();
  }, [refreshRepos]);

  useEffect(() => {
    if (selectedRepoId !== null) {
      loadRepoData(selectedRepoId, minConfidence);
    }
  }, [selectedRepoId, minConfidence, loadRepoData]);

  async function handleSelectFile(fileId: number) {
    if (selectedRepoId === null) return;
    setActiveTab('file-detail');
    setFileLoading(true);
    setFileError(null);
    try {
      const detail = await api.getFileDetail(selectedRepoId, fileId);
      setFileDetail(detail);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Failed to load file details.');
    } finally {
      setFileLoading(false);
    }
  }

  async function handleExportJson() {
    if (selectedRepoId === null) return;
    setExporting(true);
    setExportMessage(null);
    setExportError(null);
    try {
      const { blob, filename } = await api.exportRepoReport(selectedRepoId);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setExportMessage(`Exported ${filename}`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export JSON report.');
    } finally {
      setExporting(false);
    }
  }

  const selectedRepo = repos.find((r) => r.id === selectedRepoId) ?? null;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      <Sidebar
        repos={repos}
        selectedRepoId={selectedRepoId}
        onSelectRepo={(id) => {
          setSelectedRepoId(id);
          setExportMessage(null);
          setExportError(null);
          if (activeTab === 'file-detail') {
            setActiveTab('hotspots');
          }
        }}
        activeTab={activeTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
        onExportJson={handleExportJson}
        exporting={exporting}
        exportMessage={exportMessage}
        exportError={exportError}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-15 bg-white border-b border-slate-200 px-4 lg:px-8 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-sm font-semibold text-slate-900 truncate">
              {selectedRepo ? `${selectedRepo.name} / ${TAB_LABELS[activeTab]}` : 'LegacyLens'}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setAnalyzeOpen(true)}
            className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            Analyze Repository
          </button>
        </header>

        <main className="flex-1 px-4 lg:px-8 py-6 max-w-7xl w-full mx-auto">
          {initialLoading ? (
            <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ) : loadError ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
              <p className="text-sm font-medium text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={() => {
                  if (selectedRepoId !== null) {
                    loadRepoData(selectedRepoId, minConfidence);
                  } else {
                    refreshRepos();
                  }
                }}
                className="mt-4 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Retry
              </button>
            </div>
          ) : !selectedRepo ? (
            <div className="rounded-xl border border-slate-200 bg-white p-12 text-center">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                No repositories analyzed yet
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Submit a Git repository URL to inspect hotspots, coupling, ownership, and commit history.
              </p>
              <button
                type="button"
                onClick={() => setAnalyzeOpen(true)}
                className="mt-5 rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Analyze Repository
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'hotspots' && (
                <HotspotTreemapView
                  repo={selectedRepo}
                  hotspots={hotspots}
                  loading={dataLoading}
                  onSelectFile={handleSelectFile}
                />
              )}
              {activeTab === 'coupling' && (
                <CouplingGraphView
                  pairs={couplingPairs}
                  minConfidence={minConfidence}
                  onChangeMinConfidence={setMinConfidence}
                  loading={dataLoading}
                  onSelectFile={handleSelectFile}
                />
              )}
              {activeTab === 'ownership' && (
                <OwnershipView
                  key={selectedRepo.id}
                  repoId={selectedRepo.id}
                  groups={busFactorGroups}
                  files={hotspots}
                  loading={dataLoading}
                  onSelectFile={handleSelectFile}
                />
              )}
              {activeTab === 'file-detail' && (
                <FileDetailView
                  detail={fileDetail}
                  loading={fileLoading}
                  error={fileError}
                  onBack={() => {
                    setActiveTab('hotspots');
                  }}
                  onSelectFile={handleSelectFile}
                />
              )}
              {activeTab === 'ask' && (
                <AskHistoryView
                  key={selectedRepo.id}
                  repoId={selectedRepo.id}
                  repoName={selectedRepo.name}
                />
              )}
            </>
          )}
        </main>
      </div>

      <AnalyzeRepoModal
        open={analyzeOpen}
        onClose={() => setAnalyzeOpen(false)}
        onCompleted={async (newRepoId) => {
          await refreshRepos(newRepoId);
          setActiveTab('hotspots');
        }}
      />
    </div>
  );
}
