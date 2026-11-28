import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { legacyLensStore } from './server/store';
import { buildReportFilename, buildRepositoryJsonReport } from './src/lib/exportReport';
import type { CommitSummary } from './src/types/legacylens';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function synthesizeAnswer(
  repoName: string,
  question: string,
  commits: CommitSummary[],
): string {
  if (commits.length === 0) {
    return `No commits in ${repoName} matched "${question}".`;
  }

  const bugfixCount = commits.filter((c) => c.isBugfix).length;
  const authors = Array.from(new Set(commits.map((c) => c.authorName))).slice(0, 3).join(', ');
  const top = commits[0];
  const secondary = commits[1];
  const baseSummary = `Across ${commits.length} retrieved commits in ${repoName} (${bugfixCount} bugfixes), primary activity came from ${authors}. The strongest match is ${top.sha.slice(0, 7)} ("${top.message}", +${top.linesAdded}/-${top.linesDeleted} lines on ${top.committedAt.slice(0, 10)}).`;
  if (secondary) {
    return `${baseSummary} Related history includes ${secondary.sha.slice(0, 7)} ("${secondary.message}") by ${secondary.authorName}.`;
  }
  return baseSummary;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/repos', (_req, res) => {
    res.json(legacyLensStore.listRepos());
  });

  app.post('/api/repos', (req, res) => {
    try {
      const url = typeof req.body?.url === 'string' ? req.body.url : '';
      const created = legacyLensStore.submitRepo(url);
      res.status(202).json(created);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid repository URL',
      });
    }
  });

  app.get('/api/repos/:id', (req, res) => {
    const id = Number(req.params.id);
    const repo = legacyLensStore.getRepo(id);
    if (!repo) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(repo);
  });

  app.get('/api/repos/:id/hotspots', (req, res) => {
    const id = Number(req.params.id);
    const limit = Number(req.query.limit ?? 50);
    const result = legacyLensStore.getHotspots(id, Number.isFinite(limit) ? limit : 50);
    if (!result) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(result);
  });

  app.get('/api/repos/:id/bus-factor', (req, res) => {
    const id = Number(req.params.id);
    const by = typeof req.query.by === 'string' ? req.query.by : 'module';
    const result = legacyLensStore.getBusFactor(id, by);
    if (!result) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(result);
  });

  app.get('/api/repos/:id/coupling', (req, res) => {
    const id = Number(req.params.id);
    const minConfidence = Number(req.query.minConfidence ?? 0.6);
    const bounded = Number.isFinite(minConfidence)
      ? Math.max(0, Math.min(1, minConfidence))
      : 0.6;
    const result = legacyLensStore.getCoupling(id, bounded);
    if (!result) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(result);
  });

  app.get('/api/repos/:id/files/:fileId', (req, res) => {
    const repoId = Number(req.params.id);
    const fileId = Number(req.params.fileId);
    const detail = legacyLensStore.getFileDetail(repoId, fileId);
    if (!detail) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.json(detail);
  });

  app.post('/api/repos/:id/reviewers', (req, res) => {
    const repoId = Number(req.params.id);
    const files = Array.isArray(req.body?.files)
      ? req.body.files.filter((f: unknown): f is string => typeof f === 'string' && f.trim().length > 0)
      : [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Select at least one file path to recommend reviewers.' });
      return;
    }
    const recommendations = legacyLensStore.recommendReviewers(repoId, files);
    if (!recommendations) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    res.json(recommendations);
  });

  app.post('/api/repos/:id/ask', async (req, res) => {
    const repoId = Number(req.params.id);
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      res.status(400).json({ error: 'Question must not be empty.' });
      return;
    }
    const repo = legacyLensStore.getRepo(repoId);
    const citedCommits = legacyLensStore.searchCommitsForQuestion(repoId, question);
    if (!repo || !citedCommits) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }
    const answer = await synthesizeAnswer(repo.name, question, citedCommits);
    res.json({ question, answer, citedCommits });
  });

  app.get('/api/repos/:id/export', (req, res) => {
    const repoId = Number(req.params.id);
    const repo = legacyLensStore.getRepo(repoId);
    const hotspots = legacyLensStore.getHotspots(repoId, 500);
    const busFactorRaw = legacyLensStore.getBusFactor(repoId, 'module');
    const couplingPairs = legacyLensStore.getCoupling(repoId, 0);

    if (!repo || !hotspots || !busFactorRaw || !couplingPairs) {
      res.status(404).json({ error: 'Repository not found' });
      return;
    }

    const exportedAtIso = new Date().toISOString();
    const report = buildRepositoryJsonReport({
      repository: repo,
      hotspots,
      busFactorByModule: busFactorRaw as import('./src/types/legacylens').BusFactorGroup[],
      couplingPairs,
      exportedAtIso,
    });
    const filename = buildReportFilename(repo.name, exportedAtIso);

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(report, null, 2));
  });

  app.get('/api/jobs/:id', (req, res) => {
    const jobId = Number(req.params.id);
    const job = legacyLensStore.getJob(jobId);
    if (!job) {
      res.status(404).json({ error: 'Job not found' });
      return;
    }
    res.json(job);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LegacyLens server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
