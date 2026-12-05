import React, { useMemo, useState } from 'react';
import {
  PERMANENT_LOWER_TEETH,
  PERMANENT_UPPER_TEETH,
  PRIMARY_LOWER_TEETH,
  PRIMARY_UPPER_TEETH,
  TOOTH_CONDITION_META,
  type ToothSpec,
} from '../../shared/dentalChart';
import type { DentalRecord, DentalService, ToothCondition } from '../../shared/types';
import { Button, Field, inputClassName } from '../ui/Primitives';

interface DentalChartProps {
  records: DentalRecord[];
  services: DentalService[];
  canEdit: boolean;
  onSaveTooth: (payload: {
    dentition: 'permanent' | 'primary';
    toothNumber: string;
    condition: ToothCondition;
    serviceId?: string;
    notes?: string;
  }) => Promise<void>;
}

function ToothGlyph({
  kind,
  fill,
  stroke,
  isMissing,
  isSelected,
  inverted = false,
}: {
  kind: ToothSpec['kind'];
  fill: string;
  stroke: string;
  isMissing: boolean;
  isSelected: boolean;
  inverted?: boolean;
}) {
  const pathByKind: Record<ToothSpec['kind'], string> = {
    molar: 'M6 10 C6 5 11 4 14 6 C17 4 22 5 22 10 L21 23 C20 28 17 28 16 24 L14 21 L12 24 C11 28 8 28 7 23 Z',
    premolar: 'M7 10 C7 5 11 4 14 6 C17 4 21 5 21 10 L19 24 C18 28 15 28 14 24 C13 28 10 28 9 24 Z',
    canine: 'M8 11 C8 6 11 4 14 3 C17 4 20 6 20 11 L17 26 C16 29 12 29 11 26 Z',
    incisor: 'M8 9 C8 5 11 4 14 4 C17 4 20 5 20 9 L19 25 C18 28 10 28 9 25 Z',
  };

  return (
    <svg
      viewBox="0 0 28 32"
      aria-hidden="true"
      className="mx-auto h-8 w-7 overflow-visible motion-safe:transition-transform motion-safe:group-hover:-translate-y-0.5"
    >
      <g transform={inverted ? 'rotate(180 14 16)' : undefined}>
        <path
          d={pathByKind[kind]}
          fill={fill}
          stroke={isSelected ? 'var(--color-primary-text)' : stroke}
          strokeWidth={isSelected ? 2.4 : 1.5}
        />
        {isMissing && (
          <g stroke="#64748B" strokeWidth="1.8" strokeLinecap="round">
            <line x1="7" y1="8" x2="21" y2="24" />
            <line x1="21" y1="8" x2="7" y2="24" />
          </g>
        )}
      </g>
    </svg>
  );
}

export default function DentalChart({
  records,
  services,
  canEdit,
  onSaveTooth,
}: DentalChartProps) {
  const [dentition, setDentition] = useState<'permanent' | 'primary'>('permanent');
  const [selectedTooth, setSelectedTooth] = useState<ToothSpec>(PERMANENT_UPPER_TEETH[2]); // 16 default
  const upperTeeth = dentition === 'permanent' ? PERMANENT_UPPER_TEETH : PRIMARY_UPPER_TEETH;
  const lowerTeeth = dentition === 'permanent' ? PERMANENT_LOWER_TEETH : PRIMARY_LOWER_TEETH;

  const recordMap = useMemo(() => {
    const map = new Map<string, DentalRecord>();
    for (const r of records) {
      if (r.dentition === dentition) {
        map.set(r.toothNumber, r);
      }
    }
    return map;
  }, [records, dentition]);

  const initialRecord = recordMap.get(selectedTooth.fdi);
  const [condition, setCondition] = useState<ToothCondition>(initialRecord?.condition || 'normal');
  const [serviceId, setServiceId] = useState(initialRecord?.serviceId || '');
  const [notes, setNotes] = useState(initialRecord?.notes || '');
  const [saving, setSaving] = useState(false);

  const handleSelectTooth = (tooth: ToothSpec) => {
    setSelectedTooth(tooth);
    const existing = recordMap.get(tooth.fdi);
    setCondition(existing?.condition || 'normal');
    setServiceId(existing?.serviceId || '');
    setNotes(existing?.notes || '');
  };

  const handleSwitchDentition = (next: 'permanent' | 'primary') => {
    setDentition(next);
    const defaultTooth = next === 'permanent' ? PERMANENT_UPPER_TEETH[2] : PRIMARY_UPPER_TEETH[1];
    setSelectedTooth(defaultTooth);
    const existing = records.find((r) => r.dentition === next && r.toothNumber === defaultTooth.fdi);
    setCondition(existing?.condition || 'normal');
    setServiceId(existing?.serviceId || '');
    setNotes(existing?.notes || '');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveTooth({
        dentition,
        toothNumber: selectedTooth.fdi,
        condition,
        serviceId: serviceId || undefined,
        notes,
      });
    } finally {
      setSaving(false);
    }
  };

  const renderTooth = (tooth: ToothSpec) => {
    const condition = recordMap.get(tooth.fdi)?.condition || 'normal';
    const meta = TOOTH_CONDITION_META[condition];
    const isSelected = selectedTooth.fdi === tooth.fdi;
    return (
      <button
        key={tooth.fdi}
        type="button"
        onClick={() => handleSelectTooth(tooth)}
        aria-label={`Tooth ${tooth.fdi} — ${tooth.nameVi} (${meta.label})`}
        aria-pressed={isSelected}
        className={`group flex min-w-10 cursor-pointer flex-col items-center rounded-xl border p-1.5
          transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${
          isSelected
            ? 'border-brand bg-brand-tint text-brand-ink shadow-sm'
            : 'border-transparent text-slate-600 hover:border-brand-border hover:bg-panel dark:text-slate-300'
        }`}
      >
        <ToothGlyph
          kind={tooth.kind}
          fill={meta.fill}
          stroke={meta.stroke}
          isMissing={condition === 'missing'}
          isSelected={isSelected}
          inverted={tooth.arch === 'upper'}
        />
        <span className="mt-1 text-[11px] font-semibold tabular-nums">{tooth.fdi}</span>
      </button>
    );
  };

  const renderArchRow = (teeth: ToothSpec[], archLabel: string) => {
    const half = teeth.length / 2;
    return (
      <div className="space-y-2">
        <p className="text-center text-xs font-semibold text-slate-600 dark:text-slate-300">{archLabel}</p>
        <div className="flex items-center justify-center gap-2">
          <div className="flex items-center gap-0.5 sm:gap-1">{teeth.slice(0, half).map(renderTooth)}</div>
          <div className="h-12 w-px shrink-0 bg-brand-border" aria-hidden="true" />
          <div className="flex items-center gap-0.5 sm:gap-1">{teeth.slice(half).map(renderTooth)}</div>
        </div>
      </div>
    );
  };

  const currentCondition = TOOTH_CONDITION_META[recordMap.get(selectedTooth.fdi)?.condition || 'normal'];

  return (
    <div className="min-w-0 space-y-5">
      {/* Header & Dentition Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-50">
            Interactive Dental Chart (FDI Notation)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Select any tooth to record clinical findings and link a treatment procedure.
          </p>
        </div>
        <div className="ui-segmented shrink-0 self-start" role="group" aria-label="Dentition">
          <button
            type="button"
            aria-pressed={dentition === 'permanent'}
            onClick={() => handleSwitchDentition('permanent')}
            className="ui-tab"
          >
            32 Permanent
          </button>
          <button
            type="button"
            aria-pressed={dentition === 'primary'}
            onClick={() => handleSwitchDentition('primary')}
            className="ui-tab"
          >
            20 Primary
          </button>
        </div>
      </div>

      {/* Arch Diagram */}
      <div className="overflow-hidden rounded-2xl border border-brand-border/70 bg-linear-to-b from-brand-tint/55 to-brand-tint/20">
        <div key={dentition} className="ui-panel-enter overflow-x-auto">
          <div className="min-w-max space-y-3 px-3 py-4 sm:px-5">
            {renderArchRow(
              upperTeeth,
              dentition === 'permanent'
                ? 'Upper Arch — Right (18–11) | Left (21–28)'
                : 'Upper Primary Arch — Right (55–51) | Left (61–65)'
            )}
            <div className="mx-auto max-w-3xl border-t border-dashed border-brand-border" aria-hidden="true" />
            {renderArchRow(
              lowerTeeth,
              dentition === 'permanent'
                ? 'Lower Arch — Right (48–41) | Left (31–38)'
                : 'Lower Primary Arch — Right (85–81) | Left (71–75)'
            )}
          </div>
        </div>

        {/* Accessible Color + Label Legend */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-brand-border/70 bg-panel/55 px-4 py-3">
          {(Object.keys(TOOTH_CONDITION_META) as ToothCondition[]).map((key) => {
            const meta = TOOTH_CONDITION_META[key];
            return (
              <div key={key} className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${meta.swatchClass}`} aria-hidden="true" />
                <span>{meta.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Tooth Inspector */}
      <form
        onSubmit={handleSave}
        className="ui-accent-card space-y-4 rounded-2xl border border-brand-border/75 bg-panel p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-border/65 pb-3">
          <div key={selectedTooth.fdi} className="ui-panel-enter flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-brand-border bg-brand-tint">
              <ToothGlyph
                kind={selectedTooth.kind}
                fill={currentCondition.fill}
                stroke={currentCondition.stroke}
                isMissing={currentCondition === TOOTH_CONDITION_META.missing}
                isSelected={false}
              />
            </span>
            <div>
              <p className="font-heading text-base font-bold text-slate-900 dark:text-slate-50">
                Tooth <span className="tabular-nums text-brand-ink">#{selectedTooth.fdi}</span> —{' '}
                {selectedTooth.nameVi}
              </p>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Current condition: <strong className={currentCondition.textClass}>{currentCondition.label}</strong>
              </p>
            </div>
          </div>
          {canEdit && (
            <Button type="submit" size="sm" disabled={saving}>
              {saving ? 'Saving...' : `Save Tooth #${selectedTooth.fdi}`}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Field label="Clinical Condition" htmlFor="tooth-cond">
            <select
              id="tooth-cond"
              disabled={!canEdit}
              value={condition}
              onChange={(e) => setCondition(e.target.value as ToothCondition)}
              className={inputClassName}
            >
              {(Object.keys(TOOTH_CONDITION_META) as ToothCondition[]).map((key) => (
                <option key={key} value={key}>
                  {TOOTH_CONDITION_META[key].label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Linked Procedure" htmlFor="tooth-srv">
            <select
              id="tooth-srv"
              disabled={!canEdit}
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              className={inputClassName}
            >
              <option value="">— No procedure linked —</option>
              {services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Clinical Tooth Notes" htmlFor="tooth-note">
            <input
              id="tooth-note"
              type="text"
              disabled={!canEdit}
              placeholder="e.g., Occlusal caries, planned composite restoration"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={inputClassName}
            />
          </Field>
        </div>
      </form>
    </div>
  );
}
