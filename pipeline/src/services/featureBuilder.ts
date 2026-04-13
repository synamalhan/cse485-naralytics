export type RelationshipKey =
  | 'Parent'
  | 'Child'
  | 'Sibling'
  | 'In Law'
  | 'Extended'
  | 'Employee'
  | 'Boss'
  | 'Colleague'
  | 'Customer'
  | 'Partner'
  | 'Romantic Interest'
  | 'Ex'
  | 'Friend'
  | 'Acquaintance'
  | 'Ally'
  | 'Rival'
  | 'Society';

/** Same order as relationshipKey in finalNarrative.js and MomentPlot.js (app). */
const RELATIONSHIP_KEYS: RelationshipKey[] = [
  'Parent',
  'Child',
  'Sibling',
  'In Law',
  'Extended',
  'Employee',
  'Boss',
  'Colleague',
  'Customer',
  'Partner',
  'Romantic Interest',
  'Ex',
  'Friend',
  'Acquaintance',
  'Ally',
  'Rival',
  'Society',
];

export function buildTraitsVectorFromIds(selectedIds: string[]): number[] {
  const traits = Array.from({ length: 31 }, () => 0);

  selectedIds.forEach(id => {
    const index = Number.parseInt(id, 10);
    if (Number.isFinite(index) && index >= 0 && index < traits.length) {
      traits[index] = 1;
    }
  });

  return traits;
}

export function buildNarrativeBinaryGrid(narrativeGrid: any[][]): number[] {
  if (!Array.isArray(narrativeGrid)) {
    return [];
  }

  return narrativeGrid
    .map(inner =>
      Array.isArray(inner)
        ? inner.map(item => (item !== 0 ? 1 : 0))
        : [],
    )
    .flat(1);
}

export function encodeAge(age: number): number[] {
  const a = Number(age);
  const buckets = [0, 0, 0];

  if (!Number.isFinite(a)) {
    return buckets;
  }

  if (a <= 20) {
    buckets[0] = 1;
  } else if (a > 20 && a <= 30) {
    buckets[1] = 1;
  } else if (a > 30) {
    buckets[2] = 1;
  }

  return buckets;
}

export function encodeGender(gender: string): number[] {
  const g = (gender || '').toLowerCase();
  const buckets = [0, 0, 0];

  if (g === 'male') {
    buckets[0] = 1;
  } else if (g === 'female') {
    buckets[1] = 1;
  } else if (g) {
    buckets[2] = 1;
  }

  return buckets;
}

export function encodeRelationship(relationship: string): number[] {
  const rel = relationship as RelationshipKey;
  return RELATIONSHIP_KEYS.map(key => Number(key === rel));
}

export interface FullFeatureVectorInput {
  age: number;
  gender: string;
  relationship: string;
  emotions: number[];
  traits: number[];
  narrativeGrid: number[][];
}

export function buildFullFeatureVector(input: FullFeatureVectorInput): number[] {
  const ageArray = encodeAge(input.age);
  const genderArray = encodeGender(input.gender);
  const relationshipArray = encodeRelationship(input.relationship);

  const emotionsArray = Array.isArray(input.emotions)
    ? input.emotions.map(v => Number(v) || 0)
    : [];

  const traitsArray = Array.isArray(input.traits)
    ? input.traits.map(v => (v ? 1 : 0)).slice(0, 31)
    : [];

  const narrativeBinary = buildNarrativeBinaryGrid(input.narrativeGrid);

  /** Order matches app: ageArray, genderArray, relationshipArray, emotions, trait, data.flat(1). */
  const mData: number[] = [
    ...ageArray,
    ...genderArray,
    ...relationshipArray,
    ...emotionsArray,
    ...traitsArray,
    ...narrativeBinary,
  ];

  return mData.map(v => (Number.isFinite(v) ? v : 0));
}

/** Exact segment lengths used when building the vector sent to the classifier (matches app: finalNarrative.js / MomentPlot.js). */
export const CLASSIFIER_VECTOR_LAYOUT = {
  age: 3,
  gender: 3,
  relationship: 17,
  emotions: 10,
  traits: 31,
  /** 97 for Clarity in the Moment (clarInTheMom_BehavMastFeatList); 137 for Clarity in the Future. */
  narrativeGrid: 97,
} as const;

const PLACEHOLDER = 'X';

export type ClassifierVectorSlot = number | typeof PLACEHOLDER;

/**
 * Builds the full feature vector in the exact order and structure used right before
 * passing to the classifier in the app. Only the 31 trait slots are filled; all
 * other slots are "X" to indicate they are variable (from other flows).
 */
function fillPlaceholders(length: number): ClassifierVectorSlot[] {
  const arr: ClassifierVectorSlot[] = [];
  for (let i = 0; i < length; i += 1) arr.push(PLACEHOLDER);
  return arr;
}

export function buildClassifierVectorWithPlaceholders(traits: number[]): ClassifierVectorSlot[] {
  const ageSlots = fillPlaceholders(CLASSIFIER_VECTOR_LAYOUT.age);
  const genderSlots = fillPlaceholders(CLASSIFIER_VECTOR_LAYOUT.gender);
  const relationshipSlots = fillPlaceholders(CLASSIFIER_VECTOR_LAYOUT.relationship);
  const emotionsSlots = fillPlaceholders(CLASSIFIER_VECTOR_LAYOUT.emotions);
  const rawTraits = Array.isArray(traits) ? traits.map(v => (v ? 1 : 0)).slice(0, CLASSIFIER_VECTOR_LAYOUT.traits) : [];
  const traitsSlots: number[] = [...rawTraits];
  while (traitsSlots.length < CLASSIFIER_VECTOR_LAYOUT.traits) traitsSlots.push(0);
  const narrativeSlots = fillPlaceholders(CLASSIFIER_VECTOR_LAYOUT.narrativeGrid);

  return [
    ...ageSlots,
    ...genderSlots,
    ...relationshipSlots,
    ...emotionsSlots,
    ...traitsSlots,
    ...narrativeSlots,
  ];
}

