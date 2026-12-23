import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Select, Skeleton } from 'antd';
import { Search, TriangleAlert } from 'lucide-react';
import { formatSlot, parseSlot, roomsBySlot } from '../../../../shared/roomLayout.js';
import { hostelLayoutAPI } from '../../services/api';
import FloorPlan from '../common/floor-plan/FloorPlan';
import useFloor from '../common/floor-plan/useFloor';
import WorkspaceAlert from '../common/WorkspaceAlert';
import EmptyState from '../ui/EmptyState';
import StatusTabs from '../ui/StatusTabs';
import RoomHoverCard from './RoomHoverCard';
import RoomPanel from './RoomPanel';
import { LENSES, byFloor, errorText, floorLabel, matchesSearch, ownWords, plural, roomStatus } from './roomView';
import './HostelMap.css';

const wants = event => event.pointerType !== 'touch';
const byKeyboard = element => { try { return element.matches(':focus-visible'); } catch { return true; } };

/*
 * The hostel as a map: hover or focus a room for a summary, open it for everything.
 * `marks` adds a word under a room ({ [roomId]: 'Asked' }); `viewer` words the room marked as one's own.
 */
export default function HostelMap({ hostelId, staff = false, viewer = 'student', chooseHostel = false, marks, assignment, action, complaintsLink, onRooms, emptyReason }) {
  const [chosen, setChosen] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [lens, setLens] = useState(null);
  const [search, setSearch] = useState('');
  const [hover, setHover] = useState(null);
  const [openRoom, setOpenRoom] = useState(null);
  const sequence = useRef(0);
  const wanted = hostelId ?? chosen;

  const load = useCallback(async ({ quiet = false } = {}) => {
    const current = ++sequence.current;
    if (!quiet) { setData(null); setError(''); }
    try {
      const response = await hostelLayoutAPI.map(wanted);
      if (current !== sequence.current) return;
      setData(response.data.data);
      onRooms?.(response.data.data.rooms);
    } catch (failure) {
      if (current === sequence.current && !quiet) setError(errorText(failure, 'Could not load the hostel layout.'));
    }
  }, [wanted, onRooms]);
  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  useEffect(() => {
    if (!hover) return undefined;
    const hide = () => setHover(null);
    // Reaching a room by keyboard can scroll it into view; the card follows it.
    const scrolled = () => (document.activeElement === hover.element ? setHover({ ...hover, anchor: hover.element.getBoundingClientRect() }) : hide());
    const escape = event => { if (event.key === 'Escape') hide(); };
    window.addEventListener('scroll', scrolled, true);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('scroll', scrolled, true); window.removeEventListener('keydown', escape); };
  }, [hover]);

  const rooms = useMemo(() => data?.rooms || [], [data]);
  const slots = useMemo(() => roomsBySlot(rooms), [rooms]);
  const layout = data?.layout;
  const [floor, setFloor] = useFloor(layout, parseSlot(rooms.find(room => room.mine)?.layout_slot)?.floorId);
  // A room counts as placed only when its space still exists on the plan.
  const places = useMemo(() => {
    const found = new Map();
    for (const item of layout?.floors || []) for (const wing of item.wings) for (const side of wing.sides) {
      for (const space of [...(side.outer || []), ...(side.inner || [])]) {
        const room = space.type === 'room' && slots[formatSlot(item.id, space.id)];
        if (room) found.set(room.id, item);
      }
    }
    return found;
  }, [layout, slots]);

  const narrowed = Boolean(lens || search.trim());
  const matches = room => matchesSearch(room, search) && (!lens || LENSES.find(item => item.key === lens).has(room));
  const found = narrowed ? rooms.filter(matches) : rooms;

  const show = (room, element) => setHover({ room, element, anchor: element.getBoundingClientRect() });
  const buttonProps = room => ({
    onPointerEnter: event => { if (wants(event)) show(room, event.currentTarget); },
    onPointerLeave: () => setHover(null),
    onFocus: event => { if (byKeyboard(event.currentTarget)) show(room, event.currentTarget); },
    onBlur: () => setHover(null),
    'aria-describedby': hover?.room.id === room.id ? 'room-hover-card' : undefined,
  });
  const markOf = room => (room.mine ? ownWords(viewer)[0] : marks?.[room.id]);
  const open = room => { setHover(null); setOpenRoom(room); };
  const nameOf = room => [`Room ${room.room_number}`, room.mine ? ownWords(viewer)[1] : marks?.[room.id],
    room.status === 'unavailable' ? 'closed' : `${room.occupied} of ${room.capacity} beds taken`,
    room.openComplaints > 0 && plural(room.openComplaints, 'open complaint')].filter(Boolean).join(', ');

  const describeRoom = space => {
    const room = slots[formatSlot(floor.id, space.id)];
    if (!room) return { text: '–', tone: 'unavailable', label: staff ? 'No room placed here' : 'Not available' };
    const status = roomStatus(room);
    const mark = markOf(room);
    return {
      text: String(room.room_number), label: nameOf(room), onPress: () => open(room), props: buttonProps(room),
      tone: room.mine || mark ? 'mine' : status.plan, detail: mark || (status.plan === 'unavailable' ? 'Closed' : `${room.occupied}/${room.capacity}`),
      beds: mark || status.plan === 'unavailable' ? null : { taken: room.occupied, total: room.capacity },
      flag: room.openComplaints > 0, dim: narrowed && !matches(room),
    };
  };

  if (error) return <WorkspaceAlert type="error" showIcon title={error} action={<Button onClick={() => load()}>Retry</Button>} />;
  if (!data) return <div className="hostel-map"><Skeleton active paragraph={{ rows: 8 }} /></div>;
  if (!data.hostel) return <EmptyState title="No hostel to show" reason="No active hostel is linked to this account." />;

  const loose = rooms.filter(room => !places.has(room.id));
  const free = rooms.reduce((sum, room) => sum + room.openSlots, 0);
  const lenses = LENSES.map(item => ({ ...item, count: rooms.filter(item.has).length })).filter(item => item.count > 0);
  const countOn = item => found.filter(room => places.get(room.id)?.id === item.id).length;
  const drawn = floor && places.size > 0;
  const picker = chooseHostel && data.hostels.length > 1;

  return <div className="hostel-map">
    <div className="hostel-map-top">
      <div className="hostel-map-title">
        {picker ? <Select aria-label="Hostel" size="large" showSearch optionFilterProp="label" value={data.hostel.id}
          onChange={id => { setChosen(id); setLens(null); setSearch(''); }} options={data.hostels.map(item => ({ value: item.id, label: item.name }))} />
          : <h2>{data.hostel.name}</h2>}
        <p>{rooms.length ? free ? <><strong>{plural(free, 'bed')} free</strong> in {plural(rooms.filter(room => room.openSlots > 0).length, 'room')} of {rooms.length}</> : `No beds free in ${plural(rooms.length, 'room')}` : 'No rooms yet'}</p>
      </div>
      <Input className="hostel-map-search" aria-label="Find a room or resident" placeholder="Room number or resident" allowClear
        prefix={<Search size={16} aria-hidden="true" />} value={search} onChange={event => setSearch(event.target.value)} />
    </div>

    {rooms.length > 0 && <div className="hostel-map-lenses" role="group" aria-label="Show only">
      {lenses.map(item => <button key={item.key} type="button" aria-pressed={lens === item.key} onClick={() => setLens(value => (value === item.key ? null : item.key))}>
        {item.key === 'complaints' ? <TriangleAlert size={14} aria-hidden="true" /> : <span className={`hostel-map-swatch is-${item.key}`} aria-hidden="true" />}
        {item.label}<b>{item.count}</b>
      </button>)}
      {drawn && <span className="hostel-map-key"><i className="is-taken" aria-hidden="true" /> taken bed <i aria-hidden="true" /> free bed</span>}
    </div>}
    <p className="hostel-map-found" role="status">{narrowed && (found.length ? `${plural(found.length, 'room matches', 'rooms match')}` : 'No rooms match. Clear the search or filter to see every room.')}</p>

    {drawn ? <section className="hostel-map-plan" aria-label="Floor plan">
      {layout.floors.length > 1 && <StatusTabs label="Floors" value={floor.id} onChange={setFloor}
        tabs={layout.floors.map(item => ({ key: item.id, label: item.name, count: narrowed ? countOn(item) : undefined }))} />}
      <FloorPlan floor={floor} describeRoom={describeRoom} selectedId={openRoom && places.get(openRoom.id)?.id === floor.id ? parseSlot(openRoom.layout_slot)?.spaceId : null} />
    </section> : <p className="hostel-map-undrawn">{floor ? 'No rooms are placed on the floor plan yet.' : 'This hostel has no floor plan yet.'} {emptyReason || 'Rooms are listed by floor until the warden adds them.'}</p>}

    {loose.length > 0 && <section className="hostel-map-loose">
      {drawn && <h3>Rooms not on the plan yet</h3>}
      {byFloor(loose).map(group => <section key={group.key} aria-label={group.name}><h4>{group.name} <span>{group.rooms.length}</span></h4><ul>{group.rooms.map(room => <li key={room.id}>
        <button type="button" className={`is-${markOf(room) ? 'mine' : roomStatus(room).plan}${narrowed && !matches(room) ? ' is-dim' : ''}`}
          aria-label={nameOf(room)} onClick={() => open(room)} {...buttonProps(room)}>
          <strong>{room.room_number}</strong><span>{markOf(room) || (room.status === 'unavailable' ? 'Closed' : `${room.occupied}/${room.capacity}`)}</span>
          {room.openComplaints > 0 && <TriangleAlert size={13} aria-hidden="true" />}
        </button>
      </li>)}</ul></section>)}
    </section>}

    {hover && !openRoom && <RoomHoverCard room={hover.room} anchor={hover.anchor} viewer={viewer} hint="Click for full details" />}
    {openRoom && <RoomPanel key={openRoom.id} room={openRoom} floorName={places.get(openRoom.id)?.name ?? floorLabel(openRoom.floor)} staff={staff} viewer={viewer} assignment={assignment}
      action={action && (room => action(room, { close: () => setOpenRoom(null), reload: () => load({ quiet: true }) }))} complaintsLink={complaintsLink}
      onClose={() => setOpenRoom(null)} onChanged={() => load({ quiet: true })} />}
  </div>;
}
