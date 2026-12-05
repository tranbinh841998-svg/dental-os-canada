import type { ToothCondition } from './types';

export interface ToothSpec {
  fdi: string;
  quadrant: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  arch: 'upper' | 'lower';
  side: 'right' | 'left';
  dentition: 'permanent' | 'primary';
  kind: 'molar' | 'premolar' | 'canine' | 'incisor';
  nameVi: string;
}

export const TOOTH_CONDITION_META: Record<
  ToothCondition,
  { label: string; fill: string; stroke: string; textClass: string; swatchClass: string }
> = {
  normal: {
    label: 'Healthy',
    fill: '#FFFFFF',
    stroke: '#94A3B8',
    textClass: 'text-slate-700 dark:text-slate-300',
    swatchClass: 'bg-white border border-slate-400',
  },
  caries: {
    label: 'Caries / Decay',
    fill: '#FEE2E2',
    stroke: '#DC2626',
    textClass: 'text-red-700 dark:text-red-300',
    swatchClass: 'bg-red-500',
  },
  missing: {
    label: 'Missing',
    fill: '#E2E8F0',
    stroke: '#64748B',
    textClass: 'text-slate-600 dark:text-slate-400',
    swatchClass: 'bg-slate-400',
  },
  filled: {
    label: 'Restored / Filled',
    fill: '#DBEAFE',
    stroke: '#2563EB',
    textClass: 'text-blue-700 dark:text-blue-300',
    swatchClass: 'bg-blue-500',
  },
  root_canal: {
    label: 'Endodontic / RCT',
    fill: '#EDE9FE',
    stroke: '#7C3AED',
    textClass: 'text-violet-700 dark:text-violet-300',
    swatchClass: 'bg-violet-500',
  },
  crown: {
    label: 'Crown',
    fill: '#FEF3C7',
    stroke: '#D97706',
    textClass: 'text-amber-700 dark:text-amber-300',
    swatchClass: 'bg-amber-500',
  },
  implant: {
    label: 'Implant',
    fill: '#CCFBF1',
    stroke: '#0D9488',
    textClass: 'text-teal-700 dark:text-teal-300',
    swatchClass: 'bg-teal-600',
  },
  monitor: {
    label: 'Watch / Monitor',
    fill: '#FFEDD5',
    stroke: '#EA580C',
    textClass: 'text-orange-700 dark:text-orange-300',
    swatchClass: 'bg-orange-500',
  },
};

const PERMANENT_NAMES: Record<number, { kind: ToothSpec['kind']; name: string }> = {
  1: { kind: 'incisor', name: 'Central Incisor' },
  2: { kind: 'incisor', name: 'Lateral Incisor' },
  3: { kind: 'canine', name: 'Canine' },
  4: { kind: 'premolar', name: 'First Premolar' },
  5: { kind: 'premolar', name: 'Second Premolar' },
  6: { kind: 'molar', name: 'First Molar' },
  7: { kind: 'molar', name: 'Second Molar' },
  8: { kind: 'molar', name: 'Third Molar (Wisdom)' },
};

const PRIMARY_NAMES: Record<number, { kind: ToothSpec['kind']; name: string }> = {
  1: { kind: 'incisor', name: 'Primary Central Incisor' },
  2: { kind: 'incisor', name: 'Primary Lateral Incisor' },
  3: { kind: 'canine', name: 'Primary Canine' },
  4: { kind: 'molar', name: 'Primary First Molar' },
  5: { kind: 'molar', name: 'Primary Second Molar' },
};

function buildQuadrant(
  quadrant: ToothSpec['quadrant'],
  positions: number[],
  dentition: 'permanent' | 'primary'
): ToothSpec[] {
  const arch: 'upper' | 'lower' = [1, 2, 5, 6].includes(quadrant) ? 'upper' : 'lower';
  const side: 'right' | 'left' = [1, 4, 5, 8].includes(quadrant) ? 'right' : 'left';
  const archLabel = arch === 'upper' ? 'Upper' : 'Lower';
  const sideLabel = side === 'right' ? 'Right' : 'Left';
  const table = dentition === 'permanent' ? PERMANENT_NAMES : PRIMARY_NAMES;

  return positions.map((pos) => {
    const info = table[pos];
    return {
      fdi: `${quadrant}${pos}`,
      quadrant,
      arch,
      side,
      dentition,
      kind: info.kind,
      nameVi: `${archLabel} ${sideLabel} ${info.name}`,
    };
  });
}

export const PERMANENT_UPPER_TEETH: ToothSpec[] = [
  ...buildQuadrant(1, [8, 7, 6, 5, 4, 3, 2, 1], 'permanent'),
  ...buildQuadrant(2, [1, 2, 3, 4, 5, 6, 7, 8], 'permanent'),
];

export const PERMANENT_LOWER_TEETH: ToothSpec[] = [
  ...buildQuadrant(4, [8, 7, 6, 5, 4, 3, 2, 1], 'permanent'),
  ...buildQuadrant(3, [1, 2, 3, 4, 5, 6, 7, 8], 'permanent'),
];

export const PRIMARY_UPPER_TEETH: ToothSpec[] = [
  ...buildQuadrant(5, [5, 4, 3, 2, 1], 'primary'),
  ...buildQuadrant(6, [1, 2, 3, 4, 5], 'primary'),
];

export const PRIMARY_LOWER_TEETH: ToothSpec[] = [
  ...buildQuadrant(8, [5, 4, 3, 2, 1], 'primary'),
  ...buildQuadrant(7, [1, 2, 3, 4, 5], 'primary'),
];

export const ALL_PERMANENT_TEETH: ToothSpec[] = [
  ...PERMANENT_UPPER_TEETH,
  ...PERMANENT_LOWER_TEETH,
];

export const ALL_PRIMARY_TEETH: ToothSpec[] = [
  ...PRIMARY_UPPER_TEETH,
  ...PRIMARY_LOWER_TEETH,
];

export function findToothSpec(fdi: string): ToothSpec | undefined {
  return [...ALL_PERMANENT_TEETH, ...ALL_PRIMARY_TEETH].find((t) => t.fdi === fdi);
}
