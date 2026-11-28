from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import threading
from collections import defaultdict
from datetime import datetime, timezone

import redis
import uvicorn
from fastapi import FastAPI
from pydantic import BaseModel

from .analyzers.bus_factor import AuthorTouch, compute_file_and_module_bus_factors
from .analyzers.coupling import CommitFiles, compute_coupling_pairs
from .analyzers.embeddings import embed_texts
from .analyzers.hotspot import FileChangeRecord, compute_hotspots
from .analyzers.import_detector import detect_import_links
from .config import WorkerConfig
from .db import WorkerRepository
from .extractor import analyze_workspace_complexity, extract_git_history, infer_module

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
logger = logging.getLogger("legacylens.worker")

app = FastAPI(title="LegacyLens Embedding Sidecar")
_config = WorkerConfig()


class EmbedRequest(BaseModel):
    texts: list[str]


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/embed")
def embed(req: EmbedRequest) -> dict[str, list[list[float]]]:
    return {"embeddings": embed_texts(req.texts, model_name=_config.embedding_model)}


def clone_repository(url: str, dest_dir: str) -> None:
    if os.path.exists(dest_dir):
        shutil.rmtree(dest_dir)
    os.makedirs(os.path.dirname(dest_dir), exist_ok=True)
    subprocess.run(
        ["git", "clone", "--no-single-branch", url, dest_dir],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )


def process_job(payload: dict, config: WorkerConfig, db: WorkerRepository) -> None:
    job_id = int(payload["jobId"])
    repo_id = int(payload["repoId"])
    repo_url = str(payload["url"])

    clone_dir = os.path.join(config.clone_root, f"repo-{repo_id}")
    try:
        logger.info("Starting job %s for repo %s (%s)", job_id, repo_id, repo_url)
        db.update_job(job_id, "RUNNING", 5, started=True)
        db.update_repo_status(repo_id, "ANALYZING")

        clone_repository(repo_url, clone_dir)
        db.update_job(job_id, "RUNNING", 25)

        commits = extract_git_history(clone_dir)
        static_files = analyze_workspace_complexity(clone_dir)
        db.update_job(job_id, "RUNNING", 50)

        messages = [c.message or "(no commit message)" for c in commits]
        embeddings = embed_texts(messages, model_name=config.embedding_model)
        db.update_job(job_id, "RUNNING", 70)

        path_to_id, email_to_author_id, sha_to_commit_id, _ = db.persist_extracted_entities(
            repo_id=repo_id,
            commits=commits,
            embeddings=embeddings,
            static_files=static_files,
        )

        # Compute hotspot scores
        complexities = {
            fid: (static_files[p].complexity if p in static_files else 1.0)
            for p, fid in path_to_id.items()
        }
        change_records: list[FileChangeRecord] = []
        author_touches: list[AuthorTouch] = []
        commit_files: list[CommitFiles] = []
        file_commit_counts: dict[int, int] = defaultdict(int)

        for c in commits:
            cid = sha_to_commit_id[c.sha]
            aid = email_to_author_id[c.author_email]
            touched_fids: list[int] = []
            for ch in c.changes:
                fid = path_to_id[ch.path]
                touched_fids.append(fid)
                file_commit_counts[fid] += 1
                change_records.append(
                    FileChangeRecord(
                        file_id=fid,
                        lines_added=ch.lines_added,
                        lines_deleted=ch.lines_deleted,
                        committed_at=c.committed_at,
                    )
                )
                mod = static_files[ch.path].module if ch.path in static_files else infer_module(ch.path)
                author_touches.append(
                    AuthorTouch(file_id=fid, module=mod, author_id=aid, weight=1)
                )
            commit_files.append(CommitFiles(commit_id=cid, file_ids=tuple(touched_fids)))

        hotspots = compute_hotspots(
            file_complexities=complexities,
            changes=change_records,
            reference_time=datetime.now(timezone.utc),
            half_life_days=config.recency_half_life_days,
        )
        file_ownership, _ = compute_file_and_module_bus_factors(author_touches)

        import_links = detect_import_links(
            {p: sf.content for p, sf in static_files.items()},
            path_to_id,
        )
        coupling_pairs = compute_coupling_pairs(
            commits=commit_files,
            max_files_per_commit=config.max_coupling_files,
            min_co_changes=2,
            import_links=import_links,
        )
        db.update_job(job_id, "RUNNING", 90)

        db.persist_computed_metrics(
            repo_id=repo_id,
            hotspots=hotspots,
            ownership=file_ownership,
            file_commit_counts=dict(file_commit_counts),
            coupling_pairs=coupling_pairs,
        )

        latest_sha = commits[-1].sha if commits else None
        db.update_repo_status(repo_id, "READY", last_analyzed_sha=latest_sha)
        db.update_job(job_id, "COMPLETED", 100, finished=True)
        logger.info("Completed job %s for repo %s", job_id, repo_id)
    except Exception as exc:
        logger.exception("Job %s failed: %s", job_id, exc)
        db.update_repo_status(repo_id, "FAILED")
        db.update_job(job_id, "FAILED", 100, error=str(exc), finished=True)


def run_worker_loop() -> None:
    db = WorkerRepository(_config.database_url)
    r = redis.from_url(_config.redis_url, decode_responses=True)
    logger.info("Worker listening on Redis queue %s", _config.redis_queue_key)
    while True:
        item = r.blpop(_config.redis_queue_key, timeout=5)
        if not item:
            continue
        _, raw_payload = item
        try:
            payload = json.loads(raw_payload)
            process_job(payload, _config, db)
        except Exception as exc:
            logger.exception("Malformed job payload %s: %s", raw_payload, exc)


def main() -> None:
    worker_thread = threading.Thread(target=run_worker_loop, daemon=True)
    worker_thread.start()
    uvicorn.run(app, host="0.0.0.0", port=_config.embedding_server_port)


if __name__ == "__main__":
    main()
