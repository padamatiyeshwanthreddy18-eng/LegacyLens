import { useEffect, useMemo, useRef, useState } from 'react';
import * as d3 from 'd3';
import type { CouplingPair } from '../types/legacylens';

interface CouplingGraphViewProps {
  pairs: CouplingPair[];
  minConfidence: number;
  onChangeMinConfidence: (value: number) => void;
  loading: boolean;
  onSelectFile: (fileId: number) => void;
}

type LinkFilter = 'all' | 'hidden' | 'import';

interface GraphNode extends d3.SimulationNodeDatum {
  id: number;
  label: string;
  fullPath: string;
  module: string;
  degree: number;
}

interface GraphLink extends d3.SimulationLinkDatum<GraphNode> {
  source: number | GraphNode;
  target: number | GraphNode;
  confidence: number;
  coChanges: number;
  hasImportLink: boolean;
}

const MODULE_COLORS = [
  '#1D4ED8',
  '#0F766E',
  '#B45309',
  '#7C3AED',
  '#BE123C',
  '#0369A1',
];

export function CouplingGraphView({
  pairs,
  minConfidence,
  onChangeMinConfidence,
  loading,
  onSelectFile,
}: CouplingGraphViewProps) {
  const [linkFilter, setLinkFilter] = useState<LinkFilter>('all');
  const [hoveredPair, setHoveredPair] = useState<CouplingPair | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(1000);

  const visiblePairs = useMemo(() => {
    return pairs.filter((p) => {
      if (linkFilter === 'hidden') return !p.hasImportLink;
      if (linkFilter === 'import') return p.hasImportLink;
      return true;
    });
  }, [pairs, linkFilter]);

  useEffect(() => {
    if (loading) return;
    const el = wrapperRef.current;
    if (!el) return;
    const update = () => {
      const measured = Math.floor(el.clientWidth);
      if (measured > 0) {
        setWidth(measured);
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
  }, [loading, visiblePairs.length]);

  useEffect(() => {
    if (loading) return;
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const height = 430;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (visiblePairs.length === 0) return;

    const nodeMap = new Map<number, GraphNode>();
    for (const p of visiblePairs) {
      if (!nodeMap.has(p.fileAId)) {
        nodeMap.set(p.fileAId, {
          id: p.fileAId,
          label: p.fileAPath.split('/').pop() ?? p.fileAPath,
          fullPath: p.fileAPath,
          module: p.fileAModule,
          degree: 0,
        });
      }
      if (!nodeMap.has(p.fileBId)) {
        nodeMap.set(p.fileBId, {
          id: p.fileBId,
          label: p.fileBPath.split('/').pop() ?? p.fileBPath,
          fullPath: p.fileBPath,
          module: p.fileBModule,
          degree: 0,
        });
      }
      nodeMap.get(p.fileAId)!.degree += 1;
      nodeMap.get(p.fileBId)!.degree += 1;
    }

    const nodes = Array.from(nodeMap.values());
    const modules = Array.from(new Set(nodes.map((n) => n.module))).sort();
    const colorForModule = (mod: string) =>
      MODULE_COLORS[modules.indexOf(mod) % MODULE_COLORS.length];

    const links: GraphLink[] = visiblePairs.map((p) => ({
      source: p.fileAId,
      target: p.fileBId,
      confidence: p.confidence,
      coChanges: p.coChanges,
      hasImportLink: p.hasImportLink,
    }));

    const g = svg.append('g');
    const zoom = d3
      .zoom<SVGSVGElement, unknown>()
      .scaleExtent([0.5, 2.5])
      .on('zoom', (event) => {
        g.attr('transform', event.transform.toString());
      });
    svg.call(zoom);

    const simulation = d3
      .forceSimulation<GraphNode>(nodes)
      .force(
        'link',
        d3
          .forceLink<GraphNode, GraphLink>(links)
          .id((d) => d.id)
          .distance((l) => 120 - l.confidence * 40),
      )
      .force('charge', d3.forceManyBody().strength(-190))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force('x', d3.forceX<GraphNode>(width / 2).strength(0.08))
      .force('y', d3.forceY<GraphNode>(height / 2).strength(0.12))
      .force('collision', d3.forceCollide<GraphNode>().radius(34));

    const linkSelection = g
      .append('g')
      .selectAll('line')
      .data(links)
      .join('line')
      .attr('stroke', (d) => (d.hasImportLink ? '#1D4ED8' : '#D97706'))
      .attr('stroke-width', (d) => 1.5 + d.confidence * 3)
      .attr('stroke-opacity', 0.78)
      .attr('stroke-dasharray', (d) => (d.hasImportLink ? null : '5,4'));

    const nodeSelection = g
      .append('g')
      .selectAll<SVGGElement, GraphNode>('g')
      .data(nodes)
      .join('g')
      .attr('cursor', 'pointer')
      .on('click', (_event, d) => onSelectFile(d.id));

    nodeSelection
      .append('circle')
      .attr('r', (d) => 9 + Math.min(8, d.degree * 2))
      .attr('fill', (d) => colorForModule(d.module))
      .attr('stroke', '#FFFFFF')
      .attr('stroke-width', 2);

    nodeSelection
      .append('text')
      .text((d) => d.label)
      .attr('x', 14)
      .attr('y', 4)
      .attr('font-size', 11)
      .attr('font-family', 'JetBrains Mono, monospace')
      .attr('fill', '#0F172A');

    nodeSelection.append('title').text((d) => `${d.fullPath} (${d.module})`);

    const dragBehavior = d3
      .drag<SVGGElement, GraphNode>()
      .on('start', (event, d) => {
        if (!event.active) simulation.alphaTarget(0.3).restart();
        d.fx = d.x;
        d.fy = d.y;
      })
      .on('drag', (event, d) => {
        d.fx = event.x;
        d.fy = event.y;
      })
      .on('end', (event, d) => {
        if (!event.active) simulation.alphaTarget(0);
        d.fx = null;
        d.fy = null;
      });

    nodeSelection.call(dragBehavior);

    const clampX = (val: number | undefined) => Math.max(32, Math.min(width - 120, val ?? width / 2));
    const clampY = (val: number | undefined) => Math.max(28, Math.min(height - 28, val ?? height / 2));

    simulation.on('tick', () => {
      for (const n of nodes) {
        n.x = clampX(n.x);
        n.y = clampY(n.y);
      }

      linkSelection
        .attr('x1', (d) => (d.source as GraphNode).x ?? 0)
        .attr('y1', (d) => (d.source as GraphNode).y ?? 0)
        .attr('x2', (d) => (d.target as GraphNode).x ?? 0)
        .attr('y2', (d) => (d.target as GraphNode).y ?? 0);

      nodeSelection.attr('transform', (d) => `translate(${d.x ?? 0},${d.y ?? 0})`);
    });

    return () => {
      simulation.stop();
    };
  }, [visiblePairs, width, loading, onSelectFile]);

  const hiddenCount = pairs.filter((p) => !p.hasImportLink).length;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 pb-4 border-b border-slate-200">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Co-Change Coupling Force Graph
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {visiblePairs.length} pairs at confidence &ge; {minConfidence.toFixed(2)} · {hiddenCount} hidden temporal links without direct imports. Drag nodes or click to inspect.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3">
              <label htmlFor="min-confidence-slider" className="text-xs font-medium text-slate-700 whitespace-nowrap">
                Min Confidence: <span className="font-mono tabular-nums">{minConfidence.toFixed(2)}</span>
              </label>
              <input
                id="min-confidence-slider"
                type="range"
                min={0.2}
                max={1.0}
                step={0.05}
                value={minConfidence}
                onChange={(e) => onChangeMinConfidence(Number(e.target.value))}
                className="w-36 accent-blue-700"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Coupling edge type filter">
              <button
                type="button"
                onClick={() => setLinkFilter('all')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  linkFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All ({pairs.length})
              </button>
              <button
                type="button"
                onClick={() => setLinkFilter('hidden')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  linkFilter === 'hidden' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hidden Temporal
              </button>
              <button
                type="button"
                onClick={() => setLinkFilter('import')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  linkFilter === 'import' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Import-Linked
              </button>
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
          <div className="flex items-center gap-5">
            <span className="inline-flex items-center gap-2">
              <span className="inline-block w-5 border-t-2 border-blue-700" aria-hidden="true" />
              Structural Import + Co-Change
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="inline-block w-5 border-t-2 border-dashed border-amber-600" aria-hidden="true" />
              Hidden Temporal Coupling (No Direct Import)
            </span>
          </div>
          {hoveredPair && (
            <span className="font-mono text-xs text-slate-800 tabular-nums">
              {hoveredPair.fileAPath} ↔ {hoveredPair.fileBPath} ({Math.round(hoveredPair.confidence * 100)}%)
            </span>
          )}
        </div>

        <div ref={wrapperRef} className="mt-3 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden">
          {loading ? (
            <div className="h-[430px] animate-pulse bg-slate-100" />
          ) : visiblePairs.length === 0 ? (
            <div className="flex h-64 flex-col items-center justify-center p-6 text-center">
              <p className="text-sm font-medium text-slate-700">
                No coupling pairs meet confidence &ge; {minConfidence.toFixed(2)}.
              </p>
              <button
                type="button"
                onClick={() => {
                  onChangeMinConfidence(0.4);
                  setLinkFilter('all');
                }}
                className="mt-3 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Lower Threshold to 0.40
              </button>
            </div>
          ) : (
            <svg
              ref={svgRef}
              data-testid="coupling-graph"
              width={width}
              height={430}
              className="block w-full"
              role="img"
              aria-label="Co-change coupling force-directed graph"
            />
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Coupled Pairs ({visiblePairs.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
              <tr>
                <th className="px-5 py-2.5">File A</th>
                <th className="px-4 py-2.5">File B</th>
                <th className="px-4 py-2.5 text-right">Co-Changes</th>
                <th className="px-4 py-2.5 text-right">Support</th>
                <th className="px-4 py-2.5 text-right">Confidence</th>
                <th className="px-5 py-2.5">Coupling Type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {visiblePairs.map((pair) => (
                <tr
                  key={`${pair.fileAId}-${pair.fileBId}`}
                  onMouseEnter={() => setHoveredPair(pair)}
                  onMouseLeave={() => setHoveredPair(null)}
                  className="hover:bg-slate-50 transition-colors"
                >
                  <td className="px-5 py-2.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectFile(pair.fileAId)}
                      className="text-blue-700 hover:underline text-left"
                    >
                      {pair.fileAPath}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectFile(pair.fileBId)}
                      className="text-blue-700 hover:underline text-left"
                    >
                      {pair.fileBPath}
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    {pair.coChanges}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-slate-700">
                    {(pair.support * 100).toFixed(1)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums text-slate-900">
                    {(pair.confidence * 100).toFixed(0)}%
                  </td>
                  <td className="px-5 py-2.5 text-xs font-medium">
                    {pair.hasImportLink ? (
                      <span className="text-blue-700">Import + Co-Change</span>
                    ) : (
                      <span className="text-amber-700">Hidden Temporal</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
