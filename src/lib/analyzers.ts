export interface ChangeInput {
  fileId: number;
  linesAdded: number;
  linesDeleted: number;
  committedAt: string;
}

export interface HotspotComputed {
  fileId: number;
  rawChurn: number;
  weightedChurn: number;
  normalizedChurn: number;
  normalizedComplexity: number;
  hotspotScore: number;
}

export interface BusFactorComputed {
  authorCount: number;
  busFactor: number;
  topOwnerId: number | null;
  topOwnerShare: number;
}

export interface CommitFilesInput {
  commitId: number;
  fileIds: number[];
}

export interface CouplingComputed {
  fileAId: number;
  fileBId: number;
  coChanges: number;
  support: number;
  confidence: number;
  hasImportLink: boolean;
}

export interface AuthorTouchInput {
  authorId: number;
  name: string;
  email: string;
  filePath: string;
  commitCount: number;
  lastTouchedAt: string;
}

export interface RankedReviewer {
  authorId: number;
  name: string;
  email: string;
  score: number;
  ownershipShare: number;
  touchedFilesCount: number;
  totalCommitsOnSelection: number;
  lastTouchedAt: string | null;
  matchingFiles: string[];
}

export function validateRepoUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Repository URL is required.');
  }
  if (
    !(
      trimmed.startsWith('https://') ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('git@')
    )
  ) {
    throw new Error('Enter a valid Git URL starting with https://, http://, or git@.');
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    try {
      const parsed = new URL(trimmed);
      if (!parsed.hostname || parsed.pathname === '/' || !parsed.pathname) {
        throw new Error('URL must point to a repository path (e.g. https://github.com/org/repo.git).');
      }
    } catch {
      throw new Error('Enter a valid repository URL.');
    }
  }
  return trimmed;
}

export function extractRepoName(url: string): string {
  try {
    let path = '';
    if (url.startsWith('git@')) {
      const colonIdx = url.indexOf(':');
      path = colonIdx >= 0 ? url.slice(colonIdx + 1) : url;
    } else {
      path = new URL(url).pathname;
    }
    const cleaned = path.replace(/\/+$/, '').replace(/\.git$/, '');
    const parts = cleaned.split('/').filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[parts.length - 2]}/${parts[parts.length - 1]}`;
    }
    return parts[parts.length - 1] || 'repository';
  } catch {
    return 'repository';
  }
}

export function computeRecencyDecay(
  committedAtIso: string,
  referenceTimeMs: number,
  halfLifeDays = 90,
): number {
  if (halfLifeDays <= 0) {
    throw new Error('halfLifeDays must be positive');
  }
  const committedMs = Date.parse(committedAtIso);
  const deltaMs = Math.max(0, referenceTimeMs - committedMs);
  const deltaDays = deltaMs / 86_400_000;
  const lambda = Math.LN2 / halfLifeDays;
  return Math.exp(-lambda * deltaDays);
}

export function computeHotspots(
  complexities: Record<number, number>,
  changes: ChangeInput[],
  referenceTimeMs: number,
  halfLifeDays = 90,
): Record<number, HotspotComputed> {
  const rawChurn: Record<number, number> = {};
  const weightedChurn: Record<number, number> = {};

  for (const key of Object.keys(complexities)) {
    const fid = Number(key);
    rawChurn[fid] = 0;
    weightedChurn[fid] = 0;
  }

  for (const ch of changes) {
    if (!(ch.fileId in complexities)) continue;
    const delta = Math.max(0, ch.linesAdded) + Math.max(0, ch.linesDeleted);
    const weight = computeRecencyDecay(ch.committedAt, referenceTimeMs, halfLifeDays);
    rawChurn[ch.fileId] += delta;
    weightedChurn[ch.fileId] += delta * weight;
  }

  const maxWeighted = Math.max(0, ...Object.values(weightedChurn));
  const maxComplexity = Math.max(0, ...Object.values(complexities).map((c) => Math.max(0, c)));

  const results: Record<number, HotspotComputed> = {};
  for (const key of Object.keys(complexities)) {
    const fid = Number(key);
    const w = weightedChurn[fid] ?? 0;
    const c = Math.max(0, complexities[fid] ?? 0);
    const normChurn = maxWeighted > 0 ? w / maxWeighted : 0;
    const normComp = maxComplexity > 0 ? c / maxComplexity : 0;
    results[fid] = {
      fileId: fid,
      rawChurn: rawChurn[fid] ?? 0,
      weightedChurn: Number(w.toFixed(4)),
      normalizedChurn: Number(normChurn.toFixed(6)),
      normalizedComplexity: Number(normComp.toFixed(6)),
      hotspotScore: Number((normChurn * normComp).toFixed(6)),
    };
  }
  return results;
}

export function computeBusFactorFromCounts(
  authorCounts: Record<number, number>,
  threshold = 0.5,
): BusFactorComputed {
  const entries = Object.entries(authorCounts)
    .map(([id, cnt]) => [Number(id), cnt] as const)
    .filter(([, cnt]) => cnt > 0)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);

  if (entries.length === 0) {
    return { authorCount: 0, busFactor: 0, topOwnerId: null, topOwnerShare: 0 };
  }

  const total = entries.reduce((sum, [, cnt]) => sum + cnt, 0);
  let cumulative = 0;
  let busFactor = 0;
  for (const [, cnt] of entries) {
    cumulative += cnt;
    busFactor += 1;
    if (cumulative / total >= threshold) break;
  }

  return {
    authorCount: entries.length,
    busFactor,
    topOwnerId: entries[0][0],
    topOwnerShare: Number((entries[0][1] / total).toFixed(4)),
  };
}

export function computeCouplingPairs(
  commits: CommitFilesInput[],
  maxFilesPerCommit = 30,
  minCoChanges = 2,
  importLinks: Set<string> = new Set(),
): CouplingComputed[] {
  const validCommits: number[][] = [];
  const fileCommitCounts = new Map<number, number>();

  for (const commit of commits) {
    const unique = Array.from(new Set(commit.fileIds)).sort((a, b) => a - b);
    if (unique.length === 0 || unique.length > maxFilesPerCommit) {
      continue;
    }
    validCommits.push(unique);
    for (const fid of unique) {
      fileCommitCounts.set(fid, (fileCommitCounts.get(fid) ?? 0) + 1);
    }
  }

  const totalValid = validCommits.length;
  if (totalValid === 0) return [];

  const pairCounts = new Map<string, number>();
  for (const files of validCommits) {
    if (files.length < 2) continue;
    for (let i = 0; i < files.length; i += 1) {
      for (let j = i + 1; j < files.length; j += 1) {
        const key = `${files[i]}:${files[j]}`;
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1);
      }
    }
  }

  const results: CouplingComputed[] = [];
  for (const [key, coChanges] of pairCounts.entries()) {
    if (coChanges < minCoChanges) continue;
    const [aStr, bStr] = key.split(':');
    const a = Number(aStr);
    const b = Number(bStr);
    const countA = fileCommitCounts.get(a) ?? 0;
    const countB = fileCommitCounts.get(b) ?? 0;
    const denom = Math.min(countA, countB);
    const confidence = denom > 0 ? Math.min(1, coChanges / denom) : 0;
    const support = coChanges / totalValid;
    results.push({
      fileAId: a,
      fileBId: b,
      coChanges,
      support: Number(support.toFixed(6)),
      confidence: Number(confidence.toFixed(6)),
      hasImportLink: importLinks.has(`${a}:${b}`),
    });
  }

  results.sort(
    (x, y) =>
      y.confidence - x.confidence ||
      y.coChanges - x.coChanges ||
      x.fileAId - y.fileAId ||
      x.fileBId - y.fileBId,
  );
  return results;
}

export function rankReviewers(
  touches: AuthorTouchInput[],
  requestedFileCount: number,
  referenceTimeMs: number,
): RankedReviewer[] {
  if (touches.length === 0) return [];
  const totalCommits = touches.reduce((sum, t) => sum + t.commitCount, 0);

  const byAuthor = new Map<number, AuthorTouchInput[]>();
  for (const t of touches) {
    const list = byAuthor.get(t.authorId) ?? [];
    list.push(t);
    byAuthor.set(t.authorId, list);
  }

  const ranked: RankedReviewer[] = [];
  for (const [authorId, rows] of byAuthor.entries()) {
    const sample = rows[0];
    const authorCommits = rows.reduce((sum, r) => sum + r.commitCount, 0);
    const ownershipShare = totalCommits > 0 ? authorCommits / totalCommits : 0;

    const matchedFiles = Array.from(new Set(rows.map((r) => r.filePath)));
    let latestIso: string | null = null;
    let recencyWeightedSum = 0;

    for (const r of rows) {
      if (!latestIso || r.lastTouchedAt > latestIso) {
        latestIso = r.lastTouchedAt;
      }
      const decay = computeRecencyDecay(r.lastTouchedAt, referenceTimeMs, 90);
      recencyWeightedSum += r.commitCount * decay;
    }

    const coverage = requestedFileCount > 0 ? matchedFiles.length / requestedFileCount : 0;
    const recencyScore = Math.min(1, recencyWeightedSum / Math.max(1, totalCommits));
    const score = Number(
      (0.5 * ownershipShare + 0.3 * coverage + 0.2 * recencyScore).toFixed(4),
    );

    ranked.push({
      authorId,
      name: sample.name,
      email: sample.email,
      score,
      ownershipShare: Number(ownershipShare.toFixed(4)),
      touchedFilesCount: matchedFiles.length,
      totalCommitsOnSelection: authorCommits,
      lastTouchedAt: latestIso,
      matchingFiles: matchedFiles,
    });
  }

  ranked.sort(
    (a, b) => b.score - a.score || b.totalCommitsOnSelection - a.totalCommitsOnSelection,
  );
  return ranked;
}

export function scoreCommitRelevance(query: string, message: string, isBugfix: boolean): number {
  const stopWords = new Set([
    'the',
    'a',
    'an',
    'in',
    'on',
    'for',
    'to',
    'of',
    'and',
    'or',
    'is',
    'are',
    'was',
    'were',
    'why',
    'what',
    'how',
    'when',
    'who',
    'which',
    'with',
    'about',
    'there',
    'recent',
  ]);
  const tokenize = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 1 && !stopWords.has(t));

  const qTokens = tokenize(query);
  const mTokens = new Set(tokenize(message));
  if (qTokens.length === 0) return 0.2;

  let matches = 0;
  for (const tok of qTokens) {
    if (mTokens.has(tok)) {
      matches += 1;
    } else {
      for (const mt of mTokens) {
        if (mt.includes(tok) || tok.includes(mt)) {
          matches += 0.65;
          break;
        }
      }
    }
  }

  const base = matches / qTokens.length;
  const bugBoost =
    isBugfix && /\b(bug|fix|error|crash|fail|regression|issue|incident)\b/i.test(query)
      ? 0.12
      : 0;
  return Number(Math.min(0.99, Math.max(0.05, base * 0.85 + bugBoost)).toFixed(4));
}
