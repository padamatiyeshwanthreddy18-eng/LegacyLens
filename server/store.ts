import {
  AuthorTouchInput,
  computeBusFactorFromCounts,
  computeCouplingPairs,
  computeHotspots,
  extractRepoName,
  rankReviewers,
  scoreCommitRelevance,
  validateRepoUrl,
} from '../src/lib/analyzers';
import type {
  AuthorShare,
  BusFactorGroup,
  CommitSummary,
  CoupledFileRef,
  CouplingPair,
  FileDetail,
  HotspotItem,
  JobStatus,
  RepoSummary,
  ReviewerRecommendation,
} from '../src/types/legacylens';

interface InternalAuthor {
  id: number;
  name: string;
  email: string;
}

interface InternalFile {
  id: number;
  path: string;
  language: string;
  module: string;
  currentLoc: number;
  complexity: number;
}

interface InternalCommit {
  id: number;
  sha: string;
  authorId: number;
  committedAt: string;
  message: string;
  isBugfix: boolean;
  changes: Array<{
    fileId: number;
    linesAdded: number;
    linesDeleted: number;
  }>;
}

interface RepoRecord {
  id: number;
  url: string;
  name: string;
  defaultBranch: string;
  status: 'QUEUED' | 'ANALYZING' | 'READY' | 'FAILED';
  lastAnalyzedSha: string | null;
  createdAt: string;
  authors: InternalAuthor[];
  files: InternalFile[];
  commits: InternalCommit[];
  importLinks: Set<string>;
  hotspots: HotspotItem[];
  busFactorByModule: BusFactorGroup[];
  couplingPairs: CouplingPair[];
}

const REFERENCE_NOW = Date.parse('2026-11-28T12:00:00Z');

function daysAgoIso(days: number): string {
  return new Date(REFERENCE_NOW - days * 86_400_000).toISOString();
}

function buildComputedRepo(
  id: number,
  url: string,
  name: string,
  defaultBranch: string,
  authors: InternalAuthor[],
  files: InternalFile[],
  commits: InternalCommit[],
  importLinks: Set<string>,
): RepoRecord {
  const authorMap = new Map(authors.map((a) => [a.id, a]));
  const fileMap = new Map(files.map((f) => [f.id, f]));

  const complexities: Record<number, number> = {};
  for (const f of files) {
    complexities[f.id] = f.complexity;
  }

  const changeInputs = commits.flatMap((c) =>
    c.changes.map((ch) => ({
      fileId: ch.fileId,
      linesAdded: ch.linesAdded,
      linesDeleted: ch.linesDeleted,
      committedAt: c.committedAt,
    })),
  );

  const computedHotspots = computeHotspots(complexities, changeInputs, REFERENCE_NOW, 90);

  // File commit counts & per-file author counts
  const fileCommitCounts = new Map<number, number>();
  const fileAuthorCounts = new Map<number, Record<number, number>>();
  const moduleAuthorCounts = new Map<string, Record<number, number>>();

  for (const c of commits) {
    for (const ch of c.changes) {
      fileCommitCounts.set(ch.fileId, (fileCommitCounts.get(ch.fileId) ?? 0) + 1);
      const fac = fileAuthorCounts.get(ch.fileId) ?? {};
      fac[c.authorId] = (fac[c.authorId] ?? 0) + 1;
      fileAuthorCounts.set(ch.fileId, fac);

      const f = fileMap.get(ch.fileId);
      if (f) {
        const mac = moduleAuthorCounts.get(f.module) ?? {};
        mac[c.authorId] = (mac[c.authorId] ?? 0) + 1;
        moduleAuthorCounts.set(f.module, mac);
      }
    }
  }

  const hotspots: HotspotItem[] = files
    .map((f) => {
      const hs = computedHotspots[f.id];
      const bf = computeBusFactorFromCounts(fileAuthorCounts.get(f.id) ?? {});
      const topOwner = bf.topOwnerId ? authorMap.get(bf.topOwnerId)?.name ?? 'Unassigned' : 'Unassigned';
      return {
        fileId: f.id,
        path: f.path,
        language: f.language,
        module: f.module,
        currentLoc: f.currentLoc,
        complexity: f.complexity,
        churn: hs?.rawChurn ?? 0,
        commitCount: fileCommitCounts.get(f.id) ?? 0,
        hotspotScore: hs?.hotspotScore ?? 0,
        authorCount: bf.authorCount,
        busFactor: bf.busFactor,
        topOwnerName: topOwner,
        topOwnerShare: bf.topOwnerShare,
      };
    })
    .sort((a, b) => b.hotspotScore - a.hotspotScore || b.complexity - a.complexity);

  const moduleFileGroups = new Map<string, HotspotItem[]>();
  for (const item of hotspots) {
    const list = moduleFileGroups.get(item.module) ?? [];
    list.push(item);
    moduleFileGroups.set(item.module, list);
  }

  const busFactorByModule: BusFactorGroup[] = Array.from(moduleFileGroups.entries())
    .map(([mod, modFiles]) => {
      const bf = computeBusFactorFromCounts(moduleAuthorCounts.get(mod) ?? {});
      const topOwner = bf.topOwnerId ? authorMap.get(bf.topOwnerId)?.name ?? 'Unassigned' : 'Unassigned';
      const totalChurn = modFiles.reduce((s, f) => s + f.churn, 0);
      return {
        key: mod,
        fileCount: modFiles.length,
        authorCount: bf.authorCount,
        busFactor: bf.busFactor,
        topOwnerName: topOwner,
        topOwnerShare: bf.topOwnerShare,
        totalChurn,
      };
    })
    .sort((a, b) => a.busFactor - b.busFactor || b.totalChurn - a.totalChurn);

  const commitFilesInputs = commits.map((c) => ({
    commitId: c.id,
    fileIds: c.changes.map((ch) => ch.fileId),
  }));
  const computedCoupling = computeCouplingPairs(commitFilesInputs, 30, 2, importLinks);
  const couplingPairs: CouplingPair[] = computedCoupling
    .map((cp) => {
      const fa = fileMap.get(cp.fileAId);
      const fb = fileMap.get(cp.fileBId);
      if (!fa || !fb) return null;
      return {
        fileAId: cp.fileAId,
        fileAPath: fa.path,
        fileAModule: fa.module,
        fileBId: cp.fileBId,
        fileBPath: fb.path,
        fileBModule: fb.module,
        coChanges: cp.coChanges,
        support: cp.support,
        confidence: cp.confidence,
        hasImportLink: cp.hasImportLink,
      };
    })
    .filter((x): x is CouplingPair => x !== null);

  return {
    id,
    url,
    name,
    defaultBranch,
    status: 'READY',
    lastAnalyzedSha: commits[0]?.sha ?? null,
    createdAt: daysAgoIso(1),
    authors,
    files,
    commits,
    importLinks,
    hotspots,
    busFactorByModule,
    couplingPairs,
  };
}

function seedCommerceEngine(): RepoRecord {
  const authors: InternalAuthor[] = [
    { id: 1, name: 'Elena Rostova', email: 'elena@acme.dev' },
    { id: 2, name: 'Marcus Chen', email: 'marcus@acme.dev' },
    { id: 3, name: 'Priya Nair', email: 'priya@acme.dev' },
    { id: 4, name: 'Devon Brooks', email: 'devon@acme.dev' },
    { id: 5, name: 'Sora Takahashi', email: 'sora@acme.dev' },
  ];

  const files: InternalFile[] = [
    { id: 1, path: 'src/checkout/pricing_engine.ts', language: 'TypeScript', module: 'src/checkout', currentLoc: 640, complexity: 48 },
    { id: 2, path: 'src/checkout/tax_calculator.ts', language: 'TypeScript', module: 'src/checkout', currentLoc: 410, complexity: 36 },
    { id: 3, path: 'src/checkout/cart_validator.ts', language: 'TypeScript', module: 'src/checkout', currentLoc: 290, complexity: 24 },
    { id: 4, path: 'src/checkout/promo_rules.ts', language: 'TypeScript', module: 'src/checkout', currentLoc: 515, complexity: 41 },
    { id: 5, path: 'src/payments/stripe_adapter.ts', language: 'TypeScript', module: 'src/payments', currentLoc: 580, complexity: 39 },
    { id: 6, path: 'src/payments/webhook_handler.ts', language: 'TypeScript', module: 'src/payments', currentLoc: 445, complexity: 34 },
    { id: 7, path: 'src/payments/ledger_sync.ts', language: 'TypeScript', module: 'src/payments', currentLoc: 390, complexity: 29 },
    { id: 8, path: 'src/payments/refund_orchestrator.ts', language: 'TypeScript', module: 'src/payments', currentLoc: 325, complexity: 27 },
    { id: 9, path: 'src/auth/jwt_verifier.ts', language: 'TypeScript', module: 'src/auth', currentLoc: 260, complexity: 22 },
    { id: 10, path: 'src/auth/session_store.ts', language: 'TypeScript', module: 'src/auth', currentLoc: 310, complexity: 25 },
    { id: 11, path: 'src/auth/rbac_guard.ts', language: 'TypeScript', module: 'src/auth', currentLoc: 215, complexity: 18 },
    { id: 12, path: 'src/inventory/stock_allocator.ts', language: 'TypeScript', module: 'src/inventory', currentLoc: 470, complexity: 37 },
    { id: 13, path: 'src/inventory/warehouse_router.ts', language: 'TypeScript', module: 'src/inventory', currentLoc: 350, complexity: 28 },
    { id: 14, path: 'src/inventory/reservation_lock.ts', language: 'TypeScript', module: 'src/inventory', currentLoc: 275, complexity: 26 },
    { id: 15, path: 'src/notifications/email_dispatcher.ts', language: 'TypeScript', module: 'src/notifications', currentLoc: 195, complexity: 12 },
    { id: 16, path: 'src/notifications/invoice_renderer.ts', language: 'TypeScript', module: 'src/notifications', currentLoc: 285, complexity: 19 },
    { id: 17, path: 'src/api/orders_controller.ts', language: 'TypeScript', module: 'src/api', currentLoc: 340, complexity: 21 },
    { id: 18, path: 'src/api/checkout_controller.ts', language: 'TypeScript', module: 'src/api', currentLoc: 305, complexity: 23 },
  ];

  const importLinks = new Set<string>([
    '1:2', '1:4', '3:18', '5:6', '6:7', '9:10', '10:11', '12:14', '17:12',
  ]);

  const commitSpecs: Array<{
    sha: string;
    authorId: number;
    daysAgo: number;
    message: string;
    isBugfix: boolean;
    touches: Array<[number, number, number]>;
  }> = [
    { sha: '9f4a21c8e3b102d4', authorId: 1, daysAgo: 2, message: 'fix: prevent double discount rounding in pricing_engine and tax_calculator', isBugfix: true, touches: [[1, 64, 28], [2, 32, 14], [4, 22, 9]] },
    { sha: '8c12d0b4a91f73e2', authorId: 1, daysAgo: 5, message: 'fix: handle negative VAT override edge case during promo checkout', isBugfix: true, touches: [[1, 48, 19], [2, 24, 10], [18, 14, 5]] },
    { sha: '7a30f81e2c5d49a1', authorId: 2, daysAgo: 8, message: 'feat: idempotency key verification on stripe webhook retries', isBugfix: false, touches: [[5, 82, 21], [6, 54, 18], [7, 29, 7]] },
    { sha: '6d91b23a7e4f81c0', authorId: 2, daysAgo: 12, message: 'fix: reconcile partial refund ledger entries on timeout', isBugfix: true, touches: [[5, 41, 16], [6, 37, 11], [7, 45, 19], [8, 33, 8]] },
    { sha: '5e84c19d0f2a66b3', authorId: 1, daysAgo: 16, message: 'refactor: extract tiered discount evaluator from pricing_engine', isBugfix: false, touches: [[1, 95, 112], [4, 78, 34]] },
    { sha: '4b72e90c3a1d55f8', authorId: 3, daysAgo: 19, message: 'fix: race condition in inventory reservation_lock during flash sale', isBugfix: true, touches: [[12, 56, 22], [14, 74, 31], [17, 19, 6]] },
    { sha: '3a65d44e8b9c20e7', authorId: 4, daysAgo: 23, message: 'fix: rotate JWKS cache cleanly when signing key expires mid-request', isBugfix: true, touches: [[9, 44, 19], [10, 31, 12]] },
    { sha: '2f51a08c7d3e94b5', authorId: 1, daysAgo: 27, message: 'feat: currency-aware tax rounding for EU cross-border invoices', isBugfix: false, touches: [[1, 52, 18], [2, 68, 25], [16, 40, 11]] },
    { sha: '1e40c77b6f2a83d9', authorId: 2, daysAgo: 31, message: 'fix: prevent duplicate Stripe capture webhook from triggering second invoice', isBugfix: true, touches: [[5, 38, 12], [6, 49, 20], [16, 28, 9]] },
    { sha: '0d39b66a5e1f72c4', authorId: 3, daysAgo: 38, message: 'perf: batch warehouse stock allocation queries per fulfillment zone', isBugfix: false, touches: [[12, 64, 41], [13, 52, 27], [14, 18, 8]] },
    { sha: 'a928f55d4c0e61b2', authorId: 1, daysAgo: 44, message: 'fix: cart_validator stale coupon rejection on multi-currency carts', isBugfix: true, touches: [[1, 31, 14], [3, 47, 21], [4, 29, 13]] },
    { sha: 'b817e44c3b9d50a1', authorId: 4, daysAgo: 52, message: 'feat: enforce scoped RBAC claims on refund endpoints', isBugfix: false, touches: [[9, 22, 8], [10, 19, 7], [11, 61, 14], [8, 25, 9]] },
    { sha: 'c706d33b2a8c49f0', authorId: 2, daysAgo: 61, message: 'fix: refund_orchestrator retry backoff on gateway 502 responses', isBugfix: true, touches: [[5, 29, 11], [7, 24, 9], [8, 58, 23]] },
    { sha: 'd695c22a1f7b38e9', authorId: 5, daysAgo: 70, message: 'feat: attach itemized tax summary to order confirmation email', isBugfix: false, touches: [[2, 18, 5], [15, 42, 13], [16, 35, 12]] },
    { sha: 'e584b11f0e6a27d8', authorId: 1, daysAgo: 78, message: 'fix: promo_rules stackable coupon priority ordering bug', isBugfix: true, touches: [[1, 40, 17], [3, 21, 9], [4, 66, 29]] },
    { sha: 'f473a00e9d5f16c7', authorId: 3, daysAgo: 89, message: 'fix: deadlock when releasing expired reservation locks under load', isBugfix: true, touches: [[12, 33, 14], [14, 48, 26]] },
    { sha: '1162f99d8c4e05b6', authorId: 2, daysAgo: 102, message: 'feat: multi-ledger settlement export for stripe payout reconciliation', isBugfix: false, touches: [[6, 31, 10], [7, 72, 18]] },
    { sha: '2251e88c7b3d94a5', authorId: 4, daysAgo: 118, message: 'fix: session_store Redis reconnect jitter on failover', isBugfix: true, touches: [[9, 19, 7], [10, 53, 24]] },
    { sha: '3340d77b6a2c83f4', authorId: 5, daysAgo: 15, message: 'feat: add idempotency audit headers in orders and checkout controllers', isBugfix: false, touches: [[17, 29, 8], [18, 26, 6]] },
    { sha: '4439c66a5f1b72e3', authorId: 3, daysAgo: 28, message: 'fix: prevent stale inventory cache read in orders_controller', isBugfix: true, touches: [[17, 22, 11], [12, 18, 5]] },
    { sha: '5528b55f4e0a61d2', authorId: 4, daysAgo: 35, message: 'feat: unify notification dispatch retry queue across email and invoices', isBugfix: false, touches: [[15, 34, 12], [16, 27, 9]] },
    { sha: '6617a44e3d9f50c1', authorId: 2, daysAgo: 47, message: 'fix: localize receipt decimal formatting in invoice_renderer', isBugfix: true, touches: [[15, 19, 6], [16, 31, 10]] },
  ];

  const commits: InternalCommit[] = commitSpecs.map((spec, idx) => ({
    id: idx + 1,
    sha: spec.sha,
    authorId: spec.authorId,
    committedAt: daysAgoIso(spec.daysAgo),
    message: spec.message,
    isBugfix: spec.isBugfix,
    changes: spec.touches.map(([fileId, linesAdded, linesDeleted]) => ({
      fileId,
      linesAdded,
      linesDeleted,
    })),
  }));

  return buildComputedRepo(
    1,
    'https://github.com/acme/commerce-engine.git',
    'acme/commerce-engine',
    'main',
    authors,
    files,
    commits,
    importLinks,
  );
}

function seedIdentityGateway(): RepoRecord {
  const authors: InternalAuthor[] = [
    { id: 10, name: 'Nadia Vance', email: 'nadia@acme.dev' },
    { id: 11, name: 'Liam OConnor', email: 'liam@acme.dev' },
    { id: 12, name: 'Tariq Al-Mansoor', email: 'tariq@acme.dev' },
  ];

  const files: InternalFile[] = [
    { id: 101, path: 'api/oauth/token_issuer.java', language: 'Java', module: 'api/oauth', currentLoc: 510, complexity: 44 },
    { id: 102, path: 'api/oauth/pkce_validator.java', language: 'Java', module: 'api/oauth', currentLoc: 295, complexity: 26 },
    { id: 103, path: 'api/oauth/client_registry.java', language: 'Java', module: 'api/oauth', currentLoc: 360, complexity: 21 },
    { id: 104, path: 'api/saml/assertion_parser.java', language: 'Java', module: 'api/saml', currentLoc: 620, complexity: 52 },
    { id: 105, path: 'api/saml/xml_signature_verifier.java', language: 'Java', module: 'api/saml', currentLoc: 440, complexity: 38 },
    { id: 106, path: 'api/audit/event_sink.java', language: 'Java', module: 'api/audit', currentLoc: 240, complexity: 15 },
    { id: 107, path: 'api/rate_limit/sliding_window.java', language: 'Java', module: 'api/rate_limit', currentLoc: 310, complexity: 28 },
  ];

  const importLinks = new Set<string>(['101:102', '104:105']);

  const commits: InternalCommit[] = [
    {
      id: 201,
      sha: 'ab12cd34ef567890',
      authorId: 10,
      committedAt: daysAgoIso(3),
      message: 'fix: prevent XML entity expansion in SAML assertion_parser',
      isBugfix: true,
      changes: [
        { fileId: 104, linesAdded: 78, linesDeleted: 34 },
        { fileId: 105, linesAdded: 41, linesDeleted: 19 },
      ],
    },
    {
      id: 202,
      sha: 'bc23de45fa678901',
      authorId: 10,
      committedAt: daysAgoIso(9),
      message: 'fix: handle clock skew tolerance in xml_signature_verifier',
      isBugfix: true,
      changes: [
        { fileId: 104, linesAdded: 29, linesDeleted: 12 },
        { fileId: 105, linesAdded: 52, linesDeleted: 18 },
      ],
    },
    {
      id: 203,
      sha: 'cd34ef56ab789012',
      authorId: 11,
      committedAt: daysAgoIso(14),
      message: 'feat: rotate refresh tokens on PKCE code exchange',
      isBugfix: false,
      changes: [
        { fileId: 101, linesAdded: 64, linesDeleted: 22 },
        { fileId: 102, linesAdded: 49, linesDeleted: 15 },
        { fileId: 106, linesAdded: 21, linesDeleted: 4 },
      ],
    },
    {
      id: 204,
      sha: 'de45fa67bc890123',
      authorId: 12,
      committedAt: daysAgoIso(22),
      message: 'fix: enforce PKCE S256 challenge requirement for public clients',
      isBugfix: true,
      changes: [
        { fileId: 101, linesAdded: 35, linesDeleted: 11 },
        { fileId: 102, linesAdded: 39, linesDeleted: 14 },
        { fileId: 103, linesAdded: 28, linesDeleted: 9 },
      ],
    },
    {
      id: 205,
      sha: 'ef56ab78cd901234',
      authorId: 11,
      committedAt: daysAgoIso(40),
      message: 'perf: shard sliding_window Redis buckets by tenant prefix',
      isBugfix: false,
      changes: [
        { fileId: 107, linesAdded: 71, linesDeleted: 33 },
        { fileId: 106, linesAdded: 18, linesDeleted: 6 },
      ],
    },
  ];

  return buildComputedRepo(
    2,
    'https://github.com/acme/identity-gateway.git',
    'acme/identity-gateway',
    'main',
    authors,
    files,
    commits,
    importLinks,
  );
}

function generateRepoFromUrl(id: number, url: string, name: string): RepoRecord {
  // Deterministic hash from URL so any submitted repo generates realistic, repeatable metrics
  let hash = 2166136261;
  for (let i = 0; i < url.length; i += 1) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const seed = Math.abs(hash);

  const authors: InternalAuthor[] = [
    { id: id * 100 + 1, name: 'Jordan Vance', email: 'jordan@repo.dev' },
    { id: id * 100 + 2, name: 'Avery Patel', email: 'avery@repo.dev' },
    { id: id * 100 + 3, name: 'Samira Haddad', email: 'samira@repo.dev' },
  ];

  const baseId = id * 1000;
  const files: InternalFile[] = [
    { id: baseId + 1, path: 'src/core/engine.ts', language: 'TypeScript', module: 'src/core', currentLoc: 420 + (seed % 180), complexity: 34 + (seed % 18) },
    { id: baseId + 2, path: 'src/core/scheduler.ts', language: 'TypeScript', module: 'src/core', currentLoc: 310 + (seed % 120), complexity: 26 + (seed % 14) },
    { id: baseId + 3, path: 'src/storage/index_store.py', language: 'Python', module: 'src/storage', currentLoc: 480 + (seed % 140), complexity: 38 + (seed % 12) },
    { id: baseId + 4, path: 'src/storage/wal_writer.py', language: 'Python', module: 'src/storage', currentLoc: 270 + (seed % 90), complexity: 21 + (seed % 11) },
    { id: baseId + 5, path: 'src/api/router.ts', language: 'TypeScript', module: 'src/api', currentLoc: 230 + (seed % 80), complexity: 17 + (seed % 9) },
    { id: baseId + 6, path: 'src/api/middleware.ts', language: 'TypeScript', module: 'src/api', currentLoc: 195 + (seed % 60), complexity: 15 + (seed % 8) },
  ];

  const commits: InternalCommit[] = [
    {
      id: baseId + 101,
      sha: `${(seed % 0xffffff).toString(16).padStart(6, '0')}a19f4c2b`,
      authorId: authors[0].id,
      committedAt: daysAgoIso(2),
      message: `fix: stabilize core engine retry loop in ${name}`,
      isBugfix: true,
      changes: [
        { fileId: baseId + 1, linesAdded: 64, linesDeleted: 29 },
        { fileId: baseId + 2, linesAdded: 38, linesDeleted: 14 },
      ],
    },
    {
      id: baseId + 102,
      sha: `${((seed >> 4) % 0xffffff).toString(16).padStart(6, '0')}b83e1d0a`,
      authorId: authors[0].id,
      committedAt: daysAgoIso(7),
      message: 'fix: flush WAL segments cleanly before index compaction',
      isBugfix: true,
      changes: [
        { fileId: baseId + 3, linesAdded: 55, linesDeleted: 22 },
        { fileId: baseId + 4, linesAdded: 42, linesDeleted: 17 },
      ],
    },
    {
      id: baseId + 103,
      sha: `${((seed >> 8) % 0xffffff).toString(16).padStart(6, '0')}c47d9e12`,
      authorId: authors[1].id,
      committedAt: daysAgoIso(14),
      message: 'feat: add structured request validation in API router',
      isBugfix: false,
      changes: [
        { fileId: baseId + 5, linesAdded: 48, linesDeleted: 15 },
        { fileId: baseId + 6, linesAdded: 32, linesDeleted: 10 },
      ],
    },
    {
      id: baseId + 104,
      sha: `${((seed >> 12) % 0xffffff).toString(16).padStart(6, '0')}d22a5f88`,
      authorId: authors[2].id,
      committedAt: daysAgoIso(21),
      message: 'refactor: decouple scheduler queue backoff from core engine',
      isBugfix: false,
      changes: [
        { fileId: baseId + 1, linesAdded: 44, linesDeleted: 51 },
        { fileId: baseId + 2, linesAdded: 49, linesDeleted: 21 },
        { fileId: baseId + 5, linesAdded: 19, linesDeleted: 8 },
      ],
    },
    {
      id: baseId + 105,
      sha: `${((seed >> 16) % 0xffffff).toString(16).padStart(6, '0')}e90c3a44`,
      authorId: authors[0].id,
      committedAt: daysAgoIso(34),
      message: 'fix: handle truncated WAL checksum header on crash recovery',
      isBugfix: true,
      changes: [
        { fileId: baseId + 3, linesAdded: 37, linesDeleted: 12 },
        { fileId: baseId + 4, linesAdded: 46, linesDeleted: 19 },
      ],
    },
  ];

  return buildComputedRepo(
    id,
    url,
    name,
    'main',
    authors,
    files,
    commits,
    new Set<string>([`${baseId + 1}:${baseId + 2}`, `${baseId + 5}:${baseId + 6}`]),
  );
}

class LegacyLensStore {
  private repos = new Map<number, RepoRecord>();
  private jobs = new Map<number, JobStatus>();
  private nextRepoId = 3;
  private nextJobId = 100;

  constructor() {
    const r1 = seedCommerceEngine();
    const r2 = seedIdentityGateway();
    this.repos.set(r1.id, r1);
    this.repos.set(r2.id, r2);
  }

  private toSummary(r: RepoRecord): RepoSummary {
    return {
      id: r.id,
      url: r.url,
      name: r.name,
      defaultBranch: r.defaultBranch,
      status: r.status,
      lastAnalyzedSha: r.lastAnalyzedSha,
      createdAt: r.createdAt,
      fileCount: r.files.length,
      commitCount: r.commits.length,
      authorCount: r.authors.length,
      couplingCount: r.couplingPairs.length,
      criticalBusFactorFiles: r.hotspots.filter((h) => h.busFactor === 1).length,
    };
  }

  listRepos(): RepoSummary[] {
    return Array.from(this.repos.values())
      .sort((a, b) => {
        const aSeeded = a.id <= 2;
        const bSeeded = b.id <= 2;
        if (!aSeeded && bSeeded) return -1;
        if (aSeeded && !bSeeded) return 1;
        if (aSeeded && bSeeded) return a.id - b.id;
        return b.id - a.id;
      })
      .map((r) => this.toSummary(r));
  }

  getRepo(id: number): RepoSummary | null {
    const r = this.repos.get(id);
    return r ? this.toSummary(r) : null;
  }

  submitRepo(rawUrl: string): { repoId: number; jobId: number; name: string; status: string; url: string } {
    const url = validateRepoUrl(rawUrl);
    const existing = Array.from(this.repos.values()).find((r) => r.url === url);
    const repoId = existing ? existing.id : this.nextRepoId++;
    const name = extractRepoName(url);
    const jobId = this.nextJobId++;

    const pendingRepo: RepoRecord = existing
      ? { ...existing, status: 'QUEUED' }
      : {
          id: repoId,
          url,
          name,
          defaultBranch: 'main',
          status: 'QUEUED',
          lastAnalyzedSha: null,
          createdAt: new Date().toISOString(),
          authors: [],
          files: [],
          commits: [],
          importLinks: new Set(),
          hotspots: [],
          busFactorByModule: [],
          couplingPairs: [],
        };

    this.repos.set(repoId, pendingRepo);

    const job: JobStatus = {
      id: jobId,
      repoId,
      type: 'FULL_ANALYSIS',
      status: 'QUEUED',
      progress: 0,
      error: null,
      startedAt: null,
      finishedAt: null,
    };
    this.jobs.set(jobId, job);

    // Progressively analyze asynchronously to simulate worker queue execution
    const stages: Array<[number, number, 'RUNNING' | 'COMPLETED']> = [
      [250, 30, 'RUNNING'],
      [550, 65, 'RUNNING'],
      [900, 100, 'COMPLETED'],
    ];

    for (const [delayMs, progress, status] of stages) {
      setTimeout(() => {
        const currentJob = this.jobs.get(jobId);
        if (!currentJob) return;
        if (status === 'RUNNING') {
          this.jobs.set(jobId, {
            ...currentJob,
            status: 'RUNNING',
            progress,
            startedAt: currentJob.startedAt ?? new Date().toISOString(),
          });
          const curRepo = this.repos.get(repoId);
          if (curRepo) {
            this.repos.set(repoId, { ...curRepo, status: 'ANALYZING' });
          }
        } else {
          const analyzed = existing
            ? { ...existing, status: 'READY' as const }
            : generateRepoFromUrl(repoId, url, name);
          this.repos.set(repoId, analyzed);
          this.jobs.set(jobId, {
            ...currentJob,
            status: 'COMPLETED',
            progress: 100,
            finishedAt: new Date().toISOString(),
          });
        }
      }, delayMs);
    }

    return { repoId, jobId, name, status: 'QUEUED', url };
  }

  getJob(jobId: number): JobStatus | null {
    return this.jobs.get(jobId) ?? null;
  }

  getHotspots(repoId: number, limit = 50): HotspotItem[] | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;
    return repo.hotspots.slice(0, Math.max(1, Math.min(limit, 500)));
  }

  getBusFactor(repoId: number, by = 'module'): BusFactorGroup[] | HotspotItem[] | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;
    if (by === 'file') {
      return repo.hotspots;
    }
    return repo.busFactorByModule;
  }

  getCoupling(repoId: number, minConfidence = 0.6): CouplingPair[] | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;
    return repo.couplingPairs.filter((cp) => cp.confidence >= minConfidence);
  }

  getFileDetail(repoId: number, fileId: number): FileDetail | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;
    const metrics = repo.hotspots.find((h) => h.fileId === fileId);
    if (!metrics) return null;

    const authorMap = new Map(repo.authors.map((a) => [a.id, a]));
    const authorStats = new Map<number, { commits: number; lines: number }>();
    const recentCommits: CommitSummary[] = [];

    for (const c of repo.commits) {
      const ch = c.changes.find((item) => item.fileId === fileId);
      if (!ch) continue;
      const author = authorMap.get(c.authorId);
      const prev = authorStats.get(c.authorId) ?? { commits: 0, lines: 0 };
      authorStats.set(c.authorId, {
        commits: prev.commits + 1,
        lines: prev.lines + ch.linesAdded + ch.linesDeleted,
      });
      recentCommits.push({
        id: c.id,
        sha: c.sha,
        authorName: author?.name ?? 'Unknown',
        authorEmail: author?.email ?? 'unknown@repo.dev',
        committedAt: c.committedAt,
        message: c.message,
        isBugfix: c.isBugfix,
        linesAdded: ch.linesAdded,
        linesDeleted: ch.linesDeleted,
      });
    }

    const totalTouches = Array.from(authorStats.values()).reduce((s, a) => s + a.commits, 0) || 1;
    const authors: AuthorShare[] = Array.from(authorStats.entries())
      .map(([aid, st]) => {
        const a = authorMap.get(aid);
        return {
          authorId: aid,
          name: a?.name ?? 'Unknown',
          email: a?.email ?? 'unknown@repo.dev',
          commitCount: st.commits,
          linesChanged: st.lines,
          share: Number((st.commits / totalTouches).toFixed(4)),
        };
      })
      .sort((a, b) => b.commitCount - a.commitCount);

    const coupledFiles: CoupledFileRef[] = repo.couplingPairs
      .filter((cp) => cp.fileAId === fileId || cp.fileBId === fileId)
      .map((cp) => {
        const isA = cp.fileAId === fileId;
        return {
          fileId: isA ? cp.fileBId : cp.fileAId,
          path: isA ? cp.fileBPath : cp.fileAPath,
          module: isA ? cp.fileBModule : cp.fileAModule,
          coChanges: cp.coChanges,
          support: cp.support,
          confidence: cp.confidence,
          hasImportLink: cp.hasImportLink,
        };
      })
      .sort((a, b) => b.confidence - a.confidence || b.coChanges - a.coChanges);

    return {
      metrics,
      authors,
      recentCommits: recentCommits.sort((a, b) => b.committedAt.localeCompare(a.committedAt)),
      coupledFiles,
    };
  }

  recommendReviewers(repoId: number, filePaths: string[]): ReviewerRecommendation[] | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;

    const targetPaths = new Set(filePaths);
    const matchingFiles = repo.files.filter((f) => targetPaths.has(f.path));
    const fileIdToPath = new Map(matchingFiles.map((f) => [f.id, f.path]));
    const authorMap = new Map(repo.authors.map((a) => [a.id, a]));

    const grouped = new Map<string, { authorId: number; path: string; count: number; latest: string }>();
    for (const c of repo.commits) {
      for (const ch of c.changes) {
        const path = fileIdToPath.get(ch.fileId);
        if (!path) continue;
        const key = `${c.authorId}:${path}`;
        const prev = grouped.get(key);
        if (!prev) {
          grouped.set(key, { authorId: c.authorId, path, count: 1, latest: c.committedAt });
        } else {
          grouped.set(key, {
            authorId: c.authorId,
            path,
            count: prev.count + 1,
            latest: c.committedAt > prev.latest ? c.committedAt : prev.latest,
          });
        }
      }
    }

    const touches: AuthorTouchInput[] = Array.from(grouped.values()).map((g) => {
      const a = authorMap.get(g.authorId);
      return {
        authorId: g.authorId,
        name: a?.name ?? 'Unknown',
        email: a?.email ?? 'unknown@repo.dev',
        filePath: g.path,
        commitCount: g.count,
        lastTouchedAt: g.latest,
      };
    });

    return rankReviewers(touches, filePaths.length, REFERENCE_NOW);
  }

  searchCommitsForQuestion(repoId: number, question: string): CommitSummary[] | null {
    const repo = this.repos.get(repoId);
    if (!repo) return null;
    const authorMap = new Map(repo.authors.map((a) => [a.id, a]));

    return repo.commits
      .map((c) => {
        const a = authorMap.get(c.authorId);
        const linesAdded = c.changes.reduce((s, ch) => s + ch.linesAdded, 0);
        const linesDeleted = c.changes.reduce((s, ch) => s + ch.linesDeleted, 0);
        return {
          id: c.id,
          sha: c.sha,
          authorName: a?.name ?? 'Unknown',
          authorEmail: a?.email ?? 'unknown@repo.dev',
          committedAt: c.committedAt,
          message: c.message,
          isBugfix: c.isBugfix,
          linesAdded,
          linesDeleted,
          similarity: scoreCommitRelevance(question, c.message, c.isBugfix),
        };
      })
      .sort((a, b) => (b.similarity ?? 0) - (a.similarity ?? 0))
      .slice(0, 6);
  }
}

export const legacyLensStore = new LegacyLensStore();
