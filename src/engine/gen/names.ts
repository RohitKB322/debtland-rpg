import type { SeededRNG } from '../core/rng.ts';
import type { PersonNameParts } from '../domain/person.ts';

interface CulturePool {
  male: readonly string[];
  female: readonly string[];
  surnames: readonly string[];
}

const CULTURES: readonly CulturePool[] = [
  {
    male: [
      'Daniel', 'Marcus', 'Thomas', 'Arthur', 'Julian', 'Victor', 'Owen', 'Caleb',
      'Nathan', 'Graham', 'Peter', 'Simon', 'Edward', 'Samuel', 'Henry', 'Walter',
      'Lucas', 'Rowan', 'Isaac', 'Miles', 'Felix', 'Elliott', 'David', 'Liam',
    ],
    female: [
      'Clara', 'Hannah', 'Elena', 'Miriam', 'Nora', 'Rachel', 'Sarah', 'Laura',
      'Grace', 'Alice', 'Evelyn', 'Beatrice', 'Tessa', 'Ruth', 'Iris', 'Naomi',
      'Chloe', 'Lydia', 'Martha', 'Sylvia', 'Julia', 'Audrey', 'Claire', 'Maya',
    ],
    surnames: [
      'Mercer', 'Vance', 'Harlow', 'Keller', 'Bates', 'Thorne', 'Cross', 'Whitaker',
      'Ashford', 'Hale', 'foster', 'Bennett', 'Brooks', 'Hayes', 'shaw', 'Cole',
      'Sterling', 'Walsh', 'Marsh', 'Fletcher', 'Rowe', 'Porter', 'Grant', 'Lane',
    ].map((s) => s.charAt(0).toUpperCase() + s.slice(1)),
  },
  {
    male: [
      'Mateo', 'Carlos', 'Rafael', 'Diego', 'Javier', 'Tomas', 'Lucian', 'Marco',
      'Adrian', 'Emilio', 'Hugo', 'Andres', 'Gabriel', 'Bruno', 'Dante', 'Roman',
      'Lorenzo', 'Fabian', 'Sergio', 'Oscar', 'Victor', 'Leo', 'Alvaro', 'Ivan',
    ],
    female: [
      'Lucia', 'Sofia', 'Carmen', 'Valeria', 'Camila', 'Elena', 'Isabel', 'Marta',
      'Beatriz', 'Rosa', 'Clara', 'Nadia', 'Marina', 'Paula', 'Ines', 'Teresa',
      'Alma', 'Silvia', 'Celia', 'Alicia', 'Adriana', 'Diana', 'Laura', 'Veronica',
    ],
    surnames: [
      'Morales', 'Reyes', 'Navarro', 'Vega', 'Castillo', 'Mendez', 'Salazar', 'Cruz',
      'Delgado', 'Serrano', 'Ortega', 'Molina', 'Conti', 'Moretti', 'Ferrara', 'Rizzo',
      'Silva', 'Costa', 'Ramos', 'Almeida', 'Cardoso', 'Pereira', 'Guerra', 'Campos',
    ],
  },
  {
    male: [
      'Kenji', 'Haruto', 'Ren', 'Minho', 'Jun', 'Wei', 'Hao', 'Arjun',
      'Rohan', 'Dev', 'Kiran', 'Tariq', 'Zaid', 'Omar', 'Samir', 'Nikhil',
      'Soren', 'Kael', 'Taro', 'Jiro', 'Yusuf', 'Aarav', 'Vikram', 'Amir',
    ],
    female: [
      'Mei', 'Yuna', 'Hana', 'Sora', 'Lin', 'Priya', 'Ananya', 'Kavya',
      'Amina', 'Layla', 'Nadia', 'Zara', 'Yasmin', 'Rina', 'Aiko', 'Sakura',
      'Diya', 'Mira', 'Sana', 'Tara', 'Noor', 'Farah', 'Jia', 'Lina',
    ],
    surnames: [
      'Tanaka', 'Sato', 'Nakamura', 'Chen', 'Wang', 'Zhang', 'Kim', 'Park',
      'Patel', 'Sharma', 'Mehta', 'Rao', 'Nair', 'Kulkarni', 'Haddad', 'Mansour',
      'Farouk', 'Nasser', 'Rahman', 'Ito', 'Watanabe', 'Lin', 'Cho', 'Singh',
    ],
  },
  {
    male: [
      'Aleksander', 'Marek', 'Piotr', 'Tomasz', 'Lukas', 'Nikolai', 'Dmitri', 'Pavel',
      'Sander', 'Henrik', 'Jonas', 'Mikkel', 'Kasper', 'Anton', 'Boris', 'Viktor',
      'Filip', 'Jakub', 'Stellan', 'Erik', 'Lars', 'Rasmus', 'Oskar', 'Kamil',
    ],
    female: [
      'Anya', 'Klara', 'Katrin', 'Maja', 'Freja', 'Astrid', 'Ingrid', 'Helena',
      'Sofia', 'Nadia', 'Olga', 'Vera', 'Elena', 'Greta', 'Linnea', 'Sigrid',
      'Zofia', 'Ewa', 'Milena', 'Daria', 'Hanna', 'Alina', 'Kirsten', 'Sonia',
    ],
    surnames: [
      'Kowalski', 'Nowak', 'Wisniewski', 'Volkov', 'Petrov', 'Sokolov', 'Novak', 'Horak',
      'Lindqvist', 'Bergstrom', 'Holm', 'Nystrom', 'Hansen', 'Nielsen', 'Jensen', 'Solberg',
      'Richter', 'Weber', 'Hoffmann', 'Zimmer', 'Vogel', 'Kramer', 'Bauer', 'Brandt',
    ],
  },
];

export const FORMER_OCCUPATIONS = [
  'Accountant',
  'Software Technician',
  'Logistics Coordinator',
  'CNC Machinist',
  'Nurse Practitioner',
  'Civil Drafter',
  'Warehouse Supervisor',
  'Delivery Driver',
  'Grid Technician',
  'Baker',
  'Farm Hand',
  'Retail Clerk',
  'Paralegal',
  'Mechanic',
  'Data Analyst',
  'Mill Operator',
  'Bookkeeper',
  'Electrician',
  'Teacher',
  'Security Guard',
] as const;

export const TRAIT_POOL = [
  'Pragmatic',
  'Resilient',
  'Cautious',
  'Methodical',
  'Restless',
  'Protective',
  'Skeptical',
  'Ambitious',
  'Loyal',
  'Organizing',
  'Frugal',
  'Stubborn',
] as const;

export const GOAL_POOL = [
  'Reduce principal balance',
  'Keep family together',
  'Earn transfer to lighter work',
  'Build emergency savings',
  'Join a mutual-aid group',
  'Acquire skills for higher wage',
  'Protect children from debt',
] as const;

export function pickNameParts(rng: SeededRNG, culture?: number, fixedLast?: number, sex?: 'M' | 'F'): PersonNameParts {
  const cIdx = culture !== undefined ? culture : rng.int(0, CULTURES.length - 1);
  const pool = CULTURES[cIdx];
  const chosenSex: 'M' | 'F' = sex ?? (rng.bool(0.5) ? 'M' : 'F');
  const firstPool = chosenSex === 'M' ? pool.male : pool.female;
  const first = rng.int(0, firstPool.length - 1);
  const last = fixedLast !== undefined ? fixedLast : rng.int(0, pool.surnames.length - 1);
  return { culture: cIdx, first, last, sex: chosenSex };
}

export function renderName(parts: PersonNameParts): string {
  const pool = CULTURES[parts.culture] ?? CULTURES[0];
  const firstPool = parts.sex === 'M' ? pool.male : pool.female;
  const firstName = firstPool[parts.first % firstPool.length];
  const lastName = pool.surnames[parts.last % pool.surnames.length];
  return `${firstName} ${lastName}`;
}
