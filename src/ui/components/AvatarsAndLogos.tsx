import type { CreditGradeLetter, OrgKind, Sector } from '../../engine/domain/enums.ts';
import { GRADE_COLORS } from './Primitives.tsx';

function hashNum(seed: number, salt = 0): number {
  let x = (seed ^ (salt * 2654435761)) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

const SKIN_TONES = ['#F7D5BA', '#E8B896', '#D49A73', '#B47952', '#8A5536', '#5F3824'] as const;
const HAIR_COLORS = ['#1E1B18', '#3B2820', '#5A3A28', '#8C4E2B', '#C99E5E', '#2B2B33'] as const;
const SENIOR_HAIR = ['#C8CFD8', '#9EA7B3', '#DFE4EA'] as const;
const SHIRT_COLORS = ['#334155', '#1E3A5F', '#3F4E4F', '#4A3B5C', '#2D4A43', '#523A34'] as const;

export function PersonAvatar({
  personId,
  sex = 'M',
  age = 30,
  alive = true,
  stress = 70,
  creditorHue,
  grade,
  size = 'md',
}: {
  personId: number;
  sex?: 'M' | 'F';
  age?: number;
  alive?: boolean;
  stress?: number;
  creditorHue?: number;
  grade?: CreditGradeLetter;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const h1 = hashNum(personId + 17, 1);
  const h2 = hashNum(personId + 17, 2);
  const h3 = hashNum(personId + 17, 3);

  const skin = SKIN_TONES[h1 % SKIN_TONES.length];
  const isSenior = age >= 58;
  const isChild = age < 15;
  const hair = isSenior
    ? SENIOR_HAIR[h2 % SENIOR_HAIR.length]
    : HAIR_COLORS[h2 % HAIR_COLORS.length];
  const shirt =
    creditorHue !== undefined
      ? `hsl(${creditorHue} 42% 32%)`
      : SHIRT_COLORS[h3 % SHIRT_COLORS.length];
  const hairStyle = (h1 >>> 4) % 5;
  const hasGlasses = !isChild && ((h2 >>> 6) % 5 === 0 || personId === 0);
  const hasBeard = sex === 'M' && age >= 22 && (h3 >>> 3) % 3 === 0;
  const isStressed = stress > 150;
  const isCalm = stress < 85;

  const pxSize =
    size === 'xs'
      ? 'w-7 h-7'
      : size === 'sm'
        ? 'w-9 h-9'
        : size === 'lg'
          ? 'w-16 h-16'
          : 'w-11 h-11';

  const bgHue = creditorHue ?? (h1 % 360);
  const ringColor = grade ? GRADE_COLORS[grade] : 'var(--border)';

  return (
    <div
      className={`relative shrink-0 rounded-full overflow-hidden border-2 ${pxSize} ${
        alive ? '' : 'grayscale opacity-60'
      }`}
      style={{
        borderColor: ringColor,
        background: `radial-gradient(circle at 30% 25%, hsl(${bgHue} 45% 26%), hsl(${bgHue} 30% 14%))`,
      }}
    >
      <svg viewBox="0 0 64 64" className="w-full h-full">
        {/* Back Hair for Female long styles */}
        {sex === 'F' && hairStyle <= 2 && (
          <path
            d={
              hairStyle === 0
                ? 'M14 28 C12 42, 14 55, 20 60 L44 60 C50 55, 52 42, 50 28 C48 13, 16 13, 14 28 Z'
                : hairStyle === 1
                  ? 'M15 27 C13 38, 16 47, 22 48 L42 48 C48 47, 51 38, 49 27 C47 13, 17 13, 15 27 Z'
                  : 'M20 12 A12 12 0 1 1 44 12 Z'
            }
            fill={hair}
          />
        )}

        {/* Shoulders / Attire */}
        <path
          d="M11 64 C12 50, 21 45, 32 45 C43 45, 52 50, 53 64 Z"
          fill={shirt}
        />
        {/* Shirt collar */}
        <path d="M26 45 L32 53 L38 45 Z" fill="#E2E8F0" fillOpacity="0.85" />

        {/* Neck */}
        <rect x="27" y="38" width="10" height="10" rx="4" fill={skin} />

        {/* Head */}
        <path
          d={
            sex === 'F' || isChild
              ? 'M19 26 C19 15, 45 15, 45 26 C45 37, 39 43, 32 43 C25 43, 19 37, 19 26 Z'
              : 'M18 25 C18 14, 46 14, 46 25 L45 35 C44 41, 38 44, 32 44 C26 44, 20 41, 19 35 Z'
          }
          fill={skin}
        />

        {/* Ears */}
        <circle cx="18.5" cy="29" r="2.6" fill={skin} />
        <circle cx="45.5" cy="29" r="2.6" fill={skin} />

        {/* Facial Hair (Adult Male) */}
        {hasBeard && (
          <path
            d="M19.5 32 C20 40, 25 44.5, 32 44.5 C39 44.5, 44 40, 44.5 32 C42 35, 38 36, 32 36 C26 36, 22 35, 19.5 32 Z"
            fill={hair}
            fillOpacity="0.88"
          />
        )}

        {/* Eyes */}
        <circle cx="26.5" cy="28" r="1.7" fill="#18181B" />
        <circle cx="37.5" cy="28" r="1.7" fill="#18181B" />
        <circle cx="27" cy="27.5" r="0.5" fill="#FFFFFF" />
        <circle cx="38" cy="27.5" r="0.5" fill="#FFFFFF" />

        {/* Brows */}
        <path
          d={
            isStressed
              ? 'M23 24 L29 25.5 M35 25.5 L41 24'
              : 'M23.5 24.5 Q26.5 23 29.5 24.5 M34.5 24.5 Q37.5 23 40.5 24.5'
          }
          stroke={hair}
          strokeWidth="1.5"
          strokeLinecap="round"
          fill="none"
        />

        {/* Mouth */}
        <path
          d={
            isStressed
              ? 'M28 38 Q32 35.5 36 38'
              : isCalm
                ? 'M28 36.5 Q32 39.5 36 36.5'
                : 'M28.5 37 L35.5 37'
          }
          stroke="#5C3A2E"
          strokeWidth="1.6"
          strokeLinecap="round"
          fill="none"
        />

        {/* Glasses */}
        {hasGlasses && (
          <g stroke="#CBD5E1" strokeWidth="1.3" fill="none">
            <rect x="22.5" y="25" width="8" height="6" rx="1.8" />
            <rect x="33.5" y="25" width="8" height="6" rx="1.8" />
            <line x1="30.5" y1="28" x2="33.5" y2="28" />
          </g>
        )}

        {/* Front Hair */}
        {sex === 'F' ? (
          <path
            d={
              hairStyle === 3
                ? 'M18 27 C18 13, 46 13, 46 27 C42 20, 28 19, 18 27 Z'
                : hairStyle === 4
                  ? 'M17 26 C18 12, 46 12, 47 26 C42 18, 35 22, 32 19 C28 22, 22 18, 17 26 Z'
                  : 'M18 26 C19 13, 45 13, 46 26 C41 19, 34 19, 31 22 C27 19, 22 20, 18 26 Z'
            }
            fill={hair}
          />
        ) : (
          <path
            d={
              hairStyle === 0
                ? 'M18 24 C18 12, 46 12, 46 24 C42 17, 25 16, 18 24 Z'
                : hairStyle === 1
                  ? 'M18 25 C17 14, 28 10, 36 12 C44 13, 47 18, 46 25 C42 18, 24 18, 18 25 Z'
                  : hairStyle === 2
                    ? 'M17 24 C17 11, 47 11, 47 24 C45 19, 40 18, 32 18 C24 18, 19 19, 17 24 Z'
                    : hairStyle === 3
                      ? 'M18 23 C20 13, 44 13, 46 23 C41 19, 23 19, 18 23 Z'
                      : 'M19 22 C20 14, 44 14, 45 22 C40 18, 24 18, 19 22 Z'
            }
            fill={hair}
          />
        )}
      </svg>
    </div>
  );
}

export function OrgLogo({
  orgId,
  name,
  kind,
  sector,
  hue,
  size = 'md',
}: {
  orgId: number;
  name: string;
  kind: OrgKind;
  sector?: Sector;
  hue: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}) {
  const pxSize =
    size === 'xs'
      ? 'w-6 h-6 rounded-md'
      : size === 'sm'
        ? 'w-8 h-8 rounded-lg'
        : size === 'lg'
          ? 'w-14 h-14 rounded-2xl'
          : 'w-10 h-10 rounded-xl';

  const gradId = `org-grad-${orgId}-${size}`;
  const initial = name.trim().charAt(0).toUpperCase() || 'O';

  const renderGlyph = () => {
    if (kind === 'community') {
      return (
        <g stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round">
          <circle cx="19" cy="21" r="6" />
          <circle cx="29" cy="21" r="6" />
          <path d="M13 34 C16 28, 32 28, 35 34" />
        </g>
      );
    }
    if (kind === 'financial' || sector === 'finance') {
      return (
        <g stroke="#fff" strokeWidth="2.3" fill="none" strokeLinejoin="round">
          <polygon points="24,10 37,24 24,38 11,24" />
          <polygon points="24,17 30,24 24,31 18,24" fill="#fff" fillOpacity="0.28" />
        </g>
      );
    }
    if (sector === 'food_processing' || sector === 'agriculture') {
      return (
        <g stroke="#fff" strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M24 37 L24 12" />
          <path d="M24 28 C18 27, 16 22, 16 18 C20 18, 23 22, 24 28 Z" fill="#fff" fillOpacity="0.25" />
          <path d="M24 23 C30 22, 32 17, 32 13 C28 13, 25 17, 24 23 Z" fill="#fff" fillOpacity="0.25" />
          <path d="M16 36 L32 36" />
        </g>
      );
    }
    if (sector === 'manufacturing') {
      return (
        <g stroke="#fff" strokeWidth="2.3" fill="none" strokeLinejoin="round">
          <polygon points="24,11 35,17.5 35,30.5 24,37 13,30.5 13,17.5" />
          <circle cx="24" cy="24" r="5" fill="#fff" fillOpacity="0.25" />
        </g>
      );
    }
    if (sector === 'utilities') {
      return (
        <g stroke="#fff" strokeWidth="2.2" fill="none" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="24" cy="24" r="13" strokeOpacity="0.55" />
          <polygon points="26,12 17,25 24,25 22,36 31,23 24,23" fill="#fff" />
        </g>
      );
    }
    if (sector === 'retail') {
      return (
        <g stroke="#fff" strokeWidth="2.3" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M13 19 L34 19 L30 14" />
          <path d="M35 29 L14 29 L18 34" />
        </g>
      );
    }
    return (
      <text
        x="24"
        y="30"
        textAnchor="middle"
        fontSize="18"
        fontWeight="800"
        fill="#FFFFFF"
      >
        {initial}
      </text>
    );
  };

  return (
    <div
      className={`shrink-0 overflow-hidden border border-white/15 shadow-sm flex items-center justify-center ${pxSize}`}
    >
      <svg viewBox="0 0 48 48" className="w-full h-full">
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={`hsl(${hue} 78% 48%)`} />
            <stop offset="100%" stopColor={`hsl(${(hue + 28) % 360} 74% 30%)`} />
          </linearGradient>
        </defs>
        <rect width="48" height="48" fill={`url(#${gradId})`} />
        {renderGlyph()}
      </svg>
    </div>
  );
}
