import type {
  BusFactorGroup,
  CouplingPair,
  HotspotItem,
  RepoSummary,
} from '../types/legacylens';

export interface RepositoryAnalysisReport {
  schemaVersion: '1.0';
  exportedAt: string;
  repository: RepoSummary;
  summary: {
    totalFiles: number;
    totalCommits: number;
    totalAuthors: number;
    totalCouplingPairs: number;
    criticalBusFactorFiles: number;
    averageHotspotScore: number;
    maxComplexity: number;
    hiddenTemporalCouplingCount: number;
  };
  hotspots: HotspotItem[];
  busFactorByModule: BusFactorGroup[];
  couplingPairs: CouplingPair[];
}

export function buildReportFilename(repoName: string, exportedAtIso: string): string {
  const safeName =
    repoName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'repository';
  const datePart = exportedAtIso.slice(0, 10) || 'report';
  return `${safeName}-analysis-${datePart}.json`;
}

export function buildRepositoryJsonReport(params: {
  repository: RepoSummary;
  hotspots: HotspotItem[];
  busFactorByModule: BusFactorGroup[];
  couplingPairs: CouplingPair[];
  exportedAtIso?: string;
}): RepositoryAnalysisReport {
  const exportedAt = params.exportedAtIso ?? new Date().toISOString();
  const { repository, hotspots, busFactorByModule, couplingPairs } = params;

  const avgHotspot =
    hotspots.length > 0
      ? Number(
          (
            hotspots.reduce((sum, item) => sum + item.hotspotScore, 0) / hotspots.length
          ).toFixed(4),
        )
      : 0;

  const maxComplexity =
    hotspots.length > 0
      ? Math.max(...hotspots.map((item) => item.complexity))
      : 0;

  const hiddenTemporalCouplingCount = couplingPairs.filter(
    (pair) => !pair.hasImportLink,
  ).length;

  return {
    schemaVersion: '1.0',
    exportedAt,
    repository,
    summary: {
      totalFiles: repository.fileCount,
      totalCommits: repository.commitCount,
      totalAuthors: repository.authorCount,
      totalCouplingPairs: couplingPairs.length,
      criticalBusFactorFiles: repository.criticalBusFactorFiles,
      averageHotspotScore: avgHotspot,
      maxComplexity,
      hiddenTemporalCouplingCount,
    },
    hotspots,
    busFactorByModule,
    couplingPairs,
  };
}
