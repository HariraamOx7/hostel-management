import React, { useEffect, useState } from 'react';
import { Button, Empty, Skeleton } from 'antd';
import Alert from './WorkspaceAlert';
import './FloorMap.css';

const stateOf = room => room.availability === 'unavailable' ? 'unavailable'
  : !room.occupied ? 'empty' : room.occupied >= room.capacity ? 'full' : 'partial';
const WORDS = { full: 'full', partial: 'partly occupied', empty: 'empty', unavailable: 'unavailable' };

function Beds({ room }) {
  const closed = room.availability === 'unavailable';
  return <span className="floor-beds" aria-hidden="true">
    {Array.from({ length: room.capacity || 0 }, (_, bed) => <i key={bed}
      className={bed < room.occupied ? 'taken' : closed ? 'closed' : 'free'} />)}
  </span>;
}

/* The hostel drawn the way it is built: hostel, floor, room, bed. */
export default function FloorMap({ fetchRoomDetails, hostelId = 'all', revision = 0, active = true, onSelect }) {
  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [onlyFree, setOnlyFree] = useState(false);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    setError('');
    fetchRoomDetails(hostelId === 'all' ? {} : { hostel_id: hostelId })
      .then(response => { if (!cancelled) setRooms(response.data?.data ?? []); })
      .catch(failure => { if (!cancelled) setError(failure.response?.data?.message || 'Could not load rooms.'); });
    return () => { cancelled = true; };
  }, [active, fetchRoomDetails, hostelId, revision, retry]);

  if (error) return <Alert showIcon type="error" title={error} action={<Button onClick={() => setRetry(value => value + 1)}>Retry</Button>} />;
  if (!rooms) return <Skeleton active paragraph={{ rows: 4 }} />;
  if (!rooms.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No rooms to draw yet." />;

  const hostels = new Map();
  for (const room of rooms) {
    const hostel = hostels.get(room.hostel_id) || { name: room.hostelName, floors: new Map(), free: 0 };
    hostels.set(room.hostel_id, hostel);
    const open = room.availability === 'unavailable' ? 0 : Math.max(0, (room.capacity || 0) - (room.occupied || 0));
    hostel.free += open;
    if (onlyFree && !open) continue;
    const key = room.floor ?? 'none';
    const floor = hostel.floors.get(key) || { label: room.floorLabel || 'Unassigned floor', order: room.floor ?? -1, rooms: [] };
    hostel.floors.set(key, floor);
    floor.rooms.push(room);
  }

  return <div className="floor-map">
    <div className="floor-map-bar">
      <ul className="floor-legend" aria-label="Key">
        <li><i className="taken" />Taken</li><li><i className="free" />Free</li><li><i className="closed" />Unavailable</li>
      </ul>
      <label><input type="checkbox" checked={onlyFree} onChange={event => setOnlyFree(event.target.checked)} />Only rooms with a free bed</label>
    </div>
    {[...hostels.entries()].map(([id, hostel]) => <section key={id} aria-label={hostel.name}>
      <header><h4>{hostel.name}</h4><span>{hostel.free} {hostel.free === 1 ? 'bed' : 'beds'} free</span></header>
      {[...hostel.floors.values()].sort((a, b) => b.order - a.order).map(floor => <div key={floor.label} className="floor-row">
        <h5>{floor.label}</h5>
        <ul>{[...floor.rooms].sort((a, b) => String(a.room_number).localeCompare(String(b.room_number), undefined, { numeric: true })).map(room => {
          const state = stateOf(room);
          return <li key={room.id}><button type="button" className={`floor-room is-${state}`} onClick={() => onSelect(room)}
            aria-label={`Room ${room.room_number}, ${WORDS[state]}, ${room.occupied} of ${room.capacity} beds taken`}>
            <span>{room.room_number}</span><Beds room={room} />
          </button></li>;
        })}</ul>
      </div>)}
      {!hostel.floors.size && <p className="floor-none">No free beds in this hostel.</p>}
    </section>)}
  </div>;
}
