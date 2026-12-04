import { useState } from 'react';
import { formatCR, formatShortCR, type Money } from '../../engine/core/money.ts';
import type { FamilyNode } from '../../engine/query/types.ts';
import { PersonAvatar } from './AvatarsAndLogos.tsx';
import { EntityChip } from './Primitives.tsx';

export function Sparkline({
  values,
  color = 'var(--accent)',
  height = 36,
}: {
  values: number[];
  color?: string;
  height?: number;
}) {
  if (values.length < 2) {
    return <div style={{ height }} className="w-full opacity-30 border-b border-[var(--border)]" />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1, max - min);
  const w = 240;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1)) * w;
    const y = height - 4 - ((v - min) / span) * (height - 8);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const areaPts = `0,${height} ${pts.join(' ')} ${w},${height}`;

  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="w-full overflow-visible" style={{ height }}>
      <polygon points={areaPts} fill={color} fillOpacity="0.12" />
      <polyline fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" points={pts.join(' ')} />
    </svg>
  );
}

export interface LineSeries {
  name: string;
  color: string;
  values: number[];
}

export function LineChart({
  labels,
  series,
  band,
  formatVal = (v) => formatShortCR(v),
  height = 175,
}: {
  labels: string[];
  series: LineSeries[];
  band?: { low: number[]; high: number[] };
  formatVal?: (v: number) => string;
  height?: number;
}) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showTable, setShowTable] = useState(false);

  const count = labels.length;
  if (count === 0 || series.length === 0) {
    return <div className="text-xs text-[var(--text-muted)] py-6 text-center">No series data yet</div>;
  }

  // Downsample to max 160 points if needed
  const step = count > 160 ? Math.ceil(count / 160) : 1;
  const idxList: number[] = [];
  for (let i = 0; i < count; i += step) idxList.push(i);
  if (idxList[idxList.length - 1] !== count - 1) idxList.push(count - 1);

  const allVals: number[] = [];
  for (const s of series) {
    for (const i of idxList) allVals.push(s.values[i] ?? 0);
  }
  if (band) {
    for (const i of idxList) {
      allVals.push(band.low[i] ?? 0, band.high[i] ?? 0);
    }
  }
  const min = Math.min(...allVals);
  const max = Math.max(...allVals);
  const span = Math.max(1, max - min);

  const w = 480;
  const padL = 6;
  const padR = 6;
  const padT = 10;
  const padB = 18;
  const plotW = w - padL - padR;
  const plotH = height - padT - padB;

  const toX = (pos: number) =>
    idxList.length === 1 ? padL + plotW / 2 : padL + (pos / (idxList.length - 1)) * plotW;
  const toY = (v: number) => padT + plotH - ((v - min) / span) * plotH;

  let bandPolygon = '';
  if (band && idxList.length > 1) {
    const top = idxList.map((origIdx, pos) => `${toX(pos).toFixed(1)},${toY(band.high[origIdx] ?? 0).toFixed(1)}`);
    const bot = [...idxList]
      .reverse()
      .map((origIdx, rPos) => {
        const pos = idxList.length - 1 - rPos;
        return `${toX(pos).toFixed(1)},${toY(band.low[origIdx] ?? 0).toFixed(1)}`;
      });
    bandPolygon = [...top, ...bot].join(' ');
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {series.map((s) => (
            <span key={s.name} className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.name}</span>
            </span>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowTable((x) => !x)}
          className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text)] underline cursor-pointer"
        >
          {showTable ? 'View chart' : 'View as table'}
        </button>
      </div>

      {showTable ? (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-[var(--border)] text-xs">
          <table className="w-full text-left">
            <thead className="bg-[var(--surface-2)] text-[var(--text-muted)]">
              <tr>
                <th className="p-2">Period</th>
                {series.map((s) => (
                  <th key={s.name} className="p-2 text-right">{s.name}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {idxList.slice(-16).map((origIdx) => (
                <tr key={origIdx}>
                  <td className="p-2">{labels[origIdx]}</td>
                  {series.map((s) => (
                    <td key={s.name} className="p-2 text-right tabular-nums">
                      {formatVal(s.values[origIdx] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg
            viewBox={`0 0 ${w} ${height}`}
            className="w-full select-none touch-pan-y"
            style={{ height }}
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const rel = (e.clientX - rect.left) / Math.max(1, rect.width);
              const pos = Math.round(rel * (idxList.length - 1));
              setHoverIdx(Math.max(0, Math.min(idxList.length - 1, pos)));
            }}
          >
            {/* Horizontal grid lines */}
            {[0, 0.5, 1].map((t) => {
              const y = padT + t * plotH;
              return (
                <line
                  key={t}
                  x1={padL}
                  x2={w - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--border)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              );
            })}

            {bandPolygon && <polygon points={bandPolygon} fill="var(--accent)" fillOpacity="0.14" />}

            {series.map((s) => {
              if (idxList.length === 1) {
                return (
                  <circle
                    key={s.name}
                    cx={toX(0)}
                    cy={toY(s.values[idxList[0]] ?? 0)}
                    r="4"
                    fill={s.color}
                  />
                );
              }
              const pts = idxList
                .map((origIdx, pos) => `${toX(pos).toFixed(1)},${toY(s.values[origIdx] ?? 0).toFixed(1)}`)
                .join(' ');
              return (
                <polyline
                  key={s.name}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={pts}
                />
              );
            })}

            {hoverIdx !== null && (
              <line
                x1={toX(hoverIdx)}
                x2={toX(hoverIdx)}
                y1={padT}
                y2={padT + plotH}
                stroke="var(--text-muted)"
                strokeWidth="1"
              />
            )}

            {/* Axis min/max labels */}
            <text x={padL} y={height - 4} fontSize="10" fill="var(--text-muted)">
              {labels[idxList[0]]}
            </text>
            <text x={w - padR} y={height - 4} fontSize="10" textAnchor="end" fill="var(--text-muted)">
              {labels[idxList[idxList.length - 1]]}
            </text>
          </svg>
          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums mt-0.5">
            <span>Min {formatVal(min)}</span>
            {hoverIdx !== null && (
              <span className="text-[var(--text)] font-medium">
                {labels[idxList[hoverIdx]]}:{' '}
                {series.map((s) => `${s.name} ${formatVal(s.values[idxList[hoverIdx]] ?? 0)}`).join(' · ')}
              </span>
            )}
            <span>Max {formatVal(max)}</span>
          </div>
        </div>
      )}
    </div>
  );
}

export function DonutChart({
  slices,
}: {
  slices: { label: string; value: number; color: string; sub?: string }[];
}) {
  const total = slices.reduce((s, x) => s + Math.max(0, x.value), 0);
  if (total <= 0) {
    return <div className="text-xs text-[var(--text-muted)] py-4 text-center">No active items</div>;
  }

  let acc = 0;
  const r = 34;
  const c = 2 * Math.PI * r;

  return (
    <div className="flex items-center gap-4">
      <svg viewBox="0 0 90 90" className="w-20 h-20 shrink-0 -rotate-90">
        {slices.map((sl) => {
          const frac = Math.max(0, sl.value) / total;
          const dash = frac * c;
          const offset = -acc * c;
          acc += frac;
          return (
            <circle
              key={sl.label}
              cx="45"
              cy="45"
              r={r}
              fill="none"
              stroke={sl.color}
              strokeWidth="12"
              strokeDasharray={`${dash} ${c - dash}`}
              strokeDashoffset={offset}
            />
          );
        })}
      </svg>
      <div className="flex-1 space-y-1.5 text-xs min-w-0">
        {slices.map((sl) => (
          <div key={sl.label} className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 truncate">
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: sl.color }} />
              <span className="truncate">{sl.label}</span>
            </span>
            <span className="tabular-nums font-medium shrink-0">
              {sl.sub ?? `${Math.round((sl.value / total) * 100)}%`}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WageFlowDiagram({
  gross,
  allocation,
  allocationBp,
  permitted,
  householdPool,
  creditorName,
}: {
  gross: Money;
  allocation: Money;
  allocationBp: number;
  permitted: Money;
  householdPool: Money;
  creditorName?: string;
}) {
  const allocPct = gross > 0 ? Math.round((allocation / gross) * 100) : Math.round(allocationBp / 100);
  const permPct = 100 - allocPct;
  return (
    <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3.5 space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[var(--text-muted)]">Gross Weekly Wage (One Flow)</span>
        <span className="font-semibold tabular-nums">{formatCR(gross)}</span>
      </div>
      <div className="h-3 rounded-full overflow-hidden flex bg-[var(--surface)]">
        <div
          className="h-full transition-all"
          style={{ width: `${allocPct}%`, backgroundColor: 'var(--warning)' }}
          title={`Creditor Allocation ${allocPct}%`}
        />
        <div
          className="h-full transition-all"
          style={{ width: `${permPct}%`, backgroundColor: 'var(--accent)' }}
          title={`Permitted Funds ${permPct}%`}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <div className="rounded-lg bg-[var(--surface)] p-2.5 border border-[var(--border)]">
          <div className="text-[10px] uppercase text-[var(--warning)] font-semibold">
            Creditor Allocation ({allocPct}%)
          </div>
          <div className="font-semibold tabular-nums mt-0.5">{formatCR(allocation)}</div>
          <div className="text-[11px] text-[var(--text-muted)] truncate">
            To {creditorName ?? 'Creditor'}
          </div>
        </div>
        <div className="rounded-lg bg-[var(--surface)] p-2.5 border border-[var(--border)]">
          <div className="text-[10px] uppercase text-[var(--accent)] font-semibold">
            Permitted Funds ({permPct}%)
          </div>
          <div className="font-semibold tabular-nums mt-0.5">{formatCR(permitted)}</div>
          <div className="text-[11px] text-[var(--text-muted)]">Personal wallet</div>
        </div>
        <div className="rounded-lg bg-[var(--surface)] p-2.5 border border-[var(--border)]">
          <div className="text-[10px] uppercase text-[var(--info)] font-semibold">
            Household Pool
          </div>
          <div className="font-semibold tabular-nums mt-0.5">{formatCR(householdPool)}</div>
          <div className="text-[11px] text-[var(--text-muted)]">Shared essentials</div>
        </div>
      </div>
    </div>
  );
}

export function FamilyTreeDiagram({
  subjectName,
  subjectCreditor,
  parents,
  spouse,
  children,
  siblings,
}: {
  subjectName: string;
  subjectCreditor: { id: number; name: string; colorHue: number } | null;
  parents: FamilyNode[];
  spouse: FamilyNode | null;
  children: FamilyNode[];
  siblings: FamilyNode[];
}) {
  const renderNode = (node: FamilyNode, role: string) => (
    <div
      key={`${role}-${node.id}`}
      className={`rounded-xl p-2.5 border text-xs space-y-1 ${
        node.alive
          ? 'bg-[var(--surface-2)] border-[var(--border)]'
          : 'bg-[var(--surface)] border-[var(--border)] opacity-55'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">{role}</span>
        <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
          {node.alive ? `${node.age}y` : 'Deceased'}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <PersonAvatar
          personId={node.id}
          sex={node.sex}
          age={node.age}
          alive={node.alive}
          creditorHue={node.creditor?.colorHue}
          size="xs"
        />
        <EntityChip
          label={node.name}
          route={`/person/${node.id}`}
          hue={node.creditor?.colorHue}
        />
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
        <span>{node.creditor ? node.creditor.name : 'Debt-free'}</span>
        <span className="tabular-nums font-medium text-[var(--text)]">
          {formatShortCR(node.totalDebt)}
        </span>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {parents.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium">
            Parents
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {parents.map((p) => renderNode(p, 'Parent'))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div className="rounded-xl p-3 border-2 border-[var(--accent)] bg-[var(--surface-2)] text-xs space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-[var(--accent)] font-semibold">
            Selected Person
          </div>
          <div className="font-semibold text-sm">{subjectName}</div>
          <div className="text-[11px] text-[var(--text-muted)]">
            Creditor:{' '}
            {subjectCreditor ? (
              <EntityChip
                label={subjectCreditor.name}
                route={`/org/${subjectCreditor.id}`}
                hue={subjectCreditor.colorHue}
              />
            ) : (
              'Debt-free'
            )}
          </div>
        </div>
        {spouse && renderNode(spouse, 'Spouse')}
      </div>

      {siblings.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium">
            Siblings
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {siblings.map((s) => renderNode(s, 'Sibling'))}
          </div>
        </div>
      )}

      {children.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium">
            Children (Inherit parent&apos;s debt equally on death)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {children.map((c) => renderNode(c, 'Child'))}
          </div>
        </div>
      )}
    </div>
  );
}
