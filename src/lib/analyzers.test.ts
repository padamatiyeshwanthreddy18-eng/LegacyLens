import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBusFactorFromCounts,
  computeCouplingPairs,
  computeHotspots,
  computeRecencyDecay,
  extractRepoName,
  rankReviewers,
  validateRepoUrl,
} from './analyzers';

test('computeRecencyDecay halves after halfLifeDays', () => {
  const ref = Date.parse('2026-06-01T00:00:00Z');
  assert.ok(Math.abs(computeRecencyDecay('2026-06-01T00:00:00Z', ref, 90) - 1) < 1e-6);
  const ninetyDaysAgo = new Date(ref - 90 * 86_400_000).toISOString();
  assert.ok(Math.abs(computeRecencyDecay(ninetyDaysAgo, ref, 90) - 0.5) < 1e-5);
});

test('computeHotspots weights recent churn and complexity', () => {
  const ref = Date.parse('2026-06-01T00:00:00Z');
  const twoDaysAgo = new Date(ref - 2 * 86_400_000).toISOString();
  const halfYearAgo = new Date(ref - 180 * 86_400_000).toISOString();

  const result = computeHotspots(
    { 1: 42, 2: 42, 3: 10 },
    [
      { fileId: 1, linesAdded: 120, linesDeleted: 30, committedAt: twoDaysAgo },
      { fileId: 2, linesAdded: 120, linesDeleted: 30, committedAt: halfYearAgo },
      { fileId: 3, linesAdded: 120, linesDeleted: 30, committedAt: twoDaysAgo },
    ],
    ref,
    90,
  );

  assert.equal(result[1].rawChurn, 150);
  assert.ok(result[1].hotspotScore > result[2].hotspotScore);
  assert.ok(result[1].hotspotScore > result[3].hotspotScore);
  assert.ok(Math.abs(result[1].hotspotScore - 1) < 1e-4);
});

test('computeBusFactorFromCounts detects single-owner concentration', () => {
  const single = computeBusFactorFromCounts({ 1: 9, 2: 1 });
  assert.equal(single.busFactor, 1);
  assert.equal(single.topOwnerId, 1);
  assert.equal(single.topOwnerShare, 0.9);

  const shared = computeBusFactorFromCounts({ 1: 3, 2: 3, 3: 3, 4: 1 });
  assert.equal(shared.busFactor, 2);
});

test('computeCouplingPairs ignores mega-commits touching > 30 files', () => {
  const megaFiles = Array.from({ length: 35 }, (_, i) => i + 1);
  const pairs = computeCouplingPairs(
    [
      { commitId: 1, fileIds: megaFiles },
      { commitId: 2, fileIds: [1, 2] },
      { commitId: 3, fileIds: [1, 2] },
    ],
    30,
    2,
    new Set(['1:2']),
  );

  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].fileAId, 1);
  assert.equal(pairs[0].fileBId, 2);
  assert.equal(pairs[0].coChanges, 2);
  assert.equal(pairs[0].confidence, 1);
  assert.equal(pairs[0].hasImportLink, true);
});

test('rankReviewers prioritizes recent high-coverage owners', () => {
  const ref = Date.parse('2026-06-01T00:00:00Z');
  const ranked = rankReviewers(
    [
      {
        authorId: 1,
        name: 'Elena Rostova',
        email: 'elena@acme.dev',
        filePath: 'src/auth/jwt.ts',
        commitCount: 14,
        lastTouchedAt: '2026-05-28T00:00:00Z',
      },
      {
        authorId: 1,
        name: 'Elena Rostova',
        email: 'elena@acme.dev',
        filePath: 'src/auth/session.ts',
        commitCount: 9,
        lastTouchedAt: '2026-05-25T00:00:00Z',
      },
      {
        authorId: 2,
        name: 'Marcus Chen',
        email: 'marcus@acme.dev',
        filePath: 'src/auth/jwt.ts',
        commitCount: 4,
        lastTouchedAt: '2026-01-10T00:00:00Z',
      },
    ],
    2,
    ref,
  );

  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].name, 'Elena Rostova');
  assert.equal(ranked[0].touchedFilesCount, 2);
  assert.ok(ranked[0].score > ranked[1].score);
});

test('validateRepoUrl and extractRepoName handle valid and invalid inputs', () => {
  assert.equal(
    extractRepoName('https://github.com/acme/commerce-engine.git'),
    'acme/commerce-engine',
  );
  assert.equal(
    extractRepoName('git@github.com:org/payments-core.git'),
    'org/payments-core',
  );
  assert.throws(() => validateRepoUrl('   '));
  assert.throws(() => validateRepoUrl('ftp://example.com/repo.git'));
});
