import type { Money } from '../core/money.ts';

export type Intent =
  | {
      kind: 'REASSIGN';
      priority: number;
      creditorOrgId: number;
      personId: number;
      workplaceOrgId: number;
      departmentId: number;
      allocationBp: number;
      freedomLevel: number;
    }
  | {
      kind: 'FAMILY_SUPPORT';
      priority: number;
      fromPersonId: number;
      toPersonId: number;
      amount: Money;
    }
  | {
      kind: 'COMMUNITY_CONTRIB';
      priority: number;
      personId: number;
      communityOrgId: number;
      amount: Money;
    }
  | {
      kind: 'JOIN_COMMUNITY';
      priority: number;
      personId: number;
      communityOrgId: number;
    }
  | {
      kind: 'VOLUNTARY_DEBT_PAY';
      priority: number;
      personId: number;
      claimId: number;
      amount: Money;
    }
  | {
      kind: 'PLACE_DEBT_BID';
      priority: number;
      bidderOrgId: number;
      listingId: number;
      amount: Money;
    };
