import React from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert } from 'lucide-react';
import { initials } from '../ui/PersonHeader';
import StatusBadge from '../ui/StatusBadge';
import { othersText, ownWords, plural, roomStatus } from './roomView';

const WIDTH = 272;
const GAP = 10;

// Sits beside the room it describes, whether the room was reached by mouse or keyboard.
function placeBeside(anchor) {
  const left = Math.min(Math.max(8, anchor.left + anchor.width / 2 - WIDTH / 2), Math.max(8, window.innerWidth - WIDTH - 8));
  return anchor.top > window.innerHeight / 2
    ? { left, bottom: window.innerHeight - anchor.top + GAP }
    : { left, top: anchor.bottom + GAP };
}

export default function RoomHoverCard({ room, anchor, viewer, hint }) {
  const status = roomStatus(room);
  return createPortal(<div className="room-hover" role="tooltip" id="room-hover-card" style={{ ...placeBeside(anchor), width: WIDTH }}>
    <header>
      <strong>Room {room.room_number}</strong>
      <StatusBadge tone={status.badge}>{status.text}</StatusBadge>
    </header>
    <p className="room-hover-facts">{[room.type, `${room.occupied} of ${room.capacity} beds taken`].filter(Boolean).join(', ')}</p>
    {(room.occupants.length > 0 || room.others > 0) && <ul>
      {room.occupants.map(person => <li key={person.id}>
        <span className="room-hover-avatar" aria-hidden="true">{initials(person.name)}</span>
        <span>{person.name}{person.self && <em> ({ownWords(viewer)[2]})</em>}</span>
        {person.roll && <small>{person.roll}</small>}
      </li>)}
      {room.others > 0 && <li className="is-others">{othersText(room.others)}</li>}
    </ul>}
    {room.openComplaints > 0 && <p className="room-hover-complaints"><TriangleAlert size={14} aria-hidden="true" />{plural(room.openComplaints, 'open complaint')}</p>}
    <footer>{hint}</footer>
  </div>, document.body);
}
