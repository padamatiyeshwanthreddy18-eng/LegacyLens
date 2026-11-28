import test from 'node:test';
import assert from 'node:assert/strict';
import { buildReportFilename, buildRepositoryJsonReport } from './exportReport';
import type { RepoSummary } from '../types/legacylens';

const sampleRepo: RepoSummary = {
  id: 1,
  url: 'https://github.com/acme/commerce-engine.git',
  name: 'acme/commerce-engine',
  defaultBranch: 'main',
  status: 'READY',
  lastAnalyzedSha: '9f4a21c8',
  createdAt: '2026-11-27T12:00:00.000Z',
  fileCount: 2,
  commitCount: 10,
  authorCount: 3,
  couplingCount: 1,
  criticalBusFactorFiles: 1,
};

test('buildReportFilename produces sanitized filename with date', () => {
  assert.equal(
    buildReportFilename('acme/commerce-engine', '2026-11-28T06:50:00.000Z'),
    'acme-commerce-engine-analysis-2026-11-28.json',
  );
  assert.equal(
    buildReportFilename('   ', '2026-11-28T06:50:00.000Z'),
    'repository-analysis-2026-11-28.json',
  );
});

test('buildRepositoryJsonReport computes summary metrics accurately', () => {
  const report = buildRepositoryJsonReport({
    repository: sampleRepo,
    exportedAtIso: '2026-11-28T06:50:00.000Z',
    hotspots: [
      {
        fileId: 1,
        path: 'src/checkout/pricing.ts',
        language: 'TypeScript',
        module: 'src/checkout',
        currentLoc: 400,
        complexity: 42,
        churn: 250,
        commitCount: 6,
        hotspotScore: 0.85,
        authorCount: 1,
        busFactor: 1,
        topOwnerName: 'Elena Rostova',
        topOwnerShare: 1,
      },
      {
        fileId: 2,
        path: 'src/checkout/tax.ts',
        language: 'TypeScript',
        module: 'src/checkout',
        currentLoc: 220,
        complexity: 18,
        churn: 90,
        commitCount: 4,
        hotspotScore: 0.25,
        authorCount: 2,
        busFactor: 2,
        topOwnerName: 'Marcus Chen',
        topOwnerShare: 0.5,
      },
    ],
    busFactorByModule: [
      {
        key: 'src/checkout',
        fileCount: 2,
        authorCount: 2,
        busFactor: 1,
        topOwnerName: 'Elena Rostova',
        topOwnerShare: 0.6,
        totalChurn: 340,
      },
    ],
    couplingPairs: [
      {
        fileAId: 1,
        fileAPath: 'src/checkout/pricing.ts',
        fileAModule: 'src/checkout',
        fileBId: 2,
        fileBPath: 'src/checkout/tax.ts',
        fileBModule: 'src/checkout',
        coChanges: 4,
        support: 0.4,
        confidence: 1,
        hasImportLink: false,
      },
    ],
  });

  assert.equal(report.schemaVersion, '1.0');
  assert.equal(report.summary.averageHotspotScore, 0.55);
  assert.equal(report.summary.maxComplexity, 42);
  assert.equal(report.summary.hiddenTemporalCouplingCount, 1);
  assert.equal(report.hotspots.length, 2);
});
