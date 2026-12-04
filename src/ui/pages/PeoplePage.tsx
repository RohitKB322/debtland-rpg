import { useEffect, useState } from 'react';
import { Filter, Search } from 'lucide-react';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { PageResult, PersonRow } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { PersonAvatar } from '../components/AvatarsAndLogos.tsx';
import {
  BottomSheet,
  EntityChip,
  GradeBadge,
  Pagination,
  SkeletonCard,
  StatusBadge,
} from '../components/Primitives.tsx';

export function PeoplePage() {
  const summary = useAppStore((s) => s.summary);
  const navigate = useAppStore((s) => s.navigate);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<25 | 50 | 100>(25);
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState('totalDebt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [gradeFilter, setGradeFilter] = useState('');
  const [aliveFilter, setAliveFilter] = useState<'all' | 'alive' | 'dead'>('alive');
  const [filterOpen, setFilterOpen] = useState(false);
  const [data, setData] = useState<PageResult<PersonRow> | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const res = await gameBridge.call('getPeoplePage', {
        page,
        pageSize,
        search,
        sortKey,
        sortDir,
        filters: {
          grade: gradeFilter || undefined,
          alive: aliveFilter === 'all' ? undefined : aliveFilter === 'alive',
        },
      });
      if (!cancelled) setData(res);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [page, pageSize, search, sortKey, sortDir, gradeFilter, aliveFilter, summary?.week]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold">People</h1>
          <p className="text-xs text-[var(--text-muted)]">
            Every resident, debtor, worker, and dependent in the Central Registry
          </p>
        </div>
      </div>

      {/* Search + Filter + Sort bar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-3" />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name…"
            className="w-full pl-9 pr-3 min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-sm outline-none focus:border-[var(--accent)]"
          />
        </div>
        <button
          type="button"
          onClick={() => setFilterOpen(true)}
          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-medium cursor-pointer"
        >
          <Filter className="w-3.5 h-3.5" />
          <span>Filters</span>
          {(gradeFilter || aliveFilter !== 'alive') && (
            <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
          )}
        </button>
        <select
          aria-label="Sort people"
          value={`${sortKey}:${sortDir}`}
          onChange={(e) => {
            const [k, d] = e.target.value.split(':');
            setSortKey(k);
            setSortDir(d as 'asc' | 'desc');
          }}
          className="min-h-[40px] px-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs"
        >
          <option value="totalDebt:desc">Highest Debt</option>
          <option value="totalDebt:asc">Lowest Debt</option>
          <option value="name:asc">Name (A–Z)</option>
          <option value="wage:desc">Highest Wage</option>
          <option value="stress:desc">Highest Stress</option>
          <option value="age:desc">Oldest</option>
        </select>
      </div>

      {/* Active Filter Chips */}
      {(gradeFilter || aliveFilter !== 'alive') && (
        <div className="flex flex-wrap gap-1.5 text-xs">
          {gradeFilter && (
            <button
              type="button"
              onClick={() => setGradeFilter('')}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
            >
              Grade: {gradeFilter} ✕
            </button>
          )}
          {aliveFilter !== 'alive' && (
            <button
              type="button"
              onClick={() => setAliveFilter('alive')}
              className="px-2.5 py-1 rounded-full bg-[var(--surface-2)] border border-[var(--border)] cursor-pointer"
            >
              Status: {aliveFilter} ✕
            </button>
          )}
        </div>
      )}

      {!data ? (
        <SkeletonCard lines={6} />
      ) : (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] overflow-hidden">
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--surface-2)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-3">Person</th>
                  <th className="p-3">District</th>
                  <th className="p-3">Controlling Creditor</th>
                  <th className="p-3">Workplace</th>
                  <th className="p-3 text-right">Total Debt</th>
                  <th className="p-3 text-center">Grade</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => navigate(`/person/${r.id}`)}
                    className="hover:bg-[var(--surface-2)]/60 cursor-pointer transition"
                  >
                    <td className="p-3">
                      <div className="flex items-center gap-2.5">
                        <PersonAvatar
                          personId={r.id}
                          sex={r.sex}
                          age={r.age}
                          alive={r.alive}
                          stress={r.stress}
                          creditorHue={r.creditor?.colorHue}
                          grade={r.grade}
                          size="sm"
                        />
                        <div>
                          <div className="font-semibold text-sm">{r.name}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">
                            {r.age}y {r.isMinor ? '· Minor' : ''} {!r.alive ? '· Deceased' : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-[var(--text-muted)]">{r.districtName}</td>
                    <td className="p-3">
                      {r.creditor ? (
                        <EntityChip label={r.creditor.name} route={`/org/${r.creditor.id}`} hue={r.creditor.colorHue} />
                      ) : (
                        <span className="text-[var(--text-muted)]">Debt-free</span>
                      )}
                    </td>
                    <td className="p-3">
                      {r.workplace ? (
                        <EntityChip label={r.workplace.name} route={`/org/${r.workplace.id}`} />
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                    <td className="p-3 text-right font-semibold tabular-nums">
                      {formatCR(r.totalDebt, false)}
                    </td>
                    <td className="p-3 text-center">
                      <GradeBadge grade={r.grade} />
                    </td>
                    <td className="p-3">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden divide-y divide-[var(--border)]">
            {data.rows.map((r) => (
              <div
                key={r.id}
                onClick={() => navigate(`/person/${r.id}`)}
                className="p-3.5 space-y-2 active:bg-[var(--surface-2)] cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <PersonAvatar
                      personId={r.id}
                      sex={r.sex}
                      age={r.age}
                      alive={r.alive}
                      stress={r.stress}
                      creditorHue={r.creditor?.colorHue}
                      grade={r.grade}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{r.name}</div>
                      <div className="text-xs text-[var(--text-muted)]">
                        {r.age}y · {r.districtName}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm font-semibold tabular-nums">{formatShortCR(r.totalDebt)}</div>
                    <div className="flex items-center justify-end gap-1 mt-0.5">
                      <GradeBadge grade={r.grade} />
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {r.creditor ? (
                    <EntityChip label={r.creditor.name} route={`/org/${r.creditor.id}`} hue={r.creditor.colorHue} />
                  ) : (
                    <span className="text-xs text-[var(--text-muted)]">Debt-free</span>
                  )}
                  <StatusBadge status={r.status} />
                </div>
              </div>
            ))}
          </div>

          <div className="px-3 border-t border-[var(--border)]">
            <Pagination
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              weekStamp={data.weekStamp}
              onPageChange={setPage}
              onPageSizeChange={(ps) => {
                setPageSize(ps);
                setPage(1);
              }}
            />
          </div>
        </div>
      )}

      <BottomSheet open={filterOpen} onClose={() => setFilterOpen(false)} title="Filter People">
        <div className="space-y-4 text-xs">
          <div>
            <div className="text-[var(--text-muted)] uppercase font-semibold mb-2">Credit Grade</div>
            <div className="flex flex-wrap gap-2">
              {['', 'A', 'B', 'C', 'D', 'E'].map((g) => (
                <button
                  key={g || 'all'}
                  type="button"
                  onClick={() => {
                    setGradeFilter(g);
                    setPage(1);
                  }}
                  className={`px-3 min-h-[36px] rounded-xl border font-medium cursor-pointer ${
                    gradeFilter === g ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)]'
                  }`}
                >
                  {g || 'All'}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="text-[var(--text-muted)] uppercase font-semibold mb-2">Vital Status</div>
            <div className="flex gap-2">
              {(['alive', 'dead', 'all'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setAliveFilter(st);
                    setPage(1);
                  }}
                  className={`flex-1 min-h-[36px] rounded-xl border font-medium capitalize cursor-pointer ${
                    aliveFilter === st ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-[var(--border)]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
