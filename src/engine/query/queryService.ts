import { ageYears, formatWeekShort } from '../core/calendar.ts';
import { clamp, cr, mulBp, type Money } from '../core/money.ts';
import { GOOD_CATALOG, GOODS, PersonFlags } from '../domain/enums.ts';
import type { ClaimStatus, CreditGradeLetter } from '../domain/enums.ts';
import type { ActionAlert, WorldState } from '../domain/types.ts';
import { valueClaimDetailed } from '../valuation/claimValuation.ts';
import { gradeIndexToLetter } from '../valuation/creditGrade.ts';
import type {
  AuctionDetail,
  AuctionRow,
  ClaimDetail,
  CommunityDetail,
  CommunityRow,
  DashboardSummary,
  DistrictOverview,
  FamilyNode,
  FinanceView,
  GlobalSearchResult,
  InsightsView,
  LedgerRow,
  OrgDetail,
  OrgRow,
  OrgSummaryBadge,
  PageRequest,
  PageResult,
  PersonDetail,
  PersonRow,
  PortfolioClaimRow,
  ShareMarketView,
} from './types.ts';

function orgBadge(world: WorldState, orgId: number): OrgSummaryBadge {
  const o = world.orgs[orgId];
  return o
    ? { id: o.id, name: o.name, kind: o.kind, sector: o.sector, colorHue: o.colorHue }
    : { id: orgId, name: `Org #${orgId}`, kind: 'business', sector: 'civic', colorHue: 200 };
}

function paginate<T>(items: T[], req: PageRequest, weekStamp: number): PageResult<T> {
  const pageSize = Math.min(100, Math.max(1, req.pageSize)) as 25 | 50 | 100;
  const total = items.length;
  const maxPage = Math.max(1, Math.ceil(total / pageSize));
  const page = clamp(req.page, 1, maxPage);
  const start = (page - 1) * pageSize;
  return {
    rows: items.slice(start, start + pageSize),
    total,
    page,
    pageSize,
    weekStamp,
  };
}

export const QueryService = {
  getDashboardSummary(world: WorldState): DashboardSummary {
    const pOrg = world.orgs[world.playerOrgId];
    const cash = world.accounts[pOrg.accountId]?.balance ?? 0;
    const prevCash =
      pOrg.history.cash.length >= 2
        ? pOrg.history.cash[pOrg.history.cash.length - 1]
        : cash;
    const prevNw =
      pOrg.history.equity.length >= 2
        ? pOrg.history.equity[pOrg.history.equity.length - 1]
        : pOrg.equityValue;

    const heldIds = world.claimsByCreditor.get(pOrg.id) ?? [];
    let claimsFace = 0;
    let claimsEst = 0;
    let overdueAmt = 0;

    const gradeMap = new Map<CreditGradeLetter, { count: number; face: Money; est: Money }>();
    for (const g of ['A', 'B', 'C', 'D', 'E'] as const) {
      gradeMap.set(g, { count: 0, face: 0, est: 0 });
    }
    const statusMap = new Map<ClaimStatus, { count: number; face: Money }>();
    const exposures: DashboardSummary['topExposures'] = [];

    for (let i = 0; i < heldIds.length; i++) {
      const cl = world.claims[heldIds[i]];
      if (!cl || cl.status === 'SETTLED') continue;
      const val = valueClaimDetailed(cl, world, pOrg).estimatedValue;
      claimsFace += cl.balance;
      claimsEst += val;
      overdueAmt += cl.overdue;

      const g: CreditGradeLetter =
        cl.debtorKind === 'person' ? gradeIndexToLetter(world.peopleHot.creditGrade[cl.debtorId]) : 'B';
      const gm = gradeMap.get(g)!;
      gm.count++;
      gm.face += cl.balance;
      gm.est += val;

      const sm = statusMap.get(cl.status) ?? { count: 0, face: 0 };
      sm.count++;
      sm.face += cl.balance;
      statusMap.set(cl.status, sm);

      if (cl.debtorKind === 'person') {
        exposures.push({
          personId: cl.debtorId,
          name: world.peopleCold[cl.debtorId]?.displayName ?? `Person #${cl.debtorId}`,
          sex: world.peopleCold[cl.debtorId]?.nameParts.sex ?? 'M',
          age: ageYears(world.peopleHot.birthWeek[cl.debtorId], world.week),
          grade: g,
          face: cl.balance,
          est: val,
          status: cl.status,
        });
      }
    }

    exposures.sort((a, b) => b.face - a.face);

    // Share holdings value across other companies
    let shareHoldingsValue = 0;
    for (const [bizId, reg] of world.shareRegisters.entries()) {
      if (bizId === pOrg.id) continue;
      const h = reg.holdings.find((x) => x.holderKind === 'org' && x.holderId === pOrg.id);
      if (h) shareHoldingsValue += h.shares * reg.lastSharePrice;
    }

    const netOutflow = pOrg.lastProfit < 0 ? Math.abs(pOrg.lastProfit) : 0;
    const runwayWeeks = netOutflow > 0 ? Math.floor(cash / netOutflow) : null;

    // Action Queue Alerts
    const alerts: ActionAlert[] = [];
    if (runwayWeeks !== null && runwayWeeks < 8) {
      alerts.push({
        id: 'low-runway',
        priority: runwayWeeks < 4 ? 'critical' : 'decision',
        title: `Cash runway: ~${runwayWeeks} weeks`,
        detail: 'List claims on the Debt Market or issue shares to raise liquidity.',
        route: '/portfolio',
        ctaLabel: 'Review Portfolio',
      });
    }

    const defaultCount = statusMap.get('DEFAULT')?.count ?? 0;
    if (defaultCount > 0) {
      alerts.push({
        id: 'defaults',
        priority: 'critical',
        title: `${defaultCount} claim(s) in default`,
        detail: 'Restructure terms, reassign debtors, or sell distressed claims.',
        route: '/portfolio',
        ctaLabel: 'Manage Claims',
      });
    }

    const openAuctions = world.debtListings.filter((l) => l.status === 'OPEN');
    const endingSoon = openAuctions.filter((l) => l.startWeek + l.durationWeeks - world.week <= 1);
    if (endingSoon.length > 0) {
      alerts.push({
        id: 'ending-auctions',
        priority: 'decision',
        title: `${endingSoon.length} auction(s) closing next week`,
        detail: 'Submit sealed bids before the weekly market clearing phase.',
        route: '/debt-market',
        ctaLabel: 'Open Market',
      });
    }

    // Check high-stress workers
    const workers = world.workersByOrg.get(pOrg.id) ?? [];
    let highStressCount = 0;
    for (const wid of workers) {
      if (world.peopleHot.stress[wid] > 165) highStressCount++;
    }
    if (highStressCount > 0) {
      alerts.push({
        id: 'worker-stress',
        priority: 'decision',
        title: `${highStressCount} worker(s) experiencing high stress`,
        detail: 'High harshness reduces efficiency and drives community organizing.',
        route: `/my-business/${pOrg.id}`,
        ctaLabel: 'Adjust Policy',
      });
    }

    // Check underpriced market opportunity
    for (const l of openAuctions.slice(0, 4)) {
      if (l.sellerOrgId === pOrg.id) continue;
      const cl = world.claims[l.claimIds[0]];
      if (!cl) continue;
      const val = valueClaimDetailed(cl, world, pOrg).estimatedValue;
      if (val > l.reserve * 1.2) {
        alerts.push({
          id: `opp-${l.id}`,
          priority: 'opportunity',
          title: `Underpriced Auction #${l.id}`,
          detail: `Reserve ${Math.round(l.reserve / 100).toLocaleString()} CR vs your est. ${Math.round(val / 100).toLocaleString()} CR.`,
          route: `/auction/${l.id}`,
          ctaLabel: 'Inspect',
        });
        break;
      }
    }

    const unreadCount = world.events.filter((e) => !e.read).length;

    const netWorthSeries = pOrg.history.weeks.map((w, idx) => ({
      week: w,
      cash: pOrg.history.cash[idx] ?? cash,
      netWorth: pOrg.history.equity[idx] ?? pOrg.equityValue,
    }));
    if (netWorthSeries.length === 0 || netWorthSeries[netWorthSeries.length - 1].week !== world.week) {
      netWorthSeries.push({ week: world.week, cash, netWorth: pOrg.equityValue });
    }

    return {
      week: world.week,
      dateLabel: formatWeekShort(world.week, world.config.baseYear),
      baseYear: world.config.baseYear,
      activeOrg: {
        id: pOrg.id,
        name: pOrg.name,
        cash,
        cashDelta: cash - prevCash,
        netWorth: pOrg.equityValue,
        netWorthDelta: pOrg.equityValue - prevNw,
        weeklyProfit: pOrg.lastProfit,
        workforceCount: workers.length,
        claimsHeldCount: heldIds.filter((id) => world.claims[id]?.status !== 'SETTLED').length,
        claimsHeldFace: claimsFace,
        claimsHeldEst: claimsEst,
        overdueAmount: overdueAmt,
        shareHoldingsValue,
        runwayWeeks,
        canBuyDebt: pOrg.canBuyDebt,
      },
      ownedOrgs: world.playerOwnedOrgIds.map((oid) => {
        const o = world.orgs[oid];
        return {
          id: o.id,
          name: o.name,
          cash: world.accounts[o.accountId]?.balance ?? 0,
          equity: o.equityValue,
        };
      }),
      alerts,
      unreadAlertsCount: unreadCount,
      tabBadges: {
        events: Math.min(99, unreadCount),
        debtMarket: endingSoon.length,
        portfolio: defaultCount,
      },
      netWorthSeries,
      weeklyCashFlow: { ...world.playerWeeklyFlow },
      portfolioByGrade: (['A', 'B', 'C', 'D', 'E'] as const).map((g) => ({
        grade: g,
        ...gradeMap.get(g)!,
      })),
      portfolioByStatus: Array.from(statusMap.entries()).map(([status, data]) => ({
        status,
        ...data,
      })),
      topExposures: exposures.slice(0, 5),
      marketSnapshot: {
        openAuctionsCount: openAuctions.length,
        endingSoonCount: endingSoon.length,
        debtPriceIndexByGrade: { ...world.metrics.debtPriceIndexByGrade },
        shareIndex: world.metrics.shareIndex,
      },
      worldPulse: world.metrics,
      recentEvents: world.events.slice(-8).reverse(),
    };
  },

  getPeoplePage(world: WorldState, req: PageRequest): PageResult<PersonRow> {
    const hot = world.peopleHot;
    const search = req.search?.trim().toLowerCase() ?? '';
    const f = req.filters ?? {};
    const rows: PersonRow[] = [];

    for (let pid = 0; pid < hot.count; pid++) {
      const alive = (hot.flags[pid] & PersonFlags.ALIVE) !== 0;
      if (f.alive !== undefined && alive !== Boolean(f.alive)) continue;
      if (f.districtId !== undefined && f.districtId !== '' && hot.districtId[pid] !== Number(f.districtId)) continue;
      if (f.creditorOrgId !== undefined && f.creditorOrgId !== '' && hot.creditorId[pid] !== Number(f.creditorOrgId)) continue;
      if (f.workplaceOrgId !== undefined && f.workplaceOrgId !== '' && hot.workplaceId[pid] !== Number(f.workplaceOrgId)) continue;
      if (f.communityId !== undefined && f.communityId !== '' && hot.communityId[pid] !== Number(f.communityId)) continue;

      const grade = gradeIndexToLetter(hot.creditGrade[pid]);
      if (f.grade && f.grade !== '' && grade !== f.grade) continue;

      const name = world.peopleCold[pid]?.displayName ?? `Person #${pid}`;
      if (search && !name.toLowerCase().includes(search)) continue;

      const claimIds = world.claimsByDebtor.get(pid) ?? [];
      let status: ClaimStatus | 'DEBT_FREE' = 'DEBT_FREE';
      for (const cid of claimIds) {
        const cl = world.claims[cid];
        if (!cl || cl.status === 'SETTLED') continue;
        if (cl.status === 'DEFAULT') {
          status = 'DEFAULT';
          break;
        }
        status = cl.status;
      }

      const credId = hot.creditorId[pid];
      const workId = hot.workplaceId[pid];
      const dId = hot.districtId[pid];

      rows.push({
        id: pid,
        name,
        sex: world.peopleCold[pid]?.nameParts.sex ?? 'M',
        age: ageYears(hot.birthWeek[pid], world.week),
        alive,
        isMinor: (hot.flags[pid] & PersonFlags.MINOR) !== 0,
        districtId: dId,
        districtName: world.districts[dId]?.name ?? `District ${dId}`,
        totalDebt: hot.totalDebt[pid],
        creditor: credId >= 0 ? orgBadge(world, credId) : null,
        workplace: workId >= 0 ? orgBadge(world, workId) : null,
        grade,
        status,
        weeklyWage: hot.weeklyWage[pid],
        stress: hot.stress[pid],
        skill: hot.skill[pid],
        efficiency: hot.efficiency[pid],
      });
    }

    const dir = req.sortDir === 'asc' ? 1 : -1;
    const key = req.sortKey ?? 'totalDebt';
    rows.sort((a, b) => {
      if (key === 'name') return a.name.localeCompare(b.name) * dir;
      if (key === 'age') return (a.age - b.age) * dir;
      if (key === 'wage') return (a.weeklyWage - b.weeklyWage) * dir;
      if (key === 'stress') return (a.stress - b.stress) * dir;
      return (a.totalDebt - b.totalDebt) * dir;
    });

    return paginate(rows, req, world.week);
  },

  getPersonDetail(world: WorldState, personId: number): PersonDetail | null {
    const hot = world.peopleHot;
    if (personId < 0 || personId >= hot.count) return null;
    const cold = world.peopleCold[personId];
    const pOrg = world.orgs[world.playerOrgId];
    const hhId = hot.householdId[personId];
    const hh = world.households[hhId];

    const toFamilyNode = (pid: number): FamilyNode => ({
      id: pid,
      name: world.peopleCold[pid]?.displayName ?? `Person #${pid}`,
      sex: world.peopleCold[pid]?.nameParts.sex ?? 'M',
      age: ageYears(hot.birthWeek[pid], world.week),
      alive: (hot.flags[pid] & PersonFlags.ALIVE) !== 0,
      totalDebt: hot.totalDebt[pid],
      creditor: hot.creditorId[pid] >= 0 ? orgBadge(world, hot.creditorId[pid]) : null,
      sameHousehold: hot.householdId[pid] === hhId,
    });

    const parents: FamilyNode[] = [];
    if (hot.parentA[personId] >= 0) parents.push(toFamilyNode(hot.parentA[personId]));
    if (hot.parentB[personId] >= 0) parents.push(toFamilyNode(hot.parentB[personId]));

    const spouse = hot.spouseId[personId] >= 0 ? toFamilyNode(hot.spouseId[personId]) : null;
    const children = (world.childrenByParent.get(personId) ?? []).map(toFamilyNode);

    const siblingSet = new Set<number>();
    for (const p of [hot.parentA[personId], hot.parentB[personId]]) {
      if (p >= 0) {
        for (const ch of world.childrenByParent.get(p) ?? []) {
          if (ch !== personId) siblingSet.add(ch);
        }
      }
    }
    const siblings = Array.from(siblingSet).map(toFamilyNode);

    const assign = world.assignments.get(personId);
    const workOrg = hot.workplaceId[personId] >= 0 ? world.orgs[hot.workplaceId[personId]] : undefined;
    const dept = workOrg && assign ? workOrg.departments.find((d) => d.id === assign.departmentId) : undefined;

    const gross = hot.weeklyWage[personId];
    const allocBp = assign ? assign.allocationBp : 0;
    const allocation = hot.creditorId[personId] >= 0 ? mulBp(gross, allocBp) : 0;
    const permitted = gross - allocation;
    const poolContrib = hh ? mulBp(permitted, hh.poolBp) : 0;

    const claimIds = world.claimsByDebtor.get(personId) ?? [];
    const claims = claimIds.map((cid) => {
      const c = world.claims[cid];
      return {
        id: c.id,
        creditor: orgBadge(world, c.creditorOrgId),
        originalPrincipal: c.originalPrincipal,
        balance: c.balance,
        rateBp: c.rateBp,
        scheduledWeekly: Math.round(c.scheduledPerCycle / Math.max(1, c.intervalWeeks)),
        overdue: c.overdue,
        status: c.status,
        inheritedFromPersonId: c.inheritedFromPersonId,
        inheritedFromPersonName:
          c.inheritedFromPersonId !== undefined
            ? world.peopleCold[c.inheritedFromPersonId]?.displayName
            : undefined,
        listingId: c.listingId,
        playerEstValue: valueClaimDetailed(c, world, pOrg).estimatedValue,
        ownerHistory: c.ownerHistory.map((h) => ({
          org: orgBadge(world, h.orgId),
          fromWeek: h.fromWeek,
          pricePaid: h.pricePaid,
        })),
      };
    });

    const commOrgId = hot.communityId[personId];
    const comm = commOrgId >= 0 ? world.communities.find((c) => c.orgId === commOrgId) : undefined;

    return {
      id: personId,
      name: cold.displayName,
      age: ageYears(hot.birthWeek[personId], world.week),
      alive: (hot.flags[personId] & PersonFlags.ALIVE) !== 0,
      isMinor: (hot.flags[personId] & PersonFlags.MINOR) !== 0,
      sex: cold.nameParts.sex,
      districtId: hot.districtId[personId],
      districtName: world.districts[hot.districtId[personId]]?.name ?? 'District',
      formerOccupation: cold.formerOccupation,
      traits: cold.traits,
      goals: cold.goals,
      health: hot.health[personId],
      energy: hot.energy[personId],
      stress: hot.stress[personId],
      trust: hot.trust[personId],
      satisfaction: hot.satisfaction[personId],
      freedom: hot.freedom[personId],
      loyalty: hot.loyalty[personId],
      organizing: hot.organizing[personId],
      reliability: hot.reliability[personId],
      skill: hot.skill[personId],
      efficiency: hot.efficiency[personId],
      grade: gradeIndexToLetter(hot.creditGrade[personId]),
      wallet: hot.wallet[personId],
      savings: hot.savings[personId],
      totalDebt: hot.totalDebt[personId],
      weeklyWage: gross,
      essentials: hot.essentials[personId],
      controllingCreditor: hot.creditorId[personId] >= 0 ? orgBadge(world, hot.creditorId[personId]) : null,
      isControlledByPlayer: hot.creditorId[personId] === world.playerOrgId,
      assignment: assign
        ? {
            workplace: workOrg ? orgBadge(world, workOrg.id) : null,
            departmentId: assign.departmentId,
            departmentName: dept?.name ?? (workOrg ? 'Operations' : 'Unassigned'),
            role: assign.role,
            allocationBp: assign.allocationBp,
            freedomLevel: assign.freedomLevel,
            status: assign.status,
            sinceWeek: assign.sinceWeek,
            transitionWeeksLeft: assign.transitionWeeksLeft,
          }
        : null,
      wageFlow: {
        gross,
        allocation,
        allocationBp: allocBp,
        permitted,
        householdPoolContribution: poolContrib,
      },
      claims,
      family: { parents, spouse, children, siblings },
      household: hh
        ? {
            id: hh.id,
            districtName: world.districts[hh.districtId]?.name ?? 'District',
            poolBp: hh.poolBp,
            essentialsWeekly: hh.essentialsWeekly,
            lastUnmetEssentials: hh.lastUnmetEssentials,
            members: hh.memberIds.map(toFamilyNode),
          }
        : null,
      community: comm
        ? {
            orgId: comm.orgId,
            name: comm.name,
            status: comm.status,
            contributed: comm.contributions[personId] ?? 0,
            isLeader: comm.governance.leaderId === personId,
          }
        : null,
      history: cold.history,
      events: [...cold.events].reverse(),
      playerWorkplaces: world.playerOwnedOrgIds.map((oid) => {
        const o = world.orgs[oid];
        return {
          orgId: o.id,
          orgName: o.name,
          departments: o.departments.map((d) => ({
            id: d.id,
            name: d.name,
            openSlots: Math.max(0, d.capacity - d.headcount),
          })),
        };
      }),
    };
  },

  getPortfolioPage(world: WorldState, req: PageRequest): PageResult<PortfolioClaimRow> {
    const pOrg = world.orgs[world.playerOrgId];
    const claimIds = world.claimsByCreditor.get(pOrg.id) ?? [];
    const search = req.search?.trim().toLowerCase() ?? '';
    const f = req.filters ?? {};
    const rows: PortfolioClaimRow[] = [];

    for (const cid of claimIds) {
      const c = world.claims[cid];
      if (!c || c.status === 'SETTLED') continue;
      if (f.status && f.status !== '' && c.status !== f.status) continue;

      const debtorName =
        c.debtorKind === 'person'
          ? world.peopleCold[c.debtorId]?.displayName ?? `Person #${c.debtorId}`
          : world.orgs[c.debtorId]?.name ?? `Org #${c.debtorId}`;
      if (search && !debtorName.toLowerCase().includes(search)) continue;

      const grade: CreditGradeLetter =
        c.debtorKind === 'person' ? gradeIndexToLetter(world.peopleHot.creditGrade[c.debtorId]) : 'B';
      if (f.grade && f.grade !== '' && grade !== f.grade) continue;

      const distId =
        c.debtorKind === 'person'
          ? world.peopleHot.districtId[c.debtorId]
          : world.orgs[c.debtorId]?.districtId ?? 0;
      const workId = c.debtorKind === 'person' ? world.peopleHot.workplaceId[c.debtorId] : -1;

      rows.push({
        id: c.id,
        debtorKind: c.debtorKind,
        debtorId: c.debtorId,
        debtorName,
        districtName: world.districts[distId]?.name ?? 'District',
        workplaceName: workId >= 0 ? world.orgs[workId]?.name ?? 'Employed' : 'Unemployed',
        grade,
        balance: c.balance,
        estValue: valueClaimDetailed(c, world, pOrg).estimatedValue,
        rateBp: c.rateBp,
        scheduledWeekly: Math.round(c.scheduledPerCycle / Math.max(1, c.intervalWeeks)),
        overdue: c.overdue,
        status: c.status,
        originWeek: c.originWeek,
        lastTransferWeek: c.lastTransferWeek,
        inCoolOff: world.week - c.lastTransferWeek < world.config.coolOffWeeks,
        listingId: c.listingId,
      });
    }

    const dir = req.sortDir === 'asc' ? 1 : -1;
    const key = req.sortKey ?? 'balance';
    rows.sort((a, b) => {
      if (key === 'estValue') return (a.estValue - b.estValue) * dir;
      if (key === 'overdue') return (a.overdue - b.overdue) * dir;
      if (key === 'name') return a.debtorName.localeCompare(b.debtorName) * dir;
      return (a.balance - b.balance) * dir;
    });

    return paginate(rows, req, world.week);
  },

  getClaimDetail(world: WorldState, claimId: number): ClaimDetail | null {
    const c = world.claims[claimId];
    if (!c) return null;
    const pOrg = world.orgs[world.playerOrgId];
    const debtorName =
      c.debtorKind === 'person'
        ? world.peopleCold[c.debtorId]?.displayName ?? `Person #${c.debtorId}`
        : world.orgs[c.debtorId]?.name ?? `Org #${c.debtorId}`;

    return {
      id: c.id,
      debtorKind: c.debtorKind,
      debtorId: c.debtorId,
      debtorName,
      creditor: orgBadge(world, c.creditorOrgId),
      isOwnedByPlayer: c.creditorOrgId === world.playerOrgId,
      originalPrincipal: c.originalPrincipal,
      balance: c.balance,
      rateBp: c.rateBp,
      scheduledPerCycle: c.scheduledPerCycle,
      intervalWeeks: c.intervalWeeks,
      overdue: c.overdue,
      missedInstallments: c.missedInstallments,
      status: c.status,
      originWeek: c.originWeek,
      lastTransferWeek: c.lastTransferWeek,
      totalCollected: c.totalCollected,
      listingId: c.listingId,
      inCoolOff: world.week - c.lastTransferWeek < world.config.coolOffWeeks,
      inheritedFromPersonId: c.inheritedFromPersonId,
      inheritedFromPersonName:
        c.inheritedFromPersonId !== undefined
          ? world.peopleCold[c.inheritedFromPersonId]?.displayName
          : undefined,
      valuation: valueClaimDetailed(c, world, pOrg),
      ownerHistory: c.ownerHistory.map((h) => ({
        org: orgBadge(world, h.orgId),
        fromWeek: h.fromWeek,
        pricePaid: h.pricePaid,
      })),
      balanceHistory: c.balanceHistory,
      paymentHistory: c.paymentHistory,
    };
  },

  getDebtMarketPage(
    world: WorldState,
    tab: 'browse' | 'my_listings' | 'my_bids' | 'results',
    req: PageRequest
  ): PageResult<AuctionRow> {
    const pOrg = world.orgs[world.playerOrgId];
    const search = req.search?.trim().toLowerCase() ?? '';
    const rows: AuctionRow[] = [];

    for (const l of world.debtListings) {
      const playerBid = world.bids.find((b) => b.listingId === l.id && b.bidderOrgId === pOrg.id);
      if (tab === 'browse' && l.status !== 'OPEN') continue;
      if (tab === 'my_listings' && l.sellerOrgId !== pOrg.id) continue;
      if (tab === 'my_bids' && (!playerBid || l.status !== 'OPEN')) continue;
      if (tab === 'results' && l.status === 'OPEN') continue;

      let totalBalance = 0;
      let playerVal = 0;
      const grades = new Set<CreditGradeLetter>();
      let primaryDebtorId = -1;
      let primaryDebtorName = 'Portfolio';

      for (const cid of l.claimIds) {
        const c = world.claims[cid];
        if (!c) continue;
        totalBalance += c.balance;
        playerVal += valueClaimDetailed(c, world, pOrg).estimatedValue;
        if (c.debtorKind === 'person') {
          grades.add(gradeIndexToLetter(world.peopleHot.creditGrade[c.debtorId]));
          if (primaryDebtorId === -1) {
            primaryDebtorId = c.debtorId;
            primaryDebtorName = world.peopleCold[c.debtorId]?.displayName ?? `Person #${c.debtorId}`;
          }
        }
      }

      const seller = orgBadge(world, l.sellerOrgId);
      if (
        search &&
        !seller.name.toLowerCase().includes(search) &&
        !primaryDebtorName.toLowerCase().includes(search) &&
        !`#${l.id}`.includes(search)
      ) {
        continue;
      }

      const bidCount = world.bids.filter((b) => b.listingId === l.id).length;
      rows.push({
        id: l.id,
        seller,
        claimCount: l.claimIds.length,
        primaryDebtorName: l.claimIds.length > 1 ? `${primaryDebtorName} +${l.claimIds.length - 1}` : primaryDebtorName,
        primaryDebtorId,
        totalBalance,
        playerValuation: playerVal,
        reserve: l.reserve,
        weeksLeft: Math.max(0, l.startWeek + l.durationWeeks - world.week),
        urgency: l.urgency,
        isFireSale: l.urgency >= 0.75,
        grades: Array.from(grades),
        bidCount,
        playerBidAmount: playerBid?.amount,
        status: l.status,
        winningOrg: l.winningOrgId !== undefined ? orgBadge(world, l.winningOrgId) : undefined,
        finalPrice: l.finalPrice,
      });
    }

    if (tab === 'results') {
      rows.sort((a, b) => b.id - a.id);
    } else {
      rows.sort((a, b) => a.weeksLeft - b.weeksLeft || b.urgency - a.urgency);
    }

    return paginate(rows, req, world.week);
  },

  getAuctionDetail(world: WorldState, listingId: number): AuctionDetail | null {
    const l = world.debtListings.find((x) => x.id === listingId);
    if (!l) return null;
    const pOrg = world.orgs[world.playerOrgId];
    const playerCash = world.accounts[pOrg.accountId]?.balance ?? 0;
    const playerBid = world.bids.find((b) => b.listingId === l.id && b.bidderOrgId === pOrg.id);

    let totalBalance = 0;
    let totalVal = 0;
    const grades = new Set<CreditGradeLetter>();
    const claims: AuctionDetail['claims'] = [];

    for (const cid of l.claimIds) {
      const c = world.claims[cid];
      if (!c) continue;
      const v = valueClaimDetailed(c, world, pOrg);
      totalBalance += c.balance;
      totalVal += v.estimatedValue;
      const g = c.debtorKind === 'person' ? gradeIndexToLetter(world.peopleHot.creditGrade[c.debtorId]) : 'B';
      grades.add(g);
      const workId = c.debtorKind === 'person' ? world.peopleHot.workplaceId[c.debtorId] : -1;
      claims.push({
        id: c.id,
        debtorId: c.debtorId,
        debtorName:
          c.debtorKind === 'person'
            ? world.peopleCold[c.debtorId]?.displayName ?? `Person #${c.debtorId}`
            : world.orgs[c.debtorId]?.name ?? `Org #${c.debtorId}`,
        grade: g,
        balance: c.balance,
        rateBp: c.rateBp,
        reliability: c.debtorKind === 'person' ? Math.round((world.peopleHot.reliability[c.debtorId] / 255) * 100) : 80,
        status: c.status,
        workplaceName: workId >= 0 ? world.orgs[workId]?.name ?? 'Employed' : 'Unemployed',
        playerValuation: v.estimatedValue,
        lowBand: v.lowBand,
        highBand: v.highBand,
        hasOpenSlot: v.hasOpenSlot,
        assumptions: v.assumptions,
        paymentHistory: c.paymentHistory,
      });
    }

    const primaryGrade = Array.from(grades)[0] ?? 'B';
    let ineligibleReason: string | undefined;
    if (l.status !== 'OPEN') ineligibleReason = `Listing is ${l.status}.`;
    else if (l.sellerOrgId === pOrg.id) ineligibleReason = 'You cannot bid on your own listing.';
    else if (!pOrg.canBuyDebt) ineligibleReason = 'Your organization is not eligible to purchase debt.';
    else if (playerCash < l.reserve) ineligibleReason = 'Insufficient cash to meet the reserve.';

    return {
      id: l.id,
      seller: orgBadge(world, l.sellerOrgId),
      claimCount: l.claimIds.length,
      primaryDebtorName: claims[0]?.debtorName ?? 'Claim',
      primaryDebtorId: claims[0]?.debtorId ?? -1,
      totalBalance,
      playerValuation: totalVal,
      reserve: l.reserve,
      weeksLeft: Math.max(0, l.startWeek + l.durationWeeks - world.week),
      urgency: l.urgency,
      isFireSale: l.urgency >= 0.75,
      grades: Array.from(grades),
      bidCount: world.bids.filter((b) => b.listingId === l.id).length,
      playerBidAmount: playerBid?.amount,
      status: l.status,
      winningOrg: l.winningOrgId !== undefined ? orgBadge(world, l.winningOrgId) : undefined,
      finalPrice: l.finalPrice,
      claims,
      playerCash,
      playerCanBid: !ineligibleReason,
      ineligibleReason,
      marketIndexPct: world.metrics.debtPriceIndexByGrade[primaryGrade],
    };
  },

  getOrgsPage(world: WorldState, req: PageRequest): PageResult<OrgRow> {
    const search = req.search?.trim().toLowerCase() ?? '';
    const f = req.filters ?? {};
    const rows: OrgRow[] = [];

    for (const o of world.orgs) {
      if (o.kind === 'community') continue; // communities have their own directory
      if (f.kind && f.kind !== '' && o.kind !== f.kind) continue;
      if (f.districtId !== undefined && f.districtId !== '' && o.districtId !== Number(f.districtId)) continue;
      if (search && !o.name.toLowerCase().includes(search)) continue;

      const held = world.claimsByCreditor.get(o.id) ?? [];
      let face = 0;
      let def = 0;
      let activeCount = 0;
      for (const cid of held) {
        const c = world.claims[cid];
        if (!c || c.status === 'SETTLED') continue;
        face += c.balance;
        activeCount++;
        if (c.status === 'DEFAULT') def++;
      }
      const prevEq = o.history.equity[Math.max(0, o.history.equity.length - 7)] ?? o.equityValue;
      const chg = prevEq > 0 ? Number((((o.equityValue - prevEq) / prevEq) * 100).toFixed(1)) : 0;

      rows.push({
        id: o.id,
        name: o.name,
        kind: o.kind,
        sector: o.sector,
        districtName: world.districts[o.districtId]?.name ?? 'District',
        colorHue: o.colorHue,
        equityValue: o.equityValue,
        equityChange13wPct: chg,
        claimsFace: face,
        workforceCount: (world.workersByOrg.get(o.id) ?? []).length,
        defaultRatePct: activeCount > 0 ? Number(((def / activeCount) * 100).toFixed(1)) : 0,
        isPlayerControlled: o.isPlayerControlled,
        followedByPlayer: o.followedByPlayer,
      });
    }

    rows.sort((a, b) => b.equityValue - a.equityValue);
    return paginate(rows, req, world.week);
  },

  getOrgDetail(world: WorldState, orgId: number): OrgDetail | null {
    const o = world.orgs[orgId];
    if (!o) return null;
    const pOrg = world.orgs[world.playerOrgId];
    const cash = world.accounts[o.accountId]?.balance ?? 0;

    const held = world.claimsByCreditor.get(o.id) ?? [];
    let face = 0;
    let est = 0;
    let def = 0;
    let active = 0;
    let controlled = 0;
    for (const cid of held) {
      const c = world.claims[cid];
      if (!c || c.status === 'SETTLED') continue;
      face += c.balance;
      est += valueClaimDetailed(c, world, pOrg).estimatedValue;
      active++;
      if (c.status === 'DEFAULT') def++;
      if (c.debtorKind === 'person' && world.peopleHot.creditorId[c.debtorId] === o.id) controlled++;
    }

    let liabilities = 0;
    for (const cid of world.orgClaimsByDebtor.get(o.id) ?? []) {
      const c = world.claims[cid];
      if (c && c.status !== 'SETTLED') liabilities += c.balance;
    }

    const workers = world.workersByOrg.get(o.id) ?? [];
    const depts = o.departments.map((d) => {
      let stressSum = 0;
      let count = 0;
      for (const wid of workers) {
        if (world.assignments.get(wid)?.departmentId === d.id) {
          stressSum += world.peopleHot.stress[wid];
          count++;
        }
      }
      return {
        id: d.id,
        name: d.name,
        capacity: d.capacity,
        headcount: d.headcount,
        skillsWanted: d.skillsWanted,
        baseWage: d.baseWage,
        unrestAvg: count > 0 ? Math.round((stressSum / count / 255) * 100) : 0,
      };
    });

    const reg = world.shareRegisters.get(o.id);

    return {
      id: o.id,
      name: o.name,
      kind: o.kind,
      sector: o.sector,
      districtId: o.districtId,
      districtName: world.districts[o.districtId]?.name ?? 'District',
      foundedWeek: o.foundedWeek,
      colorHue: o.colorHue,
      isPlayerControlled: o.isPlayerControlled,
      isPubliclyListed: o.isPubliclyListed,
      followedByPlayer: o.followedByPlayer,
      canBuyDebt: o.canBuyDebt,
      cash,
      equityValue: o.equityValue,
      weeklyRevenue: o.lastRevenue,
      weeklyExpenses: o.lastExpenses,
      weeklyProfit: o.lastProfit,
      weeklyPayroll: o.lastPayroll,
      weeklyInputCost: o.lastInputCost,
      weeklyCollections: o.lastCollections,
      liabilities,
      claimsHeldCount: active,
      claimsHeldFace: face,
      claimsHeldEst: est,
      defaultRatePct: active > 0 ? Number(((def / active) * 100).toFixed(1)) : 0,
      workforceCount: workers.length,
      controlledDebtorsCount: controlled,
      departments: depts,
      recipe: o.recipe,
      productionIntensityBp: o.productionIntensityBp ?? 10000,
      priceMarkupBp: o.priceMarkupBp ?? 10000,
      corporateDebts: (world.orgClaimsByDebtor.get(o.id) ?? [])
        .map((cid) => world.claims[cid])
        .filter((c) => c && c.status !== 'SETTLED')
        .map((c) => ({
          claimId: c.id,
          creditor: orgBadge(world, c.creditorOrgId),
          balance: c.balance,
          rateBp: c.rateBp,
          scheduledWeekly: Math.round(c.scheduledPerCycle / Math.max(1, c.intervalWeeks)),
          status: c.status,
        })),
      inventory: Object.entries(o.inventory)
        .filter(([, q]) => (q ?? 0) > 0)
        .map(([g, qty]) => ({
          good: g as keyof typeof GOOD_CATALOG,
          name: GOOD_CATALOG[g as keyof typeof GOOD_CATALOG]?.name ?? g,
          qty: qty ?? 0,
        })),
      policy: { ...o.policy },
      shareRegister: reg
        ? {
            totalShares: reg.totalShares,
            lastSharePrice: reg.lastSharePrice,
            holdings: reg.holdings.map((h) => ({
              ...h,
              pct: Number(((h.shares / Math.max(1, reg.totalShares)) * 100).toFixed(1)),
            })),
            priceHistory: reg.priceHistory,
          }
        : undefined,
      allies: o.allies.map((id) => orgBadge(world, id)),
      rivals: o.rivals.map((id) => orgBadge(world, id)),
      history: o.history,
      events: [...o.events].reverse(),
    };
  },

  getAvailableWorkers(world: WorldState, search = ''): PersonRow[] {
    const hot = world.peopleHot;
    const q = search.trim().toLowerCase();
    const out: PersonRow[] = [];
    for (let pid = 0; pid < hot.count && out.length < 40; pid++) {
      if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
      if ((hot.flags[pid] & PersonFlags.MINOR) !== 0) continue;
      const credId = hot.creditorId[pid];
      if (credId >= 0 && credId !== world.playerOrgId) continue;
      if (hot.workplaceId[pid] === world.playerOrgId) continue;
      // Prefer unemployed first, or people in other free-market workplaces if none
      if (hot.workplaceId[pid] >= 0 && out.length > 15) continue;
      const name = world.peopleCold[pid]?.displayName ?? `Person #${pid}`;
      if (q && !name.toLowerCase().includes(q)) continue;
      const dId = hot.districtId[pid];
      const workId = hot.workplaceId[pid];
      out.push({
        id: pid,
        name,
        sex: world.peopleCold[pid]?.nameParts.sex ?? 'M',
        age: ageYears(hot.birthWeek[pid], world.week),
        alive: true,
        isMinor: false,
        districtId: dId,
        districtName: world.districts[dId]?.name ?? 'District',
        totalDebt: hot.totalDebt[pid],
        creditor: credId >= 0 ? orgBadge(world, credId) : null,
        workplace: workId >= 0 ? orgBadge(world, workId) : null,
        grade: gradeIndexToLetter(hot.creditGrade[pid]),
        status: 'CURRENT',
        weeklyWage: hot.weeklyWage[pid],
        stress: hot.stress[pid],
        skill: hot.skill[pid],
        efficiency: hot.efficiency[pid],
      });
    }
    out.sort((a, b) => (a.workplace ? 1 : 0) - (b.workplace ? 1 : 0) || b.efficiency - a.efficiency);
    return out;
  },

  previewPolicyImpact(
    world: WorldState,
    orgId: number,
    allocationBp: number,
    freedom: number,
    harshness: number
  ): {
    avgClaimValueBefore: Money;
    avgClaimValueAfter: Money;
    projectedStressDelta: number;
    projectedProductivityDeltaPct: number;
  } {
    const org = world.orgs[orgId];
    if (!org) {
      return {
        avgClaimValueBefore: 0,
        avgClaimValueAfter: 0,
        projectedStressDelta: 0,
        projectedProductivityDeltaPct: 0,
      };
    }
    const held = (world.claimsByCreditor.get(orgId) ?? []).slice(0, 15);
    let beforeSum = 0;
    let afterSum = 0;
    const saved = { ...org.policy };

    for (const cid of held) {
      const c = world.claims[cid];
      if (c && c.status !== 'SETTLED') beforeSum += valueClaimDetailed(c, world, org).estimatedValue;
    }
    org.policy = { ...org.policy, defaultAllocationBp: allocationBp, defaultFreedom: freedom, harshness };
    for (const cid of held) {
      const c = world.claims[cid];
      if (c && c.status !== 'SETTLED') afterSum += valueClaimDetailed(c, world, org).estimatedValue;
    }
    org.policy = saved;

    const count = Math.max(1, held.length);
    const harshDelta = (harshness - saved.harshness) / 255;
    const allocDelta = (allocationBp - saved.defaultAllocationBp) / 10000;
    const stressDelta = Math.round(harshDelta * 40 + allocDelta * 25 - ((freedom - saved.defaultFreedom) / 255) * 20);
    const prodDelta = Math.round(-stressDelta * 0.45);

    return {
      avgClaimValueBefore: Math.round(beforeSum / count),
      avgClaimValueAfter: Math.round(afterSum / count),
      projectedStressDelta: stressDelta,
      projectedProductivityDeltaPct: prodDelta,
    };
  },

  getCommunitiesPage(world: WorldState, req: PageRequest): PageResult<CommunityRow> {
    const rows: CommunityRow[] = world.communities.map((comm) => {
      const org = world.orgs[comm.orgId];
      const fundTotal =
        (world.accounts[comm.fundAccountId]?.balance ?? 0) +
        (org ? world.accounts[org.accountId]?.balance ?? 0 : 0);
      const held = (world.claimsByCreditor.get(comm.orgId) ?? []).filter(
        (cid) => world.claims[cid]?.status !== 'SETTLED'
      ).length;
      return {
        orgId: comm.orgId,
        name: comm.name,
        status: comm.status,
        districtName: world.districts[org?.districtId ?? 0]?.name ?? 'District',
        memberCount: comm.memberIds.length,
        minMembers: world.config.minCommunityMembers,
        fundTotal,
        minFund: world.config.minCommunityFund,
        trust: comm.trust,
        claimsHeldCount: held,
        harshness: org?.policy.harshness ?? 45,
        allocationBp: org?.policy.defaultAllocationBp ?? 2800,
      };
    });

    rows.sort((a, b) => b.memberCount - a.memberCount);
    return paginate(rows, req, world.week);
  },

  getCommunityDetail(world: WorldState, orgId: number): CommunityDetail | null {
    const comm = world.communities.find((c) => c.orgId === orgId);
    const org = world.orgs[orgId];
    if (!comm || !org) return null;

    const fundTotal =
      (world.accounts[comm.fundAccountId]?.balance ?? 0) +
      (world.accounts[org.accountId]?.balance ?? 0);
    const held = (world.claimsByCreditor.get(comm.orgId) ?? []).filter(
      (cid) => world.claims[cid]?.status !== 'SETTLED'
    ).length;

    return {
      orgId: comm.orgId,
      name: comm.name,
      status: comm.status,
      districtName: world.districts[org.districtId]?.name ?? 'District',
      memberCount: comm.memberIds.length,
      minMembers: world.config.minCommunityMembers,
      fundTotal,
      minFund: world.config.minCommunityFund,
      trust: comm.trust,
      claimsHeldCount: held,
      harshness: org.policy.harshness,
      allocationBp: org.policy.defaultAllocationBp,
      disputes: comm.disputes,
      governanceModel: comm.governance.model,
      leaderId: comm.governance.leaderId,
      leaderName:
        comm.governance.leaderId !== undefined
          ? world.peopleCold[comm.governance.leaderId]?.displayName
          : undefined,
      registeredWeek: comm.registeredWeek,
      canBuyDebt: org.canBuyDebt,
      members: comm.memberIds.slice(0, 100).map((pid) => ({
        personId: pid,
        name: world.peopleCold[pid]?.displayName ?? `Person #${pid}`,
        contribution: comm.contributions[pid] ?? 0,
        grade: gradeIndexToLetter(world.peopleHot.creditGrade[pid]),
        debt: world.peopleHot.totalDebt[pid],
      })),
      history: comm.history,
      policy: { ...org.policy },
    };
  },

  getShareMarketView(world: WorldState): ShareMarketView {
    const pId = world.playerOrgId;
    const companies: ShareMarketView['companies'] = [];

    for (const [bizId, reg] of world.shareRegisters.entries()) {
      const biz = world.orgs[bizId];
      if (!biz) continue;
      const prevPrice =
        reg.priceHistory[Math.max(0, reg.priceHistory.length - 2)]?.price ?? reg.lastSharePrice;
      const chg = prevPrice > 0 ? Number((((reg.lastSharePrice - prevPrice) / prevPrice) * 100).toFixed(1)) : 0;
      const playerHolding = reg.holdings.find((h) => h.holderKind === 'org' && h.holderId === pId);
      const openShares = world.shareListings
        .filter((l) => l.businessId === bizId && l.status === 'OPEN')
        .reduce((s, l) => s + l.sharesOffered, 0);

      companies.push({
        orgId: biz.id,
        name: biz.name,
        sector: biz.sector,
        colorHue: biz.colorHue,
        sharePrice: reg.lastSharePrice,
        changePct: chg,
        totalShares: reg.totalShares,
        marketCap: reg.totalShares * reg.lastSharePrice,
        equityEstimate: biz.equityValue,
        playerShares: playerHolding?.shares ?? 0,
        playerPct: Number((((playerHolding?.shares ?? 0) / Math.max(1, reg.totalShares)) * 100).toFixed(1)),
        openListingShares: openShares,
        isPlayerCompany: biz.id === pId,
      });
    }

    const goodsPrices = GOODS.map((g) => ({
      good: g,
      name: GOOD_CATALOG[g].name,
      category: GOOD_CATALOG[g].category,
      basePrice: cr(GOOD_CATALOG[g].basePriceCr),
      districtPrices: world.districts.map((d) => ({
        districtId: d.id,
        districtName: d.name,
        price: d.prices[g],
        supply: d.supply[g],
        demand: d.demand[g],
      })),
    }));

    return {
      shareIndex: world.metrics.shareIndex,
      companies,
      goodsPrices,
    };
  },

  getFinanceView(world: WorldState): FinanceView {
    const pOrg = world.orgs[world.playerOrgId];
    const cash = world.accounts[pOrg.accountId]?.balance ?? 0;
    const netOutflow = pOrg.lastProfit < 0 ? Math.abs(pOrg.lastProfit) : 0;
    const runwayWeeks = netOutflow > 0 ? Math.floor(cash / netOutflow) : null;

    const forecast13w: FinanceView['forecast13w'] = [];
    let proj = cash;
    for (let i = 1; i <= 13; i++) {
      proj += pOrg.lastProfit;
      const spread = Math.round(Math.max(cr(5000), Math.abs(pOrg.lastRevenue) * 0.14) * Math.sqrt(i));
      forecast13w.push({
        week: world.week + i,
        projectedCash: Math.max(0, proj),
        lowBand: Math.max(0, proj - spread),
        highBand: Math.max(0, proj + spread),
      });
    }

    const corpDebts = (world.orgClaimsByDebtor.get(pOrg.id) ?? [])
      .map((cid) => world.claims[cid])
      .filter((c) => c && c.status !== 'SETTLED')
      .map((c) => ({
        claimId: c.id,
        creditor: orgBadge(world, c.creditorOrgId),
        balance: c.balance,
        rateBp: c.rateBp,
        scheduledWeekly: Math.round(c.scheduledPerCycle / Math.max(1, c.intervalWeeks)),
        status: c.status,
      }));

    return {
      cash,
      netWorth: pOrg.equityValue,
      weeklyRevenue: pOrg.lastRevenue,
      weeklyExpenses: pOrg.lastExpenses,
      weeklyProfit: pOrg.lastProfit,
      runwayWeeks,
      forecast13w,
      corporateDebts: corpDebts,
    };
  },

  getLedgerPage(world: WorldState, req: PageRequest): PageResult<LedgerRow> {
    const pOrg = world.orgs[world.playerOrgId];
    const pAcc = pOrg.accountId;
    const rows: LedgerRow[] = [];

    for (let i = world.transactions.length - 1; i >= 0; i--) {
      const tx = world.transactions[i];
      if (tx.fromAccountId !== pAcc && tx.toAccountId !== pAcc) continue;
      rows.push({
        id: tx.id,
        week: tx.week,
        fromLabel: world.accounts[tx.fromAccountId]?.label ?? `Acc #${tx.fromAccountId}`,
        toLabel: world.accounts[tx.toAccountId]?.label ?? `Acc #${tx.toAccountId}`,
        direction: tx.toAccountId === pAcc ? 'in' : 'out',
        amount: tx.amount,
        reason: tx.reason,
        note: tx.note,
      });
    }

    return paginate(rows, req, world.week);
  },

  getDistrictsOverview(world: WorldState): DistrictOverview[] {
    const hot = world.peopleHot;
    return world.districts.map((d) => {
      let pop = 0;
      let debt = 0;
      let wageSum = 0;
      let workers = 0;
      for (let pid = 0; pid < hot.count; pid++) {
        if ((hot.flags[pid] & PersonFlags.ALIVE) === 0 || hot.districtId[pid] !== d.id) continue;
        pop++;
        debt += hot.totalDebt[pid];
        if (hot.workplaceId[pid] >= 0) {
          wageSum += hot.weeklyWage[pid];
          workers++;
        }
      }
      const comms = world.communities.filter(
        (c) => world.orgs[c.orgId]?.districtId === d.id && c.status !== 'COLLAPSED'
      ).length;
      const topOrgs = world.orgs
        .filter((o) => o.districtId === d.id && o.kind !== 'registry')
        .slice(0, 4)
        .map((o) => orgBadge(world, o.id));

      return {
        id: d.id,
        name: d.name,
        description: d.description,
        svgCoords: d.svgCoords,
        population: pop,
        totalDebt: debt,
        avgWage: workers > 0 ? Math.round(wageSum / workers) : 0,
        priceIndex: d.priceHistory[d.priceHistory.length - 1]?.index ?? 100,
        unrestLevel: d.unrestLevel,
        infrastructureLevel: d.infrastructureLevel,
        communitiesCount: comms,
        topOrgs,
        priceHistory: d.priceHistory,
      };
    });
  },

  getEventsPage(world: WorldState, req: PageRequest) {
    const f = req.filters ?? {};
    const search = req.search?.trim().toLowerCase() ?? '';
    const filtered = world.events
      .filter((e) => {
        if (f.category && f.category !== 'all' && e.category !== f.category) return false;
        if (search && !e.title.toLowerCase().includes(search) && !e.detail.toLowerCase().includes(search)) {
          return false;
        }
        return true;
      })
      .reverse();
    return paginate(filtered, req, world.week);
  },

  getInsightsView(world: WorldState): InsightsView {
    const balByOrg = new Map<number, Money>();
    let total = 0;
    for (const c of world.claims) {
      if (c.status === 'SETTLED' || c.balance <= 0) continue;
      balByOrg.set(c.creditorOrgId, (balByOrg.get(c.creditorOrgId) ?? 0) + c.balance);
      total += c.balance;
    }
    const creditorShares = Array.from(balByOrg.entries())
      .map(([orgId, balance]) => ({
        org: orgBadge(world, orgId),
        balance,
        sharePct: total > 0 ? Number(((balance / total) * 100).toFixed(1)) : 0,
        harshness: world.orgs[orgId]?.policy.harshness ?? 90,
      }))
      .sort((a, b) => b.balance - a.balance);

    return {
      current: world.metrics,
      history: world.metricsHistory,
      creditorShares,
    };
  },

  globalSearch(world: WorldState, query: string): GlobalSearchResult {
    const q = query.trim().toLowerCase();
    if (!q) return { people: [], orgs: [], claims: [], auctions: [] };

    const people: GlobalSearchResult['people'] = [];
    for (let pid = 0; pid < world.peopleHot.count && people.length < 8; pid++) {
      const name = world.peopleCold[pid]?.displayName ?? '';
      if (name.toLowerCase().includes(q) || `#${pid}` === q) {
        people.push({
          id: pid,
          name,
          sub: `${ageYears(world.peopleHot.birthWeek[pid], world.week)}y · ${world.districts[world.peopleHot.districtId[pid]]?.name}`,
        });
      }
    }

    const orgs = world.orgs
      .filter((o) => o.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((o) => ({ id: o.id, name: o.name, sub: `${o.kind} · ${o.sector}` }));

    const claims: GlobalSearchResult['claims'] = [];
    for (const c of world.claims) {
      if (claims.length >= 6) break;
      const debtorName =
        c.debtorKind === 'person' ? world.peopleCold[c.debtorId]?.displayName ?? '' : world.orgs[c.debtorId]?.name ?? '';
      if (`#${c.id}` === q || debtorName.toLowerCase().includes(q)) {
        claims.push({
          id: c.id,
          name: `Claim #${c.id} · ${debtorName}`,
          sub: `${Math.round(c.balance / 100).toLocaleString()} CR · ${c.status}`,
        });
      }
    }

    const auctions = world.debtListings
      .filter((l) => l.status === 'OPEN' && (`#${l.id}` === q || world.orgs[l.sellerOrgId]?.name.toLowerCase().includes(q)))
      .slice(0, 5)
      .map((l) => ({
        id: l.id,
        name: `Auction #${l.id}`,
        sub: `${world.orgs[l.sellerOrgId]?.name} · ${l.claimIds.length} claim(s)`,
      }));

    return { people, orgs, claims, auctions };
  },
};
