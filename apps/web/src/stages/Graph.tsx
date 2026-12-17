import type { DomainModel } from '@specforge/core';

/** Ownership graph: organisation -> entities along their parent chain, with record owners. */
export function OwnershipGraph({ model }: { model: DomainModel }) {
  const rows: { id: string; name: string; depth: number; owner: string | null; flags: string }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const e of model.entities.filter(x => x.parent === parent)) {
      const owner = e.ownedBy ? model.roles.find(r => r.id === e.ownedBy)?.name ?? null : null;
      rows.push({ id: e.id, name: e.name, depth, owner, flags: [e.shareable ? 'link' : '', e.hasStatus ? 'status' : ''].filter(Boolean).join(' · ') });
      walk(e.id, depth + 1);
    }
  };
  walk(null, 1);
  const root = model.tenant || 'App';
  const W = 190, H = 54, X0 = 16, Y0 = 16;
  const pos = new Map<string, { x: number; y: number }>();
  pos.set('__root', { x: X0, y: Y0 });
  rows.forEach((r, i) => pos.set(r.id, { x: X0 + r.depth * (W - 10), y: Y0 + (i + 1) * (H + 12) }));
  const maxDepth = Math.max(0, ...rows.map(r => r.depth));
  const width = X0 * 2 + (maxDepth + 1) * (W - 10) + 40;
  const height = Y0 * 2 + (rows.length + 1) * (H + 12);
  const nodeW = W - 40;
  const edge = (from: { x: number; y: number }, to: { x: number; y: number }) => {
    const x1 = from.x + 22, y1 = from.y + H, x2 = to.x, y2 = to.y + H / 2;
    return `M${x1},${y1} L${x1},${y2 - 8} Q${x1},${y2} ${x1 + 8},${y2} L${x2},${y2}`;
  };
  return (
    <div className="graph">
      <svg width={width} height={height} role="img" aria-label={`Ownership graph: ${rows.length} things under ${root}`}>
        {rows.map(r => {
          const e = model.entities.find(x => x.id === r.id)!;
          return <path key={'e' + r.id} d={edge(pos.get(e.parent ?? '__root')!, pos.get(r.id)!)} fill="none" stroke="#2e2e34" strokeWidth="1.5" />;
        })}
        <g transform={`translate(${X0},${Y0})`}>
          <rect width={nodeW} height={H} rx="10" fill="#1a0f0c" stroke="#ff6b4a" />
          <text x="14" y="23" fill="#f2f2f0" fontSize="14" fontWeight="500">{root}</text>
          <text x="14" y="41" fill="#ff8a6e" fontSize="11">{model.tenant ? 'organisation (tenant root)' : 'single organisation'}</text>
        </g>
        {rows.map(r => {
          const { x, y } = pos.get(r.id)!;
          return (
            <g key={r.id} transform={`translate(${x},${y})`}>
              <rect width={nodeW} height={H} rx="10" fill="#111113" stroke="#2e2e34" />
              <text x="14" y="23" fill="#f2f2f0" fontSize="14">{r.name}</text>
              <text x="14" y="41" fill="#a1a1a8" fontSize="11">{r.owner ? `owned by ${r.owner}` : 'no individual owner'}{r.flags ? ` · ${r.flags}` : ''}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
