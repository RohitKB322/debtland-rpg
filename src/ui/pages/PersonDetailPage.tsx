import { useEffect, useState } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { formatWeekShort } from '../../engine/core/calendar.ts';
import { formatCR, formatShortCR } from '../../engine/core/money.ts';
import type { PersonDetail } from '../../engine/query/types.ts';
import { gameBridge } from '../../worker/gameBridge.ts';
import { useAppStore } from '../store/useAppStore.ts';
import { PersonAvatar } from '../components/AvatarsAndLogos.tsx';
import {
  FamilyTreeDiagram,
  LineChart,
  WageFlowDiagram,
} from '../components/Charts.tsx';
import {
  BottomSheet,
  EntityChip,
  GradeBadge,
  SkeletonCard,
  StatCard,
  StatusBadge,
} from '../components/Primitives.tsx';

type PersonTab = 'overview' | 'finances' | 'debts' | 'employment' | 'family' | 'community' | 'timeline';

export function PersonDetailPage({ personId }: { personId: number }) {
  const summary = useAppStore((s) => s.summary);
  const goBack = useAppStore((s) => s.goBack);
  const navigate = useAppStore((s) => s.navigate);
  const setSummary = useAppStore((s) => s.setSummary);
  const pushToast = useAppStore((s) => s.pushToast);

  const [tab, setTab] = useState<PersonTab>('overview');
  const [person, setPerson] = useState<PersonDetail | null>(null);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [targetOrgId, setTargetOrgId] = useState(1);
  const [targetDeptId, setTargetDeptId] = useState(0);
  const [allocPct, setAllocPct] = useState(40);
  const [freedomVal, setFreedomVal] = useState(140);

  const loadPerson = async () => {
    const res = await gameBridge.call('getPersonDetail', personId);
    setPerson(res);
    if (res?.assignment) {
      setAllocPct(Math.round(res.assignment.allocationBp / 100));
      setFreedomVal(res.assignment.freedomLevel);
    }
    if (res?.playerWorkplaces[0]) {
      setTargetOrgId(res.playerWorkplaces[0].orgId);
      setTargetDeptId(res.playerWorkplaces[0].departments[0]?.id ?? 0);
    }
  };

  useEffect(() => {
    loadPerson();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [personId, summary?.week]);

  if (!person) return <SkeletonCard lines={6} />;

  const handleReassign = async () => {
    const res = await gameBridge.call(
      'reassignDebtor',
      person.id,
      targetOrgId,
      targetDeptId,
      allocPct * 100,
      freedomVal
    );
    setSummary(res.summary);
    if (res.result.ok) {
      pushToast('success', res.result.message ?? 'Reassigned');
      setReassignOpen(false);
      await loadPerson();
    } else {
      pushToast('error', res.result.error ?? 'Failed');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="p-2 min-w-[40px] min-h-[40px] rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <PersonAvatar
            personId={person.id}
            sex={person.sex}
            age={person.age}
            alive={person.alive}
            stress={person.stress}
            creditorHue={person.controllingCreditor?.colorHue}
            grade={person.grade}
            size="lg"
          />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-bold">{person.name}</h1>
              <GradeBadge grade={person.grade} size="md" />
              {!person.alive && (
                <span className="px-2 py-0.5 rounded-full text-[11px] bg-[var(--surface-2)] text-[var(--negative)] border border-[var(--negative)]/40">
                  Deceased
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--text-muted)] mt-0.5">
              {person.age}y · {person.formerOccupation} · {person.districtName}
            </div>
          </div>
        </div>

        {person.isControlledByPlayer && person.alive && !person.isMinor && (
          <button
            type="button"
            onClick={() => setReassignOpen(true)}
            className="px-3.5 min-h-[40px] rounded-xl text-xs font-semibold cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Creditor Controls
          </button>
        )}
      </div>

      {/* Worth Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <StatCard
          label="Total Debt"
          value={formatCR(person.totalDebt, false)}
          accent={person.totalDebt > 0 ? 'var(--warning)' : 'var(--positive)'}
        />
        <StatCard label="Weekly Wage" value={formatCR(person.weeklyWage, false)} />
        <StatCard label="Wallet (Permitted)" value={formatCR(person.wallet, false)} />
        <StatCard label="Savings" value={formatCR(person.savings, false)} />
      </div>

      {/* Controlling Creditor Banner */}
      <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-[var(--text-muted)]">Controlling Creditor:</span>
          {person.controllingCreditor ? (
            <EntityChip
              label={person.controllingCreditor.name}
              route={`/org/${person.controllingCreditor.id}`}
              hue={person.controllingCreditor.colorHue}
            />
          ) : (
            <strong className="text-[var(--positive)]">Debt-free (Independent)</strong>
          )}
        </div>
        {person.assignment?.workplace && (
          <div className="flex items-center gap-2">
            <span className="text-[var(--text-muted)]">Assigned Workplace:</span>
            <EntityChip
              label={`${person.assignment.workplace.name} · ${person.assignment.departmentName}`}
              route={`/org/${person.assignment.workplace.id}`}
            />
          </div>
        )}
      </div>

      {/* Scrollable Tabs */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            ['overview', 'Overview'],
            ['finances', 'Finances'],
            ['debts', `Debts (${person.claims.length})`],
            ['employment', 'Employment'],
            ['family', 'Family'],
            ['community', 'Community'],
            ['timeline', 'Timeline'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`shrink-0 px-3.5 min-h-[38px] rounded-xl text-xs font-medium border transition cursor-pointer ${
              tab === id
                ? 'border-[var(--accent)] bg-[var(--surface-2)] text-[var(--accent)] font-semibold'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <h2 className="text-sm font-semibold">Condition &amp; Psychology</h2>
            <div className="space-y-2 text-xs">
              {[
                { label: 'Reliability', val: person.reliability, col: 'var(--positive)' },
                { label: 'Efficiency', val: person.efficiency, col: 'var(--accent)' },
                { label: 'Stress', val: person.stress, col: person.stress > 150 ? 'var(--negative)' : 'var(--warning)' },
                { label: 'Trust in Creditor', val: person.trust, col: 'var(--info)' },
                { label: 'Freedom Level', val: person.freedom, col: 'var(--accent)' },
                { label: 'Organizing Propensity', val: person.organizing, col: 'var(--warning)' },
              ].map((m) => (
                <div key={m.label} className="space-y-1">
                  <div className="flex justify-between">
                    <span className="text-[var(--text-muted)]">{m.label}</span>
                    <span className="tabular-nums font-medium">{Math.round((m.val / 255) * 100)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{ width: `${Math.round((m.val / 255) * 100)}%`, backgroundColor: m.col }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">Profile, Traits &amp; Goals</h2>
            <div className="flex flex-wrap gap-1.5">
              {person.traits.map((t, i) => (
                <span key={i} className="px-2.5 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)]">
                  {t}
                </span>
              ))}
            </div>
            <div>
              <div className="text-[var(--text-muted)] uppercase font-semibold text-[10px] mb-1">Goals</div>
              <ul className="space-y-1 text-[var(--text)]">
                {person.goals.map((g, i) => (
                  <li key={i}>• {g}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {tab === 'finances' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3">
            <h2 className="text-sm font-semibold">Weekly Wage Flow</h2>
            <WageFlowDiagram
              gross={person.wageFlow.gross}
              allocation={person.wageFlow.allocation}
              allocationBp={person.wageFlow.allocationBp}
              permitted={person.wageFlow.permitted}
              householdPool={person.wageFlow.householdPoolContribution}
              creditorName={person.controllingCreditor?.name}
            />
          </div>
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2">
            <h2 className="text-sm font-semibold">Debt vs Wallet History</h2>
            <LineChart
              labels={person.history.weeks.map((w) => formatWeekShort(w, summary?.baseYear ?? 17))}
              series={[
                { name: 'Total Debt', color: 'var(--warning)', values: person.history.totalDebt },
                { name: 'Wallet', color: 'var(--accent)', values: person.history.wallet },
              ]}
            />
          </div>
        </div>
      )}

      {tab === 'debts' && (
        <div className="space-y-3">
          {person.claims.length === 0 ? (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-6 text-center text-xs text-[var(--text-muted)]">
              This person currently has no debt claims.
            </div>
          ) : (
            person.claims.map((c) => (
              <div
                key={c.id}
                onClick={() => navigate(`/claim/${c.id}`)}
                className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--accent)] p-4 space-y-2 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">Claim #{c.id}</span>
                    <StatusBadge status={c.status} />
                  </div>
                  <EntityChip label={c.creditor.name} route={`/org/${c.creditor.id}`} hue={c.creditor.colorHue} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-1">
                  <div>
                    <div className="text-[var(--text-muted)]">Balance (Face)</div>
                    <div className="font-semibold tabular-nums">{formatCR(c.balance, false)}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Frozen Rate</div>
                    <div className="font-semibold tabular-nums">{(c.rateBp / 100).toFixed(2)}% APR</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Overdue</div>
                    <div className="font-semibold tabular-nums text-[var(--warning)]">{formatCR(c.overdue, false)}</div>
                  </div>
                  <div>
                    <div className="text-[var(--text-muted)]">Your Est. Value</div>
                    <div className="font-semibold tabular-nums text-[var(--accent)]">{formatShortCR(c.playerEstValue)}</div>
                  </div>
                </div>
                {c.inheritedFromPersonName && (
                  <div className="text-[11px] text-[var(--warning)] flex items-center gap-1">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>Inherited from {c.inheritedFromPersonName}</span>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'employment' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">Creditor Employment Assignment</h2>
          {person.assignment ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <div className="text-[var(--text-muted)]">Workplace</div>
                <div className="font-semibold mt-0.5">{person.assignment.workplace?.name ?? 'Idle'}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Department</div>
                <div className="font-semibold mt-0.5">{person.assignment.departmentName}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Status</div>
                <div className="font-semibold mt-0.5">{person.assignment.status}</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Wage Allocation</div>
                <div className="font-semibold tabular-nums mt-0.5">{(person.assignment.allocationBp / 100).toFixed(0)}% to debt</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Freedom Level</div>
                <div className="font-semibold tabular-nums mt-0.5">{Math.round((person.assignment.freedomLevel / 255) * 100)}%</div>
              </div>
              <div>
                <div className="text-[var(--text-muted)]">Assigned Since</div>
                <div className="font-semibold tabular-nums mt-0.5">Week {person.assignment.sinceWeek}</div>
              </div>
            </div>
          ) : (
            <div className="text-[var(--text-muted)]">No active employment assignment.</div>
          )}
        </div>
      )}

      {tab === 'family' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4">
            <h2 className="text-sm font-semibold mb-3">Family Tree &amp; Split Creditors</h2>
            <FamilyTreeDiagram
              subjectName={person.name}
              subjectCreditor={person.controllingCreditor}
              parents={person.family.parents}
              spouse={person.family.spouse}
              children={person.family.children}
              siblings={person.family.siblings}
            />
          </div>

          {person.household && (
            <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Household #{person.household.id}</h2>
                <span className="text-[var(--text-muted)]">
                  Essentials: {formatCR(person.household.essentialsWeekly, false)} / wk
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {person.household.members.map((m) => (
                  <EntityChip
                    key={m.id}
                    label={`${m.name} (${m.age}y)`}
                    route={`/person/${m.id}`}
                    hue={m.creditor?.colorHue}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'community' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 text-xs space-y-2">
          <h2 className="text-sm font-semibold">Community Membership</h2>
          {person.community ? (
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-sm">{person.community.name}</div>
                <div className="text-[var(--text-muted)]">
                  Contributed: {formatCR(person.community.contributed, false)}
                  {person.community.isLeader ? ' · Leader' : ''}
                </div>
              </div>
              <EntityChip label="View Community" route={`/community/${person.community.orgId}`} />
            </div>
          ) : (
            <div className="text-[var(--text-muted)]">Not currently a member of any community organization.</div>
          )}
        </div>
      )}

      {tab === 'timeline' && (
        <div className="rounded-2xl bg-[var(--surface)] border border-[var(--border)] p-4 divide-y divide-[var(--border)] text-xs">
          {person.events.length === 0 ? (
            <div className="text-[var(--text-muted)] py-4 text-center">No recorded personal events yet.</div>
          ) : (
            person.events.map((ev, i) => (
              <div key={i} className="py-2.5 flex justify-between gap-2">
                <div>
                  <div className="font-semibold">{ev.title}</div>
                  <div className="text-[var(--text-muted)]">{ev.detail}</div>
                </div>
                <span className="text-[var(--text-muted)] tabular-nums shrink-0">W{ev.week}</span>
              </div>
            ))
          )}
        </div>
      )}

      {/* Reassign & Creditor Controls Sheet */}
      <BottomSheet
        open={reassignOpen}
        onClose={() => setReassignOpen(false)}
        title={`Creditor Controls · ${person.name}`}
      >
        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-[var(--text-muted)] mb-1">Workplace &amp; Department</label>
            <select
              value={`${targetOrgId}:${targetDeptId}`}
              onChange={(e) => {
                const [oid, did] = e.target.value.split(':').map(Number);
                setTargetOrgId(oid);
                setTargetDeptId(did);
              }}
              className="w-full px-3 min-h-[40px] rounded-xl bg-[var(--surface-2)] border border-[var(--border)]"
            >
              {person.playerWorkplaces.flatMap((wp) =>
                wp.departments.map((d) => (
                  <option key={`${wp.orgId}:${d.id}`} value={`${wp.orgId}:${d.id}`}>
                    {wp.orgName} — {d.name} ({d.openSlots} open slots)
                  </option>
                ))
              )}
            </select>
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">Wage Allocation to Debt</span>
              <span className="font-semibold tabular-nums">{allocPct}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={80}
              step={5}
              value={allocPct}
              onChange={(e) => setAllocPct(Number(e.target.value))}
              className="w-full accent-[var(--accent)]"
            />
          </div>
          <div>
            <div className="flex justify-between mb-1">
              <span className="text-[var(--text-muted)]">Permitted Freedom</span>
              <span className="font-semibold tabular-nums">{Math.round((freedomVal / 255) * 100)}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={255}
              value={freedomVal}
              onChange={(e) => setFreedomVal(Number(e.target.value))}
              className="w-full accent-[var(--accent)]"
            />
          </div>
          <button
            type="button"
            onClick={handleReassign}
            className="w-full min-h-[44px] rounded-xl font-semibold text-sm cursor-pointer"
            style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
          >
            Apply Assignment &amp; Terms
          </button>
        </div>
      </BottomSheet>
    </div>
  );
}
