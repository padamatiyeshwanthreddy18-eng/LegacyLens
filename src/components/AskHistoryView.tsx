import { useState } from 'react';
import { Send } from 'lucide-react';
import { api } from '../lib/api';
import type { AskResponse } from '../types/legacylens';

interface AskHistoryViewProps {
  repoId: number;
  repoName: string;
}

const SUGGESTED_QUESTIONS = [
  'Why were there recent bugfixes in pricing or tax calculation?',
  'Which commits modified webhook handling or ledger reconciliation?',
  'What changes were made to authentication, JWT, or RBAC?',
];

export function AskHistoryView({ repoId, repoName }: AskHistoryViewProps) {
  const [question, setQuestion] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AskResponse | null>(null);

  async function runQuery(q: string) {
    const trimmed = q.trim();
    if (!trimmed) {
      setError('Enter a question about the repository commit history.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await api.askHistory(repoId, trimmed);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer question.');
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    runQuery(question);
  }

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Ask Commit History
        </h2>
        <p className="text-xs text-slate-500 mt-1">
          Semantic search across commit messages in <span className="font-mono text-slate-700">{repoName}</span> backed by 384-dimensional commit embeddings.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col sm:flex-row gap-3">
          <label htmlFor="ask-history-input" className="sr-only">
            Ask a question about commit history
          </label>
          <input
            id="ask-history-input"
            type="text"
            value={question}
            onChange={(e) => {
              setQuestion(e.target.value);
              if (error) setError(null);
            }}
            placeholder="e.g., Why did we refactor inventory reservation locks?"
            className="flex-1 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Send className="h-4 w-4" />
            <span>{loading ? 'Searching...' : 'Ask History'}</span>
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-red-600">
            {error}
          </p>
        )}

        <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500">
          <span>Sample questions:</span>
          {SUGGESTED_QUESTIONS.map((sample, idx) => (
            <span key={sample} className="inline-flex items-center gap-3">
              {idx > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
              <button
                type="button"
                onClick={() => {
                  setQuestion(sample);
                  runQuery(sample);
                }}
                className="text-left text-blue-700 hover:underline"
              >
                {sample}
              </button>
            </span>
          ))}
        </div>
      </section>

      {loading && (
        <div className="space-y-4">
          <div className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
          <div className="h-48 rounded-xl border border-slate-200 bg-white animate-pulse" />
        </div>
      )}

      {!loading && result && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-6">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Synthesized Answer
            </h3>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-800">
              {result.answer}
            </p>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900">
                Cited Commits ({result.citedCommits.length})
              </h3>
              <span className="text-xs text-slate-500">Ranked by vector similarity</span>
            </div>

            {result.citedCommits.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                No commits matched this query.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {result.citedCommits.map((commit) => (
                  <div key={commit.id} className="px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900">{commit.message}</p>
                      <p className="mt-1 text-xs text-slate-500 font-mono">
                        {commit.sha.slice(0, 7)} · {commit.authorName} · {commit.committedAt.slice(0, 10)}
                        {commit.isBugfix ? ' · Bugfix' : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0 font-mono text-xs tabular-nums">
                      {typeof commit.similarity === 'number' && (
                        <p className="font-semibold text-blue-700">
                          {Math.round(commit.similarity * 100)}% match
                        </p>
                      )}
                      <p className="text-slate-500 mt-0.5">
                        +{commit.linesAdded} / -{commit.linesDeleted}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
