import type {
  AskResponse,
  BusFactorGroup,
  CouplingPair,
  CreateRepoResponse,
  FileDetail,
  HotspotItem,
  JobStatus,
  RepoSummary,
  ReviewerRecommendation,
} from '../types/legacylens';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string; message?: string };
      message = body.error || body.message || message;
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(message);
  }

  return (await res.json()) as T;
}

export const api = {
  listRepos(): Promise<RepoSummary[]> {
    return requestJson<RepoSummary[]>('/api/repos');
  },
  submitRepo(url: string): Promise<CreateRepoResponse> {
    return requestJson<CreateRepoResponse>('/api/repos', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },
  getRepo(repoId: number): Promise<RepoSummary> {
    return requestJson<RepoSummary>(`/api/repos/${repoId}`);
  },
  getHotspots(repoId: number, limit = 50): Promise<HotspotItem[]> {
    return requestJson<HotspotItem[]>(`/api/repos/${repoId}/hotspots?limit=${limit}`);
  },
  getBusFactor(repoId: number, by: 'module' | 'file' = 'module'): Promise<BusFactorGroup[]> {
    return requestJson<BusFactorGroup[]>(`/api/repos/${repoId}/bus-factor?by=${by}`);
  },
  getCoupling(repoId: number, minConfidence = 0.6): Promise<CouplingPair[]> {
    return requestJson<CouplingPair[]>(
      `/api/repos/${repoId}/coupling?minConfidence=${minConfidence.toFixed(2)}`,
    );
  },
  getFileDetail(repoId: number, fileId: number): Promise<FileDetail> {
    return requestJson<FileDetail>(`/api/repos/${repoId}/files/${fileId}`);
  },
  recommendReviewers(repoId: number, files: string[]): Promise<ReviewerRecommendation[]> {
    return requestJson<ReviewerRecommendation[]>(`/api/repos/${repoId}/reviewers`, {
      method: 'POST',
      body: JSON.stringify({ files }),
    });
  },
  askHistory(repoId: number, question: string): Promise<AskResponse> {
    return requestJson<AskResponse>(`/api/repos/${repoId}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },
  getJob(jobId: number): Promise<JobStatus> {
    return requestJson<JobStatus>(`/api/jobs/${jobId}`);
  },
  async exportRepoReport(repoId: number): Promise<{ blob: Blob; filename: string }> {
    const res = await fetch(`${API_BASE}/api/repos/${repoId}/export`);
    if (!res.ok) {
      throw new Error(`Export failed (${res.status})`);
    }
    const disposition = res.headers.get('Content-Disposition') ?? '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] ?? `repository-${repoId}-analysis.json`;
    const text = await res.text();
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    return { blob, filename };
  },
};
