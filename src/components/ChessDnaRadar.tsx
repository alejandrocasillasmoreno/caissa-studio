import React from 'react';
import { SKILL_CATEGORY_LABELS } from '../chess/curriculum';
import type { SkillCategory } from '../chess/types';

interface ChessDnaRadarProps {
  skillRatings: Record<SkillCategory, number>;
  weakestCategory: SkillCategory;
  onSelectCategory?: (category: SkillCategory) => void;
}

const AXES: { key: SkillCategory; shortLabel: string }[] = [
  { key: 'opening', shortLabel: 'Apertura' },
  { key: 'tactics', shortLabel: 'Táctica' },
  { key: 'kingSafety', shortLabel: 'Seguridad Rey' },
  { key: 'centerControl', shortLabel: 'Centro' },
  { key: 'endgame', shortLabel: 'Finales' },
  { key: 'blunderControl', shortLabel: 'Sin Errores' },
];

const CX = 160;
const CY = 132;
const MAX_R = 82;

function polarPoint(angleRad: number, ratio: number): { x: number; y: number } {
  const clamped = Math.max(0.06, Math.min(1, ratio));
  return {
    x: CX + MAX_R * clamped * Math.cos(angleRad),
    y: CY + MAX_R * clamped * Math.sin(angleRad),
  };
}

export const ChessDnaRadar: React.FC<ChessDnaRadarProps> = ({
  skillRatings,
  weakestCategory,
  onSelectCategory,
}) => {
  const angles = AXES.map((_, idx) => -Math.PI / 2 + (idx * 2 * Math.PI) / AXES.length);

  const studentPoints = AXES.map((axis, idx) => {
    const score = skillRatings[axis.key] ?? 50;
    return polarPoint(angles[idx], score / 100);
  });
  const studentPolygon = studentPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  const targetPoints = AXES.map((_, idx) => polarPoint(angles[idx], 0.75));
  const targetPolygon = targetPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div data-testid="chess-dna-radar" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-4 text-[#525E57]">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-[#1B4332]/30 border border-[#1B4332]" />
            Tu ADN actual
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-3 h-0 border-t-2 border-dashed border-[#D97706]" />
            Meta autonomía (75/100)
          </span>
        </div>
        <span className="text-[11px] text-[#525E57]">Pulsa un eje para entrenarlo</span>
      </div>

      <div className="bg-[#F6F7F4] rounded-xl border border-[#18201C]/10 p-3">
        <svg
          viewBox="0 0 320 264"
          className="w-full max-w-[340px] mx-auto h-auto select-none"
          role="img"
          aria-label="Radar de ADN ajedrecístico de seis dimensiones"
        >
          {/* Reference concentric hexagons */}
          {[0.25, 0.5, 0.75, 1].map((level) => {
            const pts = angles
              .map((ang) => {
                const p = polarPoint(ang, level);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polygon
                key={level}
                points={pts}
                fill="none"
                stroke="#18201C"
                strokeOpacity={level === 1 ? 0.16 : 0.08}
                strokeWidth="1"
              />
            );
          })}

          {/* Axis spokes */}
          {angles.map((ang, idx) => {
            const outer = polarPoint(ang, 1);
            return (
              <line
                key={AXES[idx].key}
                x1={CX}
                y1={CY}
                x2={outer.x.toFixed(1)}
                y2={outer.y.toFixed(1)}
                stroke="#18201C"
                strokeOpacity="0.1"
                strokeWidth="1"
              />
            );
          })}

          {/* Target 75/100 benchmark polygon */}
          <polygon
            points={targetPolygon}
            fill="#D97706"
            fillOpacity="0.06"
            stroke="#D97706"
            strokeWidth="1.5"
            strokeDasharray="4 3"
          />

          {/* Student 6-axis DNA polygon */}
          <polygon
            points={studentPolygon}
            fill="#1B4332"
            fillOpacity="0.2"
            stroke="#1B4332"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />

          {/* Axis vertices + labels */}
          {AXES.map((axis, idx) => {
            const score = skillRatings[axis.key] ?? 50;
            const pt = studentPoints[idx];
            const labelPos = {
              x: CX + (MAX_R + 24) * Math.cos(angles[idx]),
              y: CY + (MAX_R + 20) * Math.sin(angles[idx]),
            };
            const isWeakest = axis.key === weakestCategory;
            const cos = Math.cos(angles[idx]);
            const textAnchor = cos > 0.25 ? 'start' : cos < -0.25 ? 'end' : 'middle';

            return (
              <g
                key={axis.key}
                role={onSelectCategory ? 'button' : undefined}
                tabIndex={onSelectCategory ? 0 : undefined}
                aria-label={`${SKILL_CATEGORY_LABELS[axis.key]}: ${score} sobre 100`}
                onClick={() => onSelectCategory?.(axis.key)}
                onKeyDown={(e) => {
                  if (onSelectCategory && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectCategory(axis.key);
                  }
                }}
                className={onSelectCategory ? 'cursor-pointer focus:outline-none' : undefined}
              >
                <circle
                  cx={pt.x.toFixed(1)}
                  cy={pt.y.toFixed(1)}
                  r={isWeakest ? '5' : '4'}
                  fill={isWeakest ? '#D97706' : '#1B4332'}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
                <text
                  x={labelPos.x.toFixed(1)}
                  y={(labelPos.y - 3).toFixed(1)}
                  textAnchor={textAnchor}
                  fontSize="10"
                  fontWeight="600"
                  fill={isWeakest ? '#92400E' : '#18201C'}
                >
                  {axis.shortLabel}
                </text>
                <text
                  x={labelPos.x.toFixed(1)}
                  y={(labelPos.y + 9).toFixed(1)}
                  textAnchor={textAnchor}
                  fontSize="9.5"
                  fontFamily="monospace"
                  fontWeight="700"
                  fill={isWeakest ? '#B45309' : '#1B4332'}
                >
                  {score}/100
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
