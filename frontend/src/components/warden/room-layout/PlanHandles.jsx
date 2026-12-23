import React from 'react';
import { CORRIDOR } from '../../../../../shared/roomLayout.js';
import { pressable } from '../../common/floor-plan/FloorPlan';

const moves = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] };

// Shared keyboard behaviour for anything that can be moved on the plan.
export function movable({ label, onSelect, onMove, onRemove, onPointerDown }) {
  return pressable(onSelect, label, {
    onPointerDown,
    onKeyDown: event => {
      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(); }
      else if (moves[event.key]) { event.preventDefault(); onMove(moves[event.key]); }
      else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); onRemove(); }
    },
  });
}

export function SideLines({ geometry, selection, onSelect }) {
  return geometry.wings.flatMap((wing, wingIndex) => wing.edges.map((edge, side) => {
    const selected = selection?.kind === 'side' && selection.wingId === wing.id && selection.side === side;
    const line = { x1: edge.a[0], y1: edge.a[1], x2: edge.b[0], y2: edge.b[1] };
    const name = `Side ${side + 1}${geometry.wings.length > 1 ? `, wing ${wingIndex + 1}` : ''}`;
    return <g key={`${wing.id}-${side}`} className={`layout-side${selected ? ' is-selected' : ''}`}
      {...pressable(() => onSelect({ kind: 'side', wingId: wing.id, side }), name)}>
      <line {...line} className="is-focus" />
      <line {...line} className="layout-side-hit" strokeWidth={CORRIDOR * 2} />
    </g>;
  }));
}

export default function PlanHandles({ geometry, selection, extra, onSelect, onAddCorner, onMoveCorner, onRemoveCorner, onDragCorner, onDragSize }) {
  return <>
    {geometry.wings.flatMap(wing => wing.edges.map((edge, side) => {
      const x = (edge.a[0] + edge.b[0]) / 2;
      const y = (edge.a[1] + edge.b[1]) / 2;
      return <g key={`add-${wing.id}-${side}`} className="layout-add-corner" {...pressable(() => onAddCorner(wing.id, side), `Add a corner on side ${side + 1}`)}>
        <circle cx={x} cy={y} r="9" /><path d={`M${x - 4} ${y}h8M${x} ${y - 4}v8`} />
      </g>;
    }))}
    {geometry.wings.flatMap(wing => wing.points.map(([x, y], corner) => {
      const selected = selection?.kind === 'corner' && selection.wingId === wing.id && selection.corner === corner;
      return <g key={`corner-${wing.id}-${corner}`} className={`layout-corner${selected ? ' is-current' : ''}`}
        {...movable({
          label: `Corner ${corner + 1}. Arrow keys move it, Delete removes it.`,
          onSelect: () => onSelect({ kind: 'corner', wingId: wing.id, corner }),
          onMove: ([dx, dy]) => onMoveCorner(wing.id, corner, [x + dx, y + dy]),
          onRemove: () => onRemoveCorner(wing.id, corner),
          onPointerDown: event => onDragCorner(event, wing.id, corner),
        })}>
        <circle className="layout-handle-hit" cx={x} cy={y} r="18" /><circle className="layout-handle" cx={x} cy={y} r="8" />
      </g>;
    }))}
    {extra && <g className="layout-size" data-testid="resize-space" onPointerDown={event => onDragSize(event, extra.id)}>
      <circle className="layout-handle-hit" cx={extra.corners[2][0]} cy={extra.corners[2][1]} r="18" />
      <rect x={extra.corners[2][0] - 7} y={extra.corners[2][1] - 7} width="14" height="14" rx="3" />
    </g>}
  </>;
}
