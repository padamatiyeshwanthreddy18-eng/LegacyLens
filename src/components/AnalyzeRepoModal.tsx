import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/api';
import { validateRepoUrl } from '../lib/analyzers';
import type { JobStatus } from '../types/legacylens';

interface AnalyzeRepoModalProps {
  open: boolean;
  onClose: () => void;
  onCompleted: (repoId: number) => void;
}

const SAMPLE_URLS = [
  'https://github.com/spring-projects/spring-petclinic.git',
  'https://github.com/pallets/flask.git',
];

export function AnalyzeRepoModal({ open, onClose, onCompleted }: AnalyzeRepoModalProps) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeJob, setActiveJob] = useState<JobStatus | null>(null);

  useEffect(() => {
    if (!activeJob || activeJob.status === 'COMPLETED' || activeJob.status === 'FAILED') {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const updated = await api.getJob(activeJob.id);
        setActiveJob(updated);
        if (updated.status === 'COMPLETED') {
          window.clearInterval(timer);
          onCompleted(updated.repoId);
          setUrl('');
          setActiveJob(null);
          setSubmitting(false);
          onClose();
        } else if (updated.status === 'FAILED') {
          window.clearInterval(timer);
          setError(updated.error || 'Analysis job failed.');
          setSubmitting(false);
        }
      } catch (err) {
        window.clearInterval(timer);
        setError(err instanceof Error ? err.message : 'Unable to check job progress.');
        setSubmitting(false);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [activeJob, onClose, onCompleted]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    let normalized = '';
    try {
      normalized = validateRepoUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid repository URL.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitRepo(normalized);
      const job = await api.getJob(res.jobId);
      setActiveJob(job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to enqueue repository.');
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="analyze-repo-title"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <h2 id="analyze-repo-title" className="font-display text-lg font-semibold text-slate-900">
            Analyze Git Repository
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close analyze repository dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="git-repo-url" className="block text-sm font-medium text-slate-700 mb-1.5">
              Git Repository URL
            </label>
            <input
              id="git-repo-url"
              type="text"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://github.com/organization/repository.git"
              disabled={submitting}
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none disabled:bg-slate-50"
            />
            {error && (
              <p role="alert" className="mt-2 text-xs font-medium text-red-600">
                {error}
              </p>
            )}
          </div>

          <div className="text-xs text-slate-500">
            <span>Quick fill: </span>
            {SAMPLE_URLS.map((sample, idx) => (
              <span key={sample}>
                {idx > 0 && <span aria-hidden="true"> · </span>}
                <button
                  type="button"
                  onClick={() => {
                    setUrl(sample);
                    setError(null);
                  }}
                  disabled={submitting}
                  className="text-blue-700 hover:underline font-mono"
                >
                  {sample.split('/').slice(-2).join('/')}
                </button>
              </span>
            ))}
          </div>

          {activeJob && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between text-xs font-medium text-slate-700 mb-2">
                <span>Job #{activeJob.id} · {activeJob.status}</span>
                <span className="font-mono tabular-nums">{activeJob.progress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full bg-blue-700 transition-all duration-200"
                  style={{ width: `${activeJob.progress}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {submitting ? 'Analyzing...' : 'Start Analysis'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
