import React, { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileWarning,
  X,
} from 'lucide-react';
import { formatCR, formatShortCR, type Money } from '../../engine/core/money.ts';
import type { ClaimStatus, CommunityStatus, CreditGradeLetter } from '../../engine/domain/enums.ts';
import { useAppStore } from '../store/useAppStore.ts';

export const GRADE_COLORS: Record<CreditGradeLetter, string> = {
  A: '#22C55E',
  B: '#84CC16',
  C: '#EAB308',
  D: '#F97316',
  E: '#EF4444',
};

export function GradeBadge({ grade, size = 'sm' }: { grade: CreditGradeLetter; size?: 'sm' | 'md' }) {
  const color = GRADE_COLORS[grade];
  return (
    <span
      className={`inline-flex items-center justify-center font-bold rounded-md border tabular-nums ${
        size === 'md' ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-[11px]'
      }`}
      style={{
        color,
        borderColor: `${color}55`,
        backgroundColor: `${color}18`,
      }}
      title={`Credit Grade ${grade}`}
    >
      {grade}
    </span>
  );
}

export function StatusBadge({ status }: { status: ClaimStatus | CommunityStatus | 'DEBT_FREE' | 'OPEN' | 'SOLD' | 'EXPIRED' | 'CANCELLED' }) {
  let color = 'var(--text-muted)';
  let Icon = Clock;
  if (status === 'CURRENT' || status === 'ACTIVE' || status === 'SETTLED' || status === 'DEBT_FREE' || status === 'SOLD') {
    color = 'var(--positive)';
    Icon = CheckCircle2;
  } else if (status === 'LATE' || status === 'FORMING' || status === 'OPEN') {
    color = 'var(--warning)';
    Icon = Clock;
  } else if (status === 'DEFAULT' || status === 'COLLAPSED' || status === 'EXPIRED' || status === 'CANCELLED') {
    color = 'var(--negative)';
    Icon = AlertTriangle;
  } else if (status === 'RESTRUCTURED' || status === 'REGISTERED' || status === 'WRITTEN_OFF') {
    color = 'var(--info)';
    Icon = FileWarning;
  }

  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border whitespace-nowrap"
      style={{
        color,
        borderColor: `color-mix(in srgb, ${color} 35%, transparent)`,
        backgroundColor: `color-mix(in srgb, ${color} 12%, transparent)`,
      }}
    >
      <Icon className="w-3 h-3 shrink-0" />
      <span>{status.replace('_', ' ')}</span>
    </span>
  );
}

export function DeltaChip({
  delta,
  compact = true,
  pct,
}: {
  delta: Money;
  compact?: boolean;
  pct?: number;
}) {
  if (delta === 0) {
    return <span className="text-xs text-[var(--text-muted)] tabular-nums">—</span>;
  }
  const pos = delta > 0;
  const Icon = pos ? ArrowUpRight : ArrowDownRight;
  const text = pct !== undefined
    ? `${Math.abs(pct).toFixed(1)}%`
    : compact
      ? formatShortCR(Math.abs(delta))
      : formatCR(Math.abs(delta), false);

  return (
    <span
      className="inline-flex items-center gap-0.5 text-xs font-medium tabular-nums"
      style={{ color: pos ? 'var(--positive)' : 'var(--negative)' }}
    >
      <Icon className="w-3.5 h-3.5" />
      <span>{text}</span>
    </span>
  );
}

export function EntityChip({
  label,
  route,
  hue,
  sub,
}: {
  label: string;
  route: string;
  hue?: number;
  sub?: string;
}) {
  const navigate = useAppStore((s) => s.navigate);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        navigate(route);
      }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[30px] rounded-lg text-xs font-medium bg-[var(--surface-2)] hover:brightness-110 border border-[var(--border)] text-[var(--text)] transition active:scale-[0.98] text-left cursor-pointer"
    >
      {hue !== undefined && (
        <span
          className="w-2 h-2 rounded-full shrink-0"
          style={{ backgroundColor: `hsl(${hue} 78% 58%)` }}
        />
      )}
      <span className="truncate max-w-[160px]">{label}</span>
      {sub && <span className="text-[10px] text-[var(--text-muted)]">{sub}</span>}
    </button>
  );
}

export function StatCard({
  label,
  value,
  delta,
  sub,
  onClick,
  accent,
}: {
  label: string;
  value: string;
  delta?: Money;
  sub?: string;
  onClick?: () => void;
  accent?: string;
}) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full h-full rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-left flex flex-col justify-between gap-1 ${
        onClick ? 'hover:border-[var(--accent)] transition cursor-pointer active:scale-[0.99]' : ''
      }`}
    >
      <span className="text-[11px] uppercase tracking-wider text-[var(--text-muted)] font-medium truncate">
        {label}
      </span>
      <div className="flex items-baseline justify-between gap-2">
        <span
          className="text-lg sm:text-xl font-semibold tabular-nums tracking-tight truncate"
          style={accent ? { color: accent } : undefined}
        >
          {value}
        </span>
        {delta !== undefined && <DeltaChip delta={delta} />}
      </div>
      {sub && <span className="text-xs text-[var(--text-muted)] truncate">{sub}</span>}
    </Tag>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  weekStamp,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  weekStamp: number;
  onPageChange: (p: number) => void;
  onPageSizeChange?: (ps: 25 | 50 | 100) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-3 px-1 text-xs text-[var(--text-muted)]">
      <div className="flex items-center gap-2">
        <span className="tabular-nums">
          Total <strong className="text-[var(--text)]">{total.toLocaleString()}</strong>
        </span>
        <span>·</span>
        <span className="tabular-nums">Updated W{weekStamp}</span>
      </div>
      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <select
            aria-label="Rows per page"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value) as 25 | 50 | 100)}
            className="bg-[var(--surface-2)] border border-[var(--border)] rounded-lg px-2 py-1.5 text-xs text-[var(--text)] min-h-[36px]"
          >
            <option value={25}>25 / pg</option>
            <option value={50}>50 / pg</option>
            <option value={100}>100 / pg</option>
          </select>
        )}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Previous page"
            className="p-2 min-w-[36px] min-h-[36px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] disabled:opacity-40 cursor-pointer flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-2 tabular-nums text-[var(--text)] font-medium">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Next page"
            className="p-2 min-w-[36px] min-h-[36px] rounded-lg bg-[var(--surface-2)] border border-[var(--border)] disabled:opacity-40 cursor-pointer flex items-center justify-center"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function BottomSheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="w-full sm:max-w-lg max-h-[88vh] bg-[var(--surface)] border-t sm:border border-[var(--border)] rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden pb-safe"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)] shrink-0">
          <h2 className="text-base font-semibold">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-lg hover:bg-[var(--surface-2)] text-[var(--text-muted)] min-w-[40px] min-h-[40px] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="overflow-y-auto p-4 space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmSheet({
  open,
  onClose,
  onConfirm,
  title,
  description,
  consequences,
  confirmLabel = 'Confirm',
  danger = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  consequences: string[];
  confirmLabel?: string;
  danger?: boolean;
}) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
      <p className="text-sm text-[var(--text)]">{description}</p>
      {consequences.length > 0 && (
        <ul className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-1.5 text-xs text-[var(--text-muted)]">
          {consequences.map((c, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="text-[var(--warning)] font-bold">•</span>
              <span>{c}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 pt-2">
        <button
          type="button"
          onClick={onClose}
          className="flex-1 min-h-[44px] rounded-xl border border-[var(--border)] bg-[var(--surface-2)] font-medium text-sm cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onClose();
          }}
          className="flex-1 min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
          style={{
            backgroundColor: danger ? 'var(--negative)' : 'var(--accent)',
            color: danger ? '#fff' : 'var(--accent-fg)',
          }}
        >
          {confirmLabel}
        </button>
      </div>
    </BottomSheet>
  );
}

export function EmptyState({
  title,
  hint,
  actionLabel,
  onAction,
}: {
  title: string;
  hint: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-8 text-center space-y-2">
      <div className="text-sm font-semibold text-[var(--text)]">{title}</div>
      <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">{hint}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-2 inline-flex items-center px-4 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer"
          style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function SkeletonCard({ lines = 3 }: { lines?: number }) {
  return (
    <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 animate-pulse">
      <div className="h-3.5 w-28 bg-[var(--surface-2)] rounded" />
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="h-6 bg-[var(--surface-2)] rounded" />
      ))}
    </div>
  );
}
