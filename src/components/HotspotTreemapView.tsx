import { useMemo, useRef, useState, useEffect } from 'react';
import * as d3 from 'd3';
import { Search } from 'lucide-react';
import type { HotspotItem, RepoSummary } from '../types/legacylens';

interface HotspotTreemapViewProps {
  repo: RepoSummary;
  hotspots: HotspotItem[];
  loading: boolean;
  onSelectFile: (fileId: number) => void;
}

type SizeMetric = 'currentLoc' | 'churn';

interface TreeModuleNode {
  name: string;
  children: Array<{
    name: string;
    fileId: number;
    value: number;
    item: HotspotItem;
  }>;
}

interface TreeRootNode {
  name: string;
  children: TreeModuleNode[];
}

function getRiskLabel(score: number): { label: string; colorClass: string; fill: string; textFill: string } {
  if (score >= 0.6) {
    return { label: 'Critical', colorClass: 'text-red-700', fill: '#DC2626', textFill: '#FFFFFF' };
  }
  if (score >= 0.3) {
    return { label: 'Elevated', colorClass: 'text-amber-700', fill: '#F59E0B', textFill: '#0F172A' };
  }
  if (score >= 0.12) {
    return { label: 'Moderate', colorClass: 'text-blue-700', fill: '#60A5FA', textFill: '#0F172A' };
  }
  return { label: 'Nominal', colorClass: 'text-slate-600', fill: '#CBD5E1', textFill: '#0F172A' };
}

export function HotspotTreemapView({
  repo,
  hotspots,
  loading,
  onSelectFile,
}: HotspotTreemapViewProps) {
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('all');
  const [sizeMetric, setSizeMetric] = useState<SizeMetric>('currentLoc');
  const [hoveredItem, setHoveredItem] = useState<HotspotItem | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dimensions, setDimensions] = useState({ width: 1000, height: 420 });

  useEffect(() => {
    if (loading) return;
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const measured = Math.floor(el.clientWidth);
      if (measured > 0) {
        setDimensions({ width: measured, height: measured < 640 ? 340 : 420 });
      }
    };
    update();
    const rafId = window.requestAnimationFrame(update);
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [loading, hotspots.length]);

  const modules = useMemo(
    () => Array.from(new Set(hotspots.map((h) => h.module))).sort(),
    [hotspots],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hotspots.filter((h) => {
      if (moduleFilter !== 'all' && h.module !== moduleFilter) return false;
      if (q && !h.path.toLowerCase().includes(q) && !h.topOwnerName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [hotspots, moduleFilter, search]);

  const treemapLayout = useMemo(() => {
    if (filtered.length === 0) return { groups: [], leaves: [] };

    const grouped = new Map<string, HotspotItem[]>();
    for (const item of filtered) {
      const list = grouped.get(item.module) ?? [];
      list.push(item);
      grouped.set(item.module, list);
    }

    const rootData: TreeRootNode = {
      name: repo.name,
      children: Array.from(grouped.entries()).map(([mod, items]) => ({
        name: mod,
        children: items.map((item) => ({
          name: item.path.split('/').pop() ?? item.path,
          fileId: item.fileId,
          value: Math.max(20, sizeMetric === 'currentLoc' ? item.currentLoc : item.churn),
          item,
        })),
      })),
    };

    const hierarchy = d3
      .hierarchy<TreeRootNode | TreeModuleNode | TreeModuleNode['children'][number]>(rootData)
      .sum((d) => ('value' in d ? d.value : 0))
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const layout = d3
      .treemap<TreeRootNode | TreeModuleNode | TreeModuleNode['children'][number]>()
      .size([dimensions.width, dimensions.height])
      .paddingOuter(4)
      .paddingTop(22)
      .paddingInner(3)
      .round(true);

    const root = layout(hierarchy);
    const groups = root.children ?? [];
    const leaves = root.leaves();
    return { groups, leaves };
  }, [filtered, repo.name, sizeMetric, dimensions.width, dimensions.height]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-[420px] rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section aria-label="Repository summary metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Analyzed Files</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {repo.fileCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Across {modules.length} modules</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Commits Indexed</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {repo.commitCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">{repo.authorCount} contributors</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Coupled File Pairs</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {repo.couplingCount}
          </p>
          <p className="mt-1 text-xs text-slate-500">Co-change cap 30 files/commit</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Bus Factor = 1 Files</p>
          <p className="mt-1.5 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {repo.criticalBusFactorFiles}
          </p>
          <p className="mt-1 text-xs text-red-700 font-medium">Single-owner concentration</p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Hotspot Treemap
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Area encodes {sizeMetric === 'currentLoc' ? 'lines of code' : 'total churn'}; color encodes recency-weighted hotspot score. Click any file to inspect.
            </p>
          </div>

          <div className="flex flex-wrap xl:flex-nowrap items-center gap-2.5 shrink-0">
            <div className="relative">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Filter files by path or owner"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter file or owner..."
                className="w-44 rounded-lg border border-slate-200 bg-slate-50 pl-9 pr-3 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by module"
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
            >
              <option value="all">All modules</option>
              {modules.map((mod) => (
                <option key={mod} value={mod}>
                  {mod}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Treemap tile size metric">
              <button
                type="button"
                onClick={() => setSizeMetric('currentLoc')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sizeMetric === 'currentLoc'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Size: LOC
              </button>
              <button
                type="button"
                onClick={() => setSizeMetric('churn')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  sizeMetric === 'churn'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Size: Churn
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-slate-300" aria-hidden="true" />
              Nominal (&lt;0.12)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-blue-400" aria-hidden="true" />
              Moderate (0.12–0.29)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-amber-500" aria-hidden="true" />
              Elevated (0.30–0.59)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-3 rounded-xs bg-red-600" aria-hidden="true" />
              Critical (&ge;0.60)
            </span>
          </div>

          {hoveredItem && (
            <div className="font-mono text-xs text-slate-800 tabular-nums">
              {hoveredItem.path} · Score {hoveredItem.hotspotScore.toFixed(2)} · CCN {hoveredItem.complexity} · Churn {hoveredItem.churn}
            </div>
          )}
        </div>

        <div ref={containerRef} className="mt-3 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
          {filtered.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center p-6 text-center">
              <p className="text-sm font-medium text-slate-700">No files match the current filter.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setModuleFilter('all');
                }}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            </div>
          ) : (
            <svg
              data-testid="hotspot-treemap"
              width={dimensions.width}
              height={dimensions.height}
              viewBox={`0 0 ${dimensions.width} ${dimensions.height}`}
              className="block w-full select-none"
              role="img"
              aria-label="Codebase hotspot treemap grouped by module"
            >
              {treemapLayout.groups.map((group) => {
                const w = Math.max(0, group.x1 - group.x0);
                const h = Math.max(0, group.y1 - group.y0);
                const modName = (group.data as TreeModuleNode).name;
                return (
                  <g key={modName} transform={`translate(${group.x0},${group.y0})`}>
                    <rect
                      width={w}
                      height={h}
                      rx={4}
                      fill="#F1F5F9"
                      stroke="#CBD5E1"
                      strokeWidth={1}
                    />
                    {w > 70 && (
                      <text
                        x={8}
                        y={15}
                        fontSize={11}
                        fontWeight={600}
                        fill="#334155"
                        fontFamily="JetBrains Mono, monospace"
                      >
                        {modName}
                      </text>
                    )}
                  </g>
                );
              })}

              {treemapLayout.leaves.map((leaf) => {
                const node = leaf.data as TreeModuleNode['children'][number];
                const item = node.item;
                const w = Math.max(0, leaf.x1 - leaf.x0);
                const h = Math.max(0, leaf.y1 - leaf.y0);
                const risk = getRiskLabel(item.hotspotScore);
                const isHovered = hoveredItem?.fileId === item.fileId;

                return (
                  <g
                    key={item.fileId}
                    transform={`translate(${leaf.x0},${leaf.y0})`}
                    className="cursor-pointer focus:outline-none"
                    role="button"
                    tabIndex={0}
                    aria-label={`Inspect ${item.path}, hotspot score ${item.hotspotScore.toFixed(2)}`}
                    onClick={() => onSelectFile(item.fileId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectFile(item.fileId);
                      }
                    }}
                    onMouseEnter={() => setHoveredItem(item)}
                    onMouseLeave={() => setHoveredItem(null)}
                  >
                    <rect
                      width={w}
                      height={h}
                      rx={3}
                      fill={risk.fill}
                      stroke={isHovered ? '#0F172A' : '#FFFFFF'}
                      strokeWidth={isHovered ? 2 : 1}
                    />
                    {w > 64 && h > 34 && (
                      <>
                        <text
                          x={6}
                          y={16}
                          fontSize={11}
                          fontWeight={600}
                          fill={risk.textFill}
                          fontFamily="DM Sans, sans-serif"
                        >
                          {node.name.length > Math.floor(w / 7)
                            ? `${node.name.slice(0, Math.max(4, Math.floor(w / 7) - 1))}…`
                            : node.name}
                        </text>
                        <text
                          x={6}
                          y={30}
                          fontSize={10}
                          fill={risk.textFill}
                          opacity={0.9}
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {item.hotspotScore.toFixed(2)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Ranked Hotspots ({filtered.length})
          </h2>
          <span className="text-xs text-slate-500">Sorted by hotspot score</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-2.5">File Path</th>
                <th className="px-4 py-2.5">Module</th>
                <th className="px-4 py-2.5 text-right">LOC</th>
                <th className="px-4 py-2.5 text-right">Complexity</th>
                <th className="px-4 py-2.5 text-right">Churn</th>
                <th className="px-4 py-2.5 text-right">Hotspot</th>
                <th className="px-4 py-2.5">Risk</th>
                <th className="px-4 py-2.5">Top Owner</th>
                <th className="px-5 py-2.5 text-right">Bus Factor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filtered.map((item) => {
                const risk = getRiskLabel(item.hotspotScore);
                return (
                  <tr
                    key={item.fileId}
                    className="hover:bg-slate-50 transition-colors"
                  >
                    <td className="px-5 py-2.5 font-mono text-xs">
                      <button
                        type="button"
                        onClick={() => onSelectFile(item.fileId)}
                        className="text-blue-700 hover:underline text-left font-medium"
                      >
                        {item.path}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600 font-mono">
                      {item.module}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {item.currentLoc}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {item.complexity.toFixed(1)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                      {item.churn}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      {item.hotspotScore.toFixed(3)}
                    </td>
                    <td className={`px-4 py-2.5 text-xs font-medium ${risk.colorClass}`}>
                      {risk.label}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-700">
                      {item.topOwnerName} · {Math.round(item.topOwnerShare * 100)}%
                    </td>
                    <td className="px-5 py-2.5 text-right font-mono text-xs tabular-nums">
                      <span className={item.busFactor === 1 ? 'text-red-700 font-semibold' : 'text-slate-700'}>
                        {item.busFactor}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
