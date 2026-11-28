from __future__ import annotations

import os
import re

_TS_JS_IMPORT_RE = re.compile(
    r"""(?:import\s+.*?\s+from\s+|require\s*\(\s*)['"]([^'"]+)['"]"""
)
_PY_IMPORT_RE = re.compile(
    r"""^\s*(?:from\s+([A-Za-z0-9_.]+)\s+import|import\s+([A-Za-z0-9_.]+))""",
    re.MULTILINE,
)
_JAVA_IMPORT_RE = re.compile(r"""^\s*import\s+(?:static\s+)?([A-Za-z0-9_.]+)\s*;""", re.MULTILINE)


def detect_import_links(file_contents: dict[str, str], path_to_id: dict[str, int]) -> set[tuple[int, int]]:
    """
    Lightweight static import-link detector across TS/JS, Python, and Java files.
    Returns undirected sorted pairs (min_id, max_id).
    """
    links: set[tuple[int, int]] = set()
    all_paths = set(path_to_id.keys())

    # Map normalized suffixes for quick Java/Python module resolution
    stem_index: dict[str, list[str]] = {}
    for p in all_paths:
        no_ext = os.path.splitext(p)[0]
        dotted = no_ext.replace("/", ".")
        stem_index.setdefault(dotted, []).append(p)
        base = os.path.basename(no_ext)
        stem_index.setdefault(base, []).append(p)

    for src_path, content in file_contents.items():
        src_id = path_to_id.get(src_path)
        if src_id is None or not content:
            continue
        src_dir = os.path.dirname(src_path)

        # TS/JS relative imports
        for match in _TS_JS_IMPORT_RE.finditer(content):
            spec = match.group(1)
            if spec.startswith("."):
                resolved_base = os.path.normpath(os.path.join(src_dir, spec)).replace("\\", "/")
                candidates = [
                    resolved_base,
                    f"{resolved_base}.ts",
                    f"{resolved_base}.tsx",
                    f"{resolved_base}.js",
                    f"{resolved_base}.jsx",
                    f"{resolved_base}/index.ts",
                    f"{resolved_base}/index.tsx",
                ]
                for cand in candidates:
                    if cand in path_to_id and path_to_id[cand] != src_id:
                        target_id = path_to_id[cand]
                        links.add((min(src_id, target_id), max(src_id, target_id)))
                        break

        # Python imports
        for match in _PY_IMPORT_RE.finditer(content):
            mod = match.group(1) or match.group(2)
            if not mod:
                continue
            mod_clean = mod.lstrip(".")
            for dotted_key, targets in stem_index.items():
                if dotted_key.endswith(mod_clean):
                    for t in targets:
                        tid = path_to_id[t]
                        if tid != src_id:
                            links.add((min(src_id, tid), max(src_id, tid)))

        # Java imports
        for match in _JAVA_IMPORT_RE.finditer(content):
            fqcn = match.group(1)
            for dotted_key, targets in stem_index.items():
                if dotted_key.endswith(fqcn.replace(".", "/")):
                    for t in targets:
                        tid = path_to_id[t]
                        if tid != src_id:
                            links.add((min(src_id, tid), max(src_id, tid)))
                elif dotted_key.endswith(fqcn):
                    for t in targets:
                        tid = path_to_id[t]
                        if tid != src_id:
                            links.add((min(src_id, tid), max(src_id, tid)))

    return links
