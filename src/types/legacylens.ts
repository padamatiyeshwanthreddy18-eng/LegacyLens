export interface RepoSummary {
  id: number;
  url: string;
  name: string;
  defaultBranch: string;
  status: 'QUEUED' | 'ANALYZING' | 'READY' | 'FAILED';
  lastAnalyzedSha: string | null;
  createdAt: string;
  fileCount: number;
  commitCount: number;
  authorCount: number;
  couplingCount: number;
  criticalBusFactorFiles: number;
}

export interface CreateRepoResponse {
  repoId: number;
  jobId: number;
  name: string;
  status: string;
  url: string;
}

export interface HotspotItem {
  fileId: number;
  path: string;
  language: string;
  module: string;
  currentLoc: number;
  complexity: number;
  churn: number;
  commitCount: number;
  hotspotScore: number;
  authorCount: number;
  busFactor: number;
  topOwnerName: string;
  topOwnerShare: number;
}

export interface BusFactorGroup {
  key: string;
  fileCount: number;
  authorCount: number;
  busFactor: number;
  topOwnerName: string;
  topOwnerShare: number;
  totalChurn: number;
}

export interface CouplingPair {
  fileAId: number;
  fileAPath: string;
  fileAModule: string;
  fileBId: number;
  fileBPath: string;
  fileBModule: string;
  coChanges: number;
  support: number;
  confidence: number;
  hasImportLink: boolean;
}

export interface CommitSummary {
  id: number;
  sha: string;
  authorName: string;
  authorEmail: string;
  committedAt: string;
  message: string;
  isBugfix: boolean;
  linesAdded: number;
  linesDeleted: number;
  similarity?: number | null;
}

export interface AuthorShare {
  authorId: number;
  name: string;
  email: string;
  commitCount: number;
  linesChanged: number;
  share: number;
}

export interface CoupledFileRef {
  fileId: number;
  path: string;
  module: string;
  coChanges: number;
  support: number;
  confidence: number;
  hasImportLink: boolean;
}

export interface FileDetail {
  metrics: HotspotItem;
  authors: AuthorShare[];
  recentCommits: CommitSummary[];
  coupledFiles: CoupledFileRef[];
}

export interface ReviewerRecommendation {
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

export interface AskResponse {
  question: string;
  answer: string;
  citedCommits: CommitSummary[];
}

export interface JobStatus {
  id: number;
  repoId: number;
  type: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  progress: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}
