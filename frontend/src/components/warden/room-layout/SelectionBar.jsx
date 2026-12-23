import React from 'react';
import { Button, Input, InputNumber, Select } from 'antd';
import { RotateCw, Trash2, X } from 'lucide-react';
import { LAYOUT_LIMITS, SPACE_TYPES, floorSpaces, spaceTypeLabel } from '../../../../../shared/roomLayout.js';
import { canRemoveCorner } from './layoutActions';

const Field = ({ label, children }) => <label className="layout-field"><span>{label}</span>{children}</label>;
const Count = ({ label, value, onChange, min = 0, max = 60, step = 1 }) => <Field label={label}>
  <InputNumber aria-label={label} min={min} max={max} step={step} precision={0} value={value} onChange={next => { if (next != null) onChange(next); }} />
</Field>;

// What is selected on the plan and the few settings that apply to it.
export default function SelectionBar({ floor, selection, placed, rooms, unplaced, onClear, actions }) {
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
      <span className="layout-hint">Drag it, or use the arrow keys.</span>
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
        <Count label="Width" min={20} max={2000} step={10} value={extra.w} onChange={w => actions.changeExtra({ w })} />
        <Count label="Height" min={20} max={2000} step={10} value={extra.h} onChange={h => actions.changeExtra({ h })} />
        <Button icon={<RotateCw size={15} />} onClick={() => actions.changeExtra({ rotation: ((extra.rotation || 0) + 15) % 180 })}>Rotate</Button>
        <Button danger icon={<Trash2 size={15} />} onClick={actions.removeExtra}>Remove space</Button>
      </>;
    }
  } else if (selection?.kind === 'space') {
    const space = floorSpaces(floor).find(item => item.id === selection.id);
    if (space) {
      const room = rooms.get(placed[space.id]);
      title = room ? `Room ${room.room_number}` : `${spaceTypeLabel(space.type)} space`;
      body = <>
        <Field label="Use this space as"><Select aria-label="Use this space as" value={space.type} onChange={actions.setType}
          options={SPACE_TYPES.map(({ value, label }) => ({ value, label }))} /></Field>
        {space.type === 'room' && <Field label="Hostel room"><Select aria-label="Hostel room" showSearch allowClear placeholder="Choose a room" optionFilterProp="label"
          value={room?.id} onChange={roomId => (roomId ? actions.placeHere(roomId) : actions.unplace(room.id))} notFoundContent="Every room is placed"
          options={[...(room ? [room] : []), ...unplaced].map(item => ({ value: item.id, label: String(item.room_number) }))} /></Field>}
      </>;
    }
  }
  if (!body) return <div className="layout-selection is-idle"><p>Select a side, corner or space on the plan to change it.</p></div>;
  return <div className="layout-selection" role="group" aria-label={title}>
    <h2>{title}</h2>
    <div className="layout-selection-fields">{body}</div>
    <Button type="text" icon={<X size={16} />} aria-label="Close selection" onClick={onClear} />
  </div>;
}
