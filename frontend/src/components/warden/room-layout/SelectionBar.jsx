import React from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import { Minus, Plus, RotateCw, Trash2, X } from 'lucide-react';
import { LAYOUT_LIMITS, SPACE_TYPES, floorSpaces, spaceTypeLabel } from '../../../../../shared/roomLayout.js';
import { canRemoveCorner } from './layoutActions';

const Field = ({ label, children }) => <label className="layout-field"><span>{label}</span>{children}</label>;
const Count = ({ label, value, onChange, min = 0, max = 60, step = 1 }) => <Field label={label}>
  <InputNumber aria-label={label} min={min} max={max} step={step} precision={0} value={value} onChange={next => { if (next != null) onChange(next); }} />
</Field>;

const Size = ({ label, value, onChange }) => {
  const size = Math.round(value);
  const change = delta => onChange(Math.max(20, Math.min(2000, size + delta)));
  return <Field label={label}>
    <div className="layout-size-control">
      <Button aria-label={`Decrease ${label.toLowerCase()}`} icon={<Minus size={14} />} disabled={size <= 20} onClick={() => change(-5)} />
      <InputNumber aria-label={label} min={20} max={2000} precision={0} controls={false} value={size}
        onChange={next => { if (next != null) onChange(next); }} />
      <Button aria-label={`Increase ${label.toLowerCase()}`} icon={<Plus size={14} />} disabled={size >= 2000} onClick={() => change(5)} />
    </div>
  </Field>;
};

// What is selected on the plan and the few settings that apply to it.
export default function SelectionBar({ floor, geometry, selection, placed, rooms, unplaced, onClear, moving, actions }) {
  const wing = floor.wings.find(item => item.id === selection?.wingId);
  let title;
  let body;
  if (selection?.kind === 'side' && wing?.sides[selection.side]) {
    const side = wing.sides[selection.side];
    title = `Side ${selection.side + 1}`;
    body = <>
      <Count label="Outside rooms" value={side.outer.length} onChange={count => actions.setRow('outer', count)} />
      <Count label="Inside rooms" value={side.inner.length} onChange={count => actions.setRow('inner', count)} />
      {wing.sides.length > 1 && <Button onClick={actions.copyToAllSides}>Use on all sides</Button>}
      {floor.wings.length < LAYOUT_LIMITS.wings && <Button onClick={actions.addWing}>Add a wing here</Button>}
      {floor.wings.length > 1 && <Button danger icon={<Trash2 size={15} />} onClick={actions.removeWing}>Remove wing</Button>}
    </>;
  } else if (selection?.kind === 'corner' && wing?.points[selection.corner]) {
    title = `Corner ${selection.corner + 1}`;
    body = <>
      <span className="layout-hint">Drag it, or enter coordinates.</span>
      <Count label="Horizontal position" min={-LAYOUT_LIMITS.coordinate} max={LAYOUT_LIMITS.coordinate}
        value={wing.points[selection.corner][0]} onChange={x => actions.moveCorner([x, wing.points[selection.corner][1]])} />
      <Count label="Vertical position" min={-LAYOUT_LIMITS.coordinate} max={LAYOUT_LIMITS.coordinate}
        value={wing.points[selection.corner][1]} onChange={y => actions.moveCorner([wing.points[selection.corner][0], y])} />
      {canRemoveCorner(wing) ? <Button danger icon={<Trash2 size={15} />} onClick={actions.removeCorner}>Remove corner</Button>
        : <span className="layout-hint">{wing.closed ? 'A closed shape needs at least 3 corners.' : 'A corridor needs both ends.'}</span>}
    </>;
  } else if (selection?.kind === 'extra') {
    const extra = floor.extras.find(item => item.id === selection.id);
    if (extra) {
      title = 'Custom space';
      body = <>
        <Field label="Name"><Input value={extra.name} maxLength={LAYOUT_LIMITS.name} status={extra.name.trim() ? undefined : 'error'}
          onFocus={actions.beginName} onChange={event => actions.renameExtra(event.target.value)} /></Field>
        <Count label="Horizontal position" min={-LAYOUT_LIMITS.coordinate} max={LAYOUT_LIMITS.coordinate}
          value={extra.x} onChange={x => actions.changeExtra({ x })} />
        <Count label="Vertical position" min={-LAYOUT_LIMITS.coordinate} max={LAYOUT_LIMITS.coordinate}
          value={extra.y} onChange={y => actions.changeExtra({ y })} />
        <Size label="Width" value={extra.w} onChange={w => actions.changeExtra({ w })} />
        <Size label="Height" value={extra.h} onChange={h => actions.changeExtra({ h })} />
        <Button icon={<RotateCw size={15} />} onClick={() => actions.changeExtra({ rotation: ((extra.rotation || 0) + 15) % 180 })}>Rotate</Button>
        <Button danger icon={<Trash2 size={15} />} onClick={actions.removeExtra}>Remove space</Button>
      </>;
    }
  } else if (selection?.kind === 'space') {
    const space = floorSpaces(floor).find(item => item.id === selection.id);
    if (space) {
      const room = rooms.get(placed[space.id]);
      const drawn = geometry.spaces.find(item => item.id === space.id);
      const free = floor.freeSpaces?.some(item => item.id === space.id);
      title = room ? `Room ${room.room_number}` : free && space.type === 'room' ? 'Custom room' : `${spaceTypeLabel(space.type)} space`;
      body = <>
        <Field label="Use this space as"><Select aria-label="Use this space as" value={space.type} onChange={type => actions.patchSpace({ type })}
          options={SPACE_TYPES.map(({ value, label }) => ({ value, label }))} /></Field>
        <Field label="Space label"><Input aria-label="Space label" value={space.label || ''} maxLength={LAYOUT_LIMITS.name}
          placeholder="Optional" onChange={event => actions.previewSpaceLabel(event.target.value)} onFocus={actions.beginName} /></Field>
        {space.type !== 'gap' && <>
          <Size label="Width" value={drawn.width} onChange={w => actions.patchSpace({ w })} />
          <Size label="Height" value={drawn.height} onChange={h => actions.patchSpace({ h })} />
          {!free && (space.w != null || space.h != null) &&
            <Button onClick={() => actions.patchSpace({ w: undefined, h: undefined })}>Reset size</Button>}
        </>}
        {!free && floorSpaces(floor).length < LAYOUT_LIMITS.spaces && <>
          <Button onClick={() => actions.insertSpace(false)}>Insert before</Button>
          <Button onClick={() => actions.insertSpace(true)}>Insert after</Button>
        </>}
        <Button danger icon={<Trash2 size={15} />} onClick={actions.removeSpace}>Remove slot</Button>
        {free && space.type === 'room' && !room && !unplaced.length && <span className="layout-hint">Add a room record in Manage Rooms to assign it here.</span>}
        {space.type === 'room' && <Field label="Hostel room"><Select aria-label="Hostel room" showSearch allowClear placeholder="Choose a room" optionFilterProp="label"
          value={room?.id} onChange={roomId => (roomId ? actions.placeHere(roomId) : room && actions.unplace(room.id))} notFoundContent="Every room is placed"
          options={[...(room ? [room] : []), ...unplaced].map(item => ({ value: item.id, label: String(item.room_number) }))} /></Field>}
      </>;
    }
  }
  if (!body) return <div className="layout-selection is-idle"><p>Select a side, corner or space on the plan to change it.</p></div>;
  return <div className="layout-selection" role="group" aria-label={title}>
    <h2>{title}</h2>
    <div className="layout-selection-fields">
      {['space', 'extra'].includes(selection?.kind) && <Button type={moving ? 'default' : 'primary'} onClick={actions.toggleMove}>
        {moving ? 'Cancel move' : 'Move'}
      </Button>}
      {moving ? <span className="layout-hint" role="status">{selection.kind === 'extra'
        ? 'Click a clear spot on the plan.'
        : floor.freeSpaces?.some(space => space.id === selection.id && space.type === 'room')
          ? 'Click a + between two slots to insert the room, or click open floor space to place it freely.'
          : 'Click an empty spot to place the space freely, or select another slot to swap positions.'}</span> : body}
    </div>
    <Button type="text" icon={<X size={16} />} aria-label="Close selection" onClick={onClear} />
  </div>;
}
