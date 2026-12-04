import type { Intent } from '../core/intents.ts';
import { clamp, cr } from '../core/money.ts';
import type { SeededRNG } from '../core/rng.ts';
import { PersonFlags } from '../domain/enums.ts';
import type { CommunityOrg, Org, WorldState } from '../domain/types.ts';
import { computeMetricsSnapshot } from '../gen/worldGenerator.ts';
import {
  CentralRegistry,
  recomputeControllingCreditor,
  removeFromMapArray,
} from '../registry/centralRegistry.ts';
import { valueClaim } from '../valuation/claimValuation.ts';
import { computePersonCreditGrade } from '../valuation/creditGrade.ts';
import {
  movePersonToOrgDept,
  pushPersonEvent,
  pushWorldEvent,
} from './helpers.ts';

/**
 * Phases 9..16:
 * - Person decisions (stress/efficiency/reliability/organizing loop, family support, community contrib)
 * - Org decisions (reassign idle debtors, distressed listings, sealed auction bids)
 * - Seeded Intent resolution
 * - Debt market clearing (atomic transfer + employment authority transfer)
 * - Share market expiry
 * - Community organization formation, registration & governance loop
 * - World events & Metrics
 */
export function runDecisionsMarketsAndMetrics(world: WorldState, rng: SeededRNG): void {
  const hot = world.peopleHot;
  const intents: Intent[] = [];

  // ── PHASE 9: PERSON DECISIONS (O(N)) ────────────────────────────────────
  const organizingClusters = new Map<string, number[]>();

  for (let pid = 0; pid < hot.count; pid++) {
    if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
    if ((hot.flags[pid] & PersonFlags.MINOR) !== 0) continue;

    const credId = hot.creditorId[pid];
    const credOrg = credId >= 0 ? world.orgs[credId] : undefined;
    const hh = world.households[hot.householdId[pid]];

    const harshness = credOrg ? credOrg.policy.harshness / 255 : 0.1;
    const freedomNorm = hot.freedom[pid] / 255;
    const unmetPenalty = hh && hh.lastUnmetEssentials > 0 ? 6 : -2;
    const unemployedPenalty = hot.workplaceId[pid] < 0 ? 5 : -1;

    const targetStress = clamp(
      Math.round(
        40 +
          harshness * 110 +
          (1 - freedomNorm) * 50 +
          (unmetPenalty > 0 ? 35 : 0) +
          (unemployedPenalty > 0 ? 30 : 0)
      ),
      15,
      250
    );
    const curStress = hot.stress[pid];
    hot.stress[pid] = clamp(
      Math.round(curStress + (targetStress - curStress) * 0.18 + rng.int(-2, 2)),
      5,
      255
    );

    if (credOrg) {
      const trustDelta = harshness > 0.55 ? -2 : harshness < 0.3 ? 1 : 0;
      hot.trust[pid] = clamp(hot.trust[pid] + trustDelta, 10, 255);
      hot.loyalty[pid] = clamp(hot.loyalty[pid] + (freedomNorm > 0.55 ? 1 : -1), 10, 255);
    }

    const stressNorm = hot.stress[pid] / 255;
    if (stressNorm > 0.65) {
      hot.efficiency[pid] = clamp(hot.efficiency[pid] - 1, 50, 255);
      hot.reliability[pid] = clamp(hot.reliability[pid] - 1, 45, 255);
      hot.organizing[pid] = clamp(hot.organizing[pid] + 2, 0, 255);
    } else if (stressNorm < 0.35) {
      hot.efficiency[pid] = clamp(hot.efficiency[pid] + 1, 50, 255);
      hot.reliability[pid] = clamp(hot.reliability[pid] + 1, 45, 255);
    }
    hot.satisfaction[pid] = clamp(Math.round(220 - hot.stress[pid] * 0.7), 10, 250);

    const staggered = (pid + world.week) % 4 === 0;
    if (staggered) {
      if (hot.communityId[pid] < 0 && hot.organizing[pid] > 155) {
        const localComm = world.communities.find(
          (c) =>
            (c.status === 'FORMING' || c.status === 'REGISTERED' || c.status === 'ACTIVE') &&
            world.orgs[c.orgId]?.districtId === hot.districtId[pid] &&
            c.memberIds.length < 48
        );
        if (localComm && rng.bool(0.32)) {
          intents.push({
            kind: 'JOIN_COMMUNITY',
            priority: 3,
            personId: pid,
            communityOrgId: localComm.orgId,
          });
        } else if (credId >= 0) {
          const key = `${credId}:${hot.districtId[pid]}`;
          let arr = organizingClusters.get(key);
          if (!arr) {
            arr = [];
            organizingClusters.set(key, arr);
          }
          arr.push(pid);
        }
      }

      if (hot.communityId[pid] >= 0 && hot.savings[pid] > cr(900)) {
        const contrib = cr(rng.int(40, 140));
        if (hot.savings[pid] > contrib + cr(500)) {
          intents.push({
            kind: 'COMMUNITY_CONTRIB',
            priority: 3,
            personId: pid,
            communityOrgId: hot.communityId[pid],
            amount: contrib,
          });
        }
      }

      if (hot.savings[pid] > cr(1600) && hot.spouseId[pid] >= 0) {
        const sp = hot.spouseId[pid];
        if (
          (hot.flags[sp] & PersonFlags.ALIVE) !== 0 &&
          hot.wallet[sp] < cr(120) &&
          hot.creditorId[sp] !== hot.creditorId[pid]
        ) {
          intents.push({
            kind: 'FAMILY_SUPPORT',
            priority: 2,
            fromPersonId: pid,
            toPersonId: sp,
            amount: cr(180),
          });
        }
      }

      if (
        credOrg &&
        credOrg.policy.allowRequests &&
        hot.freedom[pid] > 120 &&
        hot.savings[pid] > cr(3200) &&
        hot.totalDebt[pid] > 0
      ) {
        const claims = world.claimsByDebtor.get(pid) ?? [];
        const targetClaimId = claims.find((cid) => world.claims[cid]?.status !== 'SETTLED');
        if (targetClaimId !== undefined) {
          intents.push({
            kind: 'VOLUNTARY_DEBT_PAY',
            priority: 4,
            personId: pid,
            claimId: targetClaimId,
            amount: cr(250),
          });
        }
      }
    }
  }

  // ── PHASE 10: ORGANIZATION DECISIONS ────────────────────────────────────
  const openListings = world.debtListings.filter((l) => l.status === 'OPEN');

  for (const org of world.orgs) {
    if (!org.alive || org.isPlayerControlled) continue;

    if (org.departments.length > 0) {
      const heldClaims = world.claimsByCreditor.get(org.id) ?? [];
      let placedThisWeek = 0;
      for (let i = 0; i < heldClaims.length && placedThisWeek < 6; i++) {
        const cl = world.claims[heldClaims[i]];
        if (!cl || cl.debtorKind !== 'person' || cl.status === 'SETTLED') continue;
        const pid = cl.debtorId;
        if (
          (hot.flags[pid] & PersonFlags.ALIVE) !== 0 &&
          (hot.flags[pid] & PersonFlags.MINOR) === 0 &&
          hot.creditorId[pid] === org.id &&
          hot.workplaceId[pid] < 0
        ) {
          const openDept = org.departments.find((d) => d.headcount < d.capacity);
          if (openDept) {
            intents.push({
              kind: 'REASSIGN',
              priority: 1,
              creditorOrgId: org.id,
              personId: pid,
              workplaceOrgId: org.id,
              departmentId: openDept.id,
              allocationBp: org.policy.defaultAllocationBp,
              freedomLevel: org.policy.defaultFreedom,
            });
            placedThisWeek++;
          }
        }
      }
    }

    if (world.week % 2 === 0 && (org.kind === 'financial' || org.kind === 'business')) {
      const cash = world.accounts[org.accountId].balance;
      const isDistressed = cash < org.liquidityTarget * 0.65;
      const maxNewListings = isDistressed ? 2 : openListings.length < 10 ? 1 : 0;

      if (maxNewListings > 0) {
        const held = world.claimsByCreditor.get(org.id) ?? [];
        for (let attempt = 0; attempt < 6 && openListings.length < 18; attempt++) {
          if (held.length === 0) break;
          const cid = held[rng.int(0, held.length - 1)];
          const cl = world.claims[cid];
          if (
            !cl ||
            cl.status === 'SETTLED' ||
            cl.listingId !== undefined ||
            world.week - cl.lastTransferWeek < world.config.coolOffWeeks
          ) {
            continue;
          }
          const est = valueClaim(cl, world, org);
          const reserve = Math.round(est * (isDistressed ? 0.68 : 0.86));
          const lid = world.nextListingId++;
          cl.listingId = lid;
          const listing = {
            id: lid,
            sellerOrgId: org.id,
            claimIds: [cid],
            mode: 'AUCTION' as const,
            reserve,
            startWeek: world.week,
            durationWeeks: isDistressed ? 1 : rng.int(1, 3),
            urgency: isDistressed ? 0.9 : 0.3,
            status: 'OPEN' as const,
          };
          world.debtListings.push(listing);
          openListings.push(listing);
          break;
        }
      }
    }

    if (CentralRegistry.canOrgBuyDebt(world, org.id)) {
      const cash = world.accounts[org.accountId].balance;
      const spendable = cash - org.liquidityTarget;
      if (spendable > cr(5_000)) {
        for (const listing of openListings) {
          if (listing.sellerOrgId === org.id) continue;
          const alreadyBid = world.bids.some(
            (b) => b.listingId === listing.id && b.bidderOrgId === org.id
          );
          if (alreadyBid) continue;
          if (!rng.bool(0.35 + org.riskAppetite * 0.35)) continue;

          let totalEst = 0;
          for (const cid of listing.claimIds) {
            const cl = world.claims[cid];
            if (cl) totalEst += valueClaim(cl, world, org);
          }

          const noise = 1 + (1 - org.infoQuality) * rng.float(-0.14, 0.14);
          let memberBonus = 1.0;
          if (org.kind === 'community') {
            const comm = world.communities.find((c) => c.orgId === org.id);
            if (
              comm &&
              listing.claimIds.some((cid) => comm.memberIds.includes(world.claims[cid]?.debtorId ?? -1))
            ) {
              memberBonus = 1.15;
            }
          }

          const margin = 0.04 + (1 - org.riskAppetite) * 0.1;
          const bidAmt = Math.min(
            Math.round(totalEst * noise * memberBonus * (1 - margin)),
            Math.round(spendable * 0.55)
          );

          if (bidAmt >= listing.reserve && bidAmt > 0) {
            intents.push({
              kind: 'PLACE_DEBT_BID',
              priority: 5,
              bidderOrgId: org.id,
              listingId: listing.id,
              amount: bidAmt,
            });
          }
        }
      }
    }
  }

  // ── PHASE 11: INTENT RESOLUTION (SEEDED ORDER) ──────────────────────────
  rng.shuffleInPlace(intents);
  intents.sort((a, b) => a.priority - b.priority);

  for (const intent of intents) {
    switch (intent.kind) {
      case 'REASSIGN': {
        if (hot.creditorId[intent.personId] !== intent.creditorOrgId) break;
        const targetOrg = world.orgs[intent.workplaceOrgId];
        if (!targetOrg) break;
        if (movePersonToOrgDept(world, intent.personId, targetOrg, intent.departmentId)) {
          const assign = world.assignments.get(intent.personId);
          if (assign) {
            assign.allocationBp = clamp(intent.allocationBp, 0, world.config.maxAllocationBp);
            assign.freedomLevel = clamp(intent.freedomLevel, 0, 255);
            hot.freedom[intent.personId] = assign.freedomLevel;
          }
        }
        break;
      }
      case 'FAMILY_SUPPORT': {
        const fromAcc = hot.savingsAccountId[intent.fromPersonId];
        const toAcc = hot.walletAccountId[intent.toPersonId];
        CentralRegistry.transfer(
          world,
          fromAcc,
          toAcc,
          intent.amount,
          'FAMILY_SUPPORT',
          intent.toPersonId,
          'Spouse support transfer'
        );
        break;
      }
      case 'JOIN_COMMUNITY': {
        if (hot.communityId[intent.personId] >= 0) break;
        const comm = world.communities.find((c) => c.orgId === intent.communityOrgId);
        if (!comm || comm.status === 'COLLAPSED') break;
        if (!comm.memberIds.includes(intent.personId)) {
          comm.memberIds.push(intent.personId);
          hot.communityId[intent.personId] = comm.orgId;
          pushPersonEvent(
            world,
            intent.personId,
            'community',
            'Joined Community',
            `Joined ${comm.name}.`,
            comm.orgId
          );
        }
        break;
      }
      case 'COMMUNITY_CONTRIB': {
        const comm = world.communities.find((c) => c.orgId === intent.communityOrgId);
        if (!comm || comm.status === 'COLLAPSED') break;
        const res = CentralRegistry.transfer(
          world,
          hot.savingsAccountId[intent.personId],
          comm.fundAccountId,
          intent.amount,
          'COMMUNITY_CONTRIB',
          comm.orgId,
          `Member contribution to ${comm.name}`
        );
        if (res.ok) {
          comm.contributions[intent.personId] =
            (comm.contributions[intent.personId] ?? 0) + intent.amount;
        }
        break;
      }
      case 'VOLUNTARY_DEBT_PAY': {
        const claim = world.claims[intent.claimId];
        if (!claim || claim.status === 'SETTLED' || claim.balance <= 0) break;
        const credOrg = world.orgs[claim.creditorOrgId];
        if (!credOrg) break;
        const pay = Math.min(intent.amount, claim.balance, hot.savings[intent.personId]);
        if (pay > 0) {
          const res = CentralRegistry.transfer(
            world,
            hot.savingsAccountId[intent.personId],
            credOrg.accountId,
            pay,
            'DEBT_PAYMENT',
            claim.id,
            'Voluntary extra repayment'
          );
          if (res.ok) {
            claim.balance -= pay;
            claim.totalCollected += pay;
            if (claim.balance <= 0) {
              claim.balance = 0;
              claim.status = 'SETTLED';
              removeFromMapArray(world.claimsByCreditor, claim.creditorOrgId, claim.id);
            }
            recomputeControllingCreditor(world, intent.personId, false);
            computePersonCreditGrade(world, intent.personId);
          }
        }
        break;
      }
      case 'PLACE_DEBT_BID': {
        const listing = world.debtListings.find((l) => l.id === intent.listingId);
        if (!listing || listing.status !== 'OPEN') break;
        if (!CentralRegistry.canOrgBuyDebt(world, intent.bidderOrgId)) break;
        world.bids.push({
          id: world.nextBidId++,
          listingId: listing.id,
          bidderOrgId: intent.bidderOrgId,
          amount: intent.amount,
          weekPlaced: world.week,
        });
        break;
      }
    }
  }

  // ── PHASE 12: DEBT MARKET CLEARING ──────────────────────────────────────
  const gradeRatios: Record<'A' | 'B' | 'C' | 'D' | 'E', number[]> = {
    A: [],
    B: [],
    C: [],
    D: [],
    E: [],
  };

  for (const listing of world.debtListings) {
    if (listing.status !== 'OPEN') continue;
    const endWeek = listing.startWeek + listing.durationWeeks;
    if (world.week < endWeek) continue;

    const listingBids = world.bids
      .filter((b) => b.listingId === listing.id)
      .sort((a, b) => {
        if (b.amount !== a.amount) return b.amount - a.amount;
        if (a.weekPlaced !== b.weekPlaced) return a.weekPlaced - b.weekPlaced;
        return a.bidderOrgId - b.bidderOrgId;
      });

    let settled = false;
    for (const bid of listingBids) {
      if (bid.amount < listing.reserve) break;
      if (!CentralRegistry.canOrgBuyDebt(world, bid.bidderOrgId)) continue;
      const buyerOrg = world.orgs[bid.bidderOrgId];
      if (!buyerOrg || world.accounts[buyerOrg.accountId].balance < bid.amount) continue;

      const activeClaims = listing.claimIds
        .map((cid) => world.claims[cid])
        .filter((c) => c && c.status !== 'SETTLED');
      if (activeClaims.length === 0) break;

      const totalBal = activeClaims.reduce((s, c) => s + c.balance, 0);
      const totalFee = Math.round((bid.amount * world.config.marketFeeBp) / 10000);

      let allOk = true;
      for (let i = 0; i < activeClaims.length; i++) {
        const cl = activeClaims[i];
        const sharePrice =
          i === activeClaims.length - 1
            ? bid.amount -
              activeClaims
                .slice(0, -1)
                .reduce((s, x) => s + Math.round((bid.amount * x.balance) / Math.max(1, totalBal)), 0)
            : Math.round((bid.amount * cl.balance) / Math.max(1, totalBal));
        const shareFee = Math.round((totalFee * cl.balance) / Math.max(1, totalBal));
        const res = CentralRegistry.transferClaim(world, cl.id, bid.bidderOrgId, sharePrice, shareFee);
        if (!res.ok) {
          allOk = false;
          break;
        }
        if (cl.debtorKind === 'person') {
          const gIdx = hot.creditGrade[cl.debtorId];
          const gLetter = (['A', 'B', 'C', 'D', 'E'] as const)[clamp(gIdx, 0, 4)];
          gradeRatios[gLetter].push(Math.round((sharePrice / Math.max(1, cl.balance)) * 100));
          const pName = world.peopleCold[cl.debtorId]?.displayName ?? `Person #${cl.debtorId}`;
          pushPersonEvent(
            world,
            cl.debtorId,
            'debt',
            'Creditor Changed',
            `Claim #${cl.id} acquired by ${buyerOrg.name}. Employment authority transferred.`,
            buyerOrg.id
          );
          if (bid.bidderOrgId === world.playerOrgId || listing.sellerOrgId === world.playerOrgId) {
            pushWorldEvent(world, {
              category: 'markets',
              severity: 'notable',
              title: `Auction #${listing.id} Settled`,
              detail: `${buyerOrg.name} acquired ${pName}'s debt for ${Math.round(bid.amount / 100).toLocaleString('en-US')} CR.`,
              orgId: buyerOrg.id,
              personId: cl.debtorId,
              listingId: listing.id,
            });
          }
        }
      }

      if (allOk) {
        listing.status = 'SOLD';
        listing.winningOrgId = bid.bidderOrgId;
        listing.finalPrice = bid.amount;
        listing.resolvedWeek = world.week;
        settled = true;
        break;
      }
    }

    if (!settled) {
      listing.status = 'EXPIRED';
      listing.resolvedWeek = world.week;
      for (const cid of listing.claimIds) {
        const cl = world.claims[cid];
        if (cl && cl.listingId === listing.id) cl.listingId = undefined;
      }
    }
  }

  for (const g of ['A', 'B', 'C', 'D', 'E'] as const) {
    const arr = gradeRatios[g];
    if (arr.length > 0) {
      const avg = Math.round(arr.reduce((s, x) => s + x, 0) / arr.length);
      world.metrics.debtPriceIndexByGrade[g] = Math.round(
        world.metrics.debtPriceIndexByGrade[g] * 0.7 + avg * 0.3
      );
    }
  }

  // ── PHASE 13: SHARE MARKET EXPIRY ───────────────────────────────────────
  for (const sl of world.shareListings) {
    if (sl.status === 'OPEN' && world.week >= sl.startWeek + sl.durationWeeks) {
      sl.status = 'EXPIRED';
    }
  }

  // ── PHASE 14: COMMUNITY ORGANIZATIONS ───────────────────────────────────
  for (const [key, members] of organizingClusters.entries()) {
    if (members.length >= world.config.minCommunityMembers && world.communities.length < 12) {
      const [, distStr] = key.split(':');
      const distId = Number(distStr) || 0;
      const distName = world.districts[distId]?.name.split(' ')[0] ?? 'Ward';
      const newOrgId = world.orgs.length;
      const commName = `${distName} Solidarity Co-op #${world.communities.length + 1}`;
      const orgAcc = CentralRegistry.createAccount(world, 'org', newOrgId, `${commName} Cash`, 0);
      const fundAcc = CentralRegistry.createAccount(
        world,
        'community_fund',
        newOrgId,
        `${commName} Fund`,
        0
      );

      const commOrg: Org = {
        id: newOrgId,
        name: commName,
        kind: 'community',
        sector: 'retail',
        districtId: distId,
        foundedWeek: world.week,
        accountId: orgAcc.id,
        colorHue: (130 + world.communities.length * 37) % 360,
        isPlayerControlled: false,
        isPubliclyListed: false,
        hurdleRate: 0.08,
        riskAppetite: 0.45,
        liquidityTarget: cr(20_000),
        infoQuality: 0.7,
        departments: [
          {
            id: 0,
            name: 'Co-op Workshop',
            capacity: 45,
            headcount: 0,
            skillsWanted: 85,
            baseWage: cr(630),
            outputPerWorker: 28,
          },
        ],
        inventory: {},
        productiveAssetsValue: cr(25_000),
        policy: {
          defaultAllocationBp: 2800,
          defaultFreedom: 195,
          harshness: 45,
          allowRequests: true,
          maxAllocationBp: 6500,
        },
        canBuyDebt: false,
        equityValue: cr(25_000),
        lastRevenue: 0,
        lastExpenses: 0,
        lastProfit: 0,
        lastPayroll: 0,
        lastInputCost: 0,
        lastDebtService: 0,
        lastCollections: 0,
        alive: true,
        followedByPlayer: false,
        allies: [],
        rivals: [],
        history: {
          weeks: [world.week],
          cash: [0],
          equity: [cr(25_000)],
          profit: [0],
          workforce: [0],
          defaultRate: [0],
        },
        events: [],
      };
      world.orgs.push(commOrg);

      const chosen = members.slice(0, 24);
      const comm: CommunityOrg = {
        orgId: newOrgId,
        name: commName,
        status: 'FORMING',
        memberIds: chosen,
        fundAccountId: fundAcc.id,
        contributions: {},
        governance: { model: 'one-person-one-vote', leaderId: chosen[0] },
        trust: 180,
        disputes: 0,
        history: { weeks: [world.week], fund: [0], members: [chosen.length], trust: [180] },
      };
      for (const pid of chosen) {
        hot.communityId[pid] = newOrgId;
      }
      world.communities.push(comm);
      pushWorldEvent(world, {
        category: 'community',
        severity: 'notable',
        title: `New Community Forming: ${commName}`,
        detail: `${chosen.length} indebted residents organized in ${world.districts[distId]?.name}.`,
        communityId: newOrgId,
      });
    }
  }

  for (const comm of world.communities) {
    const org = world.orgs[comm.orgId];
    if (!org) continue;
    const fundAcc = world.accounts[comm.fundAccountId];
    const orgAcc = world.accounts[org.accountId];

    if (
      comm.status === 'FORMING' &&
      comm.memberIds.length >= world.config.minCommunityMembers &&
      fundAcc &&
      fundAcc.balance >= world.config.minCommunityFund
    ) {
      const regRes = CentralRegistry.registerCommunity(world, comm);
      if (regRes.ok) {
        const transferAmt = Math.min(fundAcc.balance, Math.round(fundAcc.balance * 0.75));
        if (transferAmt > 0) {
          CentralRegistry.transfer(
            world,
            comm.fundAccountId,
            org.accountId,
            transferAmt,
            'COMMUNITY_CONTRIB',
            org.id,
            'Capitalize registered community org'
          );
        }
        comm.status = 'ACTIVE';
        pushWorldEvent(world, {
          category: 'community',
          severity: 'notable',
          title: `${comm.name} Registered`,
          detail: `Reached ${comm.memberIds.length} members and minimum fund; now eligible to acquire debt.`,
          orgId: org.id,
          communityId: comm.orgId,
        });
      }
    }

    if (comm.status === 'REGISTERED' || comm.status === 'ACTIVE') {
      if (fundAcc && fundAcc.balance > cr(25_000)) {
        const sweep = fundAcc.balance - cr(25_000);
        CentralRegistry.transfer(
          world,
          comm.fundAccountId,
          org.accountId,
          sweep,
          'COMMUNITY_CONTRIB',
          org.id,
          'Fund sweep to operations'
        );
      }

      const heldCount = (world.claimsByCreditor.get(org.id) ?? []).length;
      if (heldCount > 0 && orgAcc.balance < org.liquidityTarget) {
        org.policy.harshness = clamp(org.policy.harshness + 4, 20, 210);
        org.policy.defaultAllocationBp = clamp(org.policy.defaultAllocationBp + 150, 2000, 6000);
        comm.disputes++;
        comm.trust = clamp(comm.trust - 3, 20, 255);
      } else if (heldCount > 0 && org.lastProfit > 0) {
        comm.trust = clamp(comm.trust + 1, 20, 255);
      }
    }

    if (world.week % 4 === 0) {
      const totalFund = (fundAcc?.balance ?? 0) + (orgAcc?.balance ?? 0);
      comm.history.weeks.push(world.week);
      comm.history.fund.push(totalFund);
      comm.history.members.push(comm.memberIds.length);
      comm.history.trust.push(comm.trust);
      if (comm.history.weeks.length > 52) {
        comm.history.weeks.shift();
        comm.history.fund.shift();
        comm.history.members.shift();
        comm.history.trust.shift();
      }
    }
  }

  // ── PHASE 15: WORLD EVENTS ──────────────────────────────────────────────
  if (world.week > 0 && world.week % 13 === 0) {
    const roll = rng.int(0, 3);
    if (roll === 0) {
      const dist = rng.pick(world.districts);
      dist.prices.fuel = Math.round(dist.prices.fuel * 1.18);
      dist.unrestLevel = clamp(dist.unrestLevel + 6, 0, 100);
      pushWorldEvent(world, {
        category: 'world',
        severity: 'notable',
        title: `Fuel Bottleneck in ${dist.name}`,
        detail: `Supply disruption lifted local fuel and transport prices by ~18%.`,
        districtId: dist.id,
      });
    } else if (roll === 1) {
      const dist = rng.pick(world.districts);
      dist.infrastructureLevel = clamp(dist.infrastructureLevel + 3, 20, 100);
      dist.unrestLevel = clamp(dist.unrestLevel - 4, 0, 100);
      pushWorldEvent(world, {
        category: 'world',
        severity: 'info',
        title: `Grid Upgrade in ${dist.name}`,
        detail: `Utility maintenance stabilized power and reduced local unrest.`,
        districtId: dist.id,
      });
    }
  }

  // ── PHASE 16: METRICS & HISTORIES ───────────────────────────────────────
  for (const org of world.orgs) {
    const held = world.claimsByCreditor.get(org.id) ?? [];
    let defCount = 0;
    for (let i = 0; i < held.length; i++) {
      if (world.claims[held[i]]?.status === 'DEFAULT') defCount++;
    }
    const defRate = held.length > 0 ? defCount / held.length : 0;

    if (world.week % 2 === 0) {
      org.history.weeks.push(world.week);
      org.history.cash.push(world.accounts[org.accountId].balance);
      org.history.equity.push(org.equityValue);
      org.history.profit.push(org.lastProfit);
      org.history.workforce.push((world.workersByOrg.get(org.id) ?? []).length);
      org.history.defaultRate.push(Number((defRate * 100).toFixed(1)));
      if (org.history.weeks.length > 104) {
        org.history.weeks.shift();
        org.history.cash.shift();
        org.history.equity.shift();
        org.history.profit.shift();
        org.history.workforce.shift();
        org.history.defaultRate.shift();
      }
    }
  }

  if (world.week % 4 === 0) {
    for (let pid = 0; pid < hot.count; pid++) {
      if ((hot.flags[pid] & PersonFlags.ALIVE) === 0) continue;
      const cold = world.peopleCold[pid];
      if (!cold) continue;
      cold.history.weeks.push(world.week);
      cold.history.wallet.push(hot.wallet[pid]);
      cold.history.totalDebt.push(hot.totalDebt[pid]);
      cold.history.income.push(hot.weeklyWage[pid]);
      cold.history.stress.push(hot.stress[pid]);
      if (cold.history.weeks.length > world.config.historyLength) {
        cold.history.weeks.shift();
        cold.history.wallet.shift();
        cold.history.totalDebt.shift();
        cold.history.income.shift();
        cold.history.stress.shift();
      }
    }
  }

  world.metrics = computeMetricsSnapshot(world);
  world.metricsHistory.push(world.metrics);
  if (world.metricsHistory.length > 260) world.metricsHistory.shift();
}
