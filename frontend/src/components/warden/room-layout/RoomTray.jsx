import React, { useState } from 'react';
import { Button, Input, Select } from 'antd';
import { Search } from 'lucide-react';
import EmptyState from '../../ui/EmptyState';

const beds = room => {
  const count = Number(room.RoomType?.capacity) || 0;
  return count ? `${count} ${count === 1 ? 'bed' : 'beds'}` : '';
};

// Rooms from Manage Rooms that are not on the plan yet.
export default function RoomTray({ floor, unplaced, hasRooms, picked, onPick, onDragStart, onPlaceRange, onClear, hasPlaced, selection }) {
  const [search, setSearch] = useState('');
  const [range, setRange] = useState({ from: null, to: null, where: 'floor' });
  const here = unplaced.filter(room => room.floor === floor.number);
  const others = unplaced.filter(room => room.floor !== floor.number);
  const matches = rooms => rooms.filter(room => String(room.room_number).toLowerCase().includes(search.trim().toLowerCase()));
  // Ranges run through this floor's rooms; other floors only when nothing here is left.
  const ordered = here.length ? here : others;
  const from = ordered.some(room => room.id === range.from) ? range.from : ordered[0]?.id;
  const to = ordered.some(room => room.id === range.to) ? range.to : ordered.at(-1)?.id;
  const start = ordered.findIndex(room => room.id === from);
  const end = ordered.findIndex(room => room.id === to);
  const roomIds = ordered.slice(Math.min(start, end), Math.max(start, end) + 1).map(room => room.id);
  if (start > end) roomIds.reverse();
  const options = ordered.map(room => ({ value: room.id, label: String(room.room_number) }));
  const selectedSide = selection?.kind === 'side' || (selection?.kind === 'space' && !floor.freeSpaces?.some(item => item.id === selection.id));
  const needs = ['side', 'outer', 'inner'].includes(range.where) ? (selectedSide ? '' : 'Select a side on the plan first.')
    : range.where === 'from' ? (selection?.kind === 'space' ? '' : 'Select the first space on the plan first.') : '';

  if (!hasRooms) return <EmptyState title="No rooms in this hostel yet" reason="Add rooms in Manage Rooms, then place them here." />;
  const chips = (rooms, label) => rooms.length > 0 && <section aria-label={label}>
    <h3>{label} <span>{rooms.length}</span></h3>
    <div className="layout-chips">
      {rooms.map(room => <button key={room.id} type="button" className="layout-chip" aria-pressed={picked === room.id}
        aria-label={`Room ${room.room_number}${beds(room) && `, ${beds(room)}`}`} onClick={() => onPick(picked === room.id ? null : room.id)}
        onPointerDown={event => onDragStart(event, room)}>
        <strong>{room.room_number}</strong><span>{beds(room)}</span>
      </button>)}
    </div>
  </section>;
  const local = matches(here);
  const remote = matches(others);

  return <div className="layout-tray">
    {!unplaced.length ? <EmptyState title="Every room is placed" reason="Drag a room off the plan to bring it back here." /> : <>
      <p className="layout-hint" aria-live="polite">{picked ? `Now select a space for room ${unplaced.find(room => room.id === picked)?.room_number}.`
        : 'Drag a room onto the plan, or select it and then a space.'}</p>
      {unplaced.length > 8 && <Input allowClear prefix={<Search size={15} aria-hidden="true" />} aria-label="Search rooms" placeholder="Search room number"
        value={search} onChange={event => setSearch(event.target.value)} />}
      <div className="layout-tray-list">
        {chips(local, floor.name)}
        {chips(remote, here.length ? 'Other floors' : 'Rooms listed on other floors')}
        {!local.length && !remote.length && <p className="layout-hint">No room matches “{search}”.</p>}
      </div>
      <section className="layout-range" aria-label="Place several rooms">
        <h3>Place several at once</h3>
        <div className="layout-range-rooms">
          <Select aria-label="First room" showSearch optionFilterProp="label" value={from} options={options} onChange={value => setRange({ ...range, from: value })} />
          <span>to</span>
          <Select aria-label="Last room" showSearch optionFilterProp="label" value={to} options={options} onChange={value => setRange({ ...range, to: value })} />
        </div>
        <Select aria-label="Where to place them" value={range.where} onChange={where => setRange({ ...range, where })} options={[
          { value: 'floor', label: 'Empty spaces on this floor' }, { value: 'side', label: 'The selected side' },
          { value: 'outer', label: 'Outside row of the selected side' }, { value: 'inner', label: 'Inside row of the selected side' },
          { value: 'from', label: 'Onwards from the selected space' },
        ]} />
        {needs && <p className="layout-hint">{needs}</p>}
        <Button type="primary" ghost block disabled={Boolean(needs) || !roomIds.length}
          onClick={() => onPlaceRange(roomIds, range.where)}>
          Place {roomIds.length} {end === start ? 'room' : 'rooms'}
        </Button>
      </section>
    </>}
    {hasPlaced && <Button type="text" onClick={onClear}>Take all rooms off this floor</Button>}
  </div>;
}
