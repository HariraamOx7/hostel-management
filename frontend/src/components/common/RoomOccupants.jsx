import React from 'react';
import './RoomOccupants.css';
import StudentNameLink from '../warden/StudentNameLink';

/** Residents of one room, side by side on a single line. Shared by every room table. */
export default function RoomOccupants({ room }) {
  if (!room.occupants?.length) {
    return <span className="room-occupants-none">{room.occupied ? `${room.occupied} recorded` : 'None'}</span>;
  }
  return <ul className="room-occupants" aria-label={`Occupants of room ${room.room_number}`}>
    {room.occupants.map(person => {
      const meta = [person.resident_type === 'staff' && 'Staff', person.roll_number].filter(Boolean).join(' · ');
      return <li key={person.userId}>
        <strong><StudentNameLink studentId={person.resident_type === 'staff' ? null : person.userId}>{person.userName}</StudentNameLink></strong>
        {meta && <span>{meta}</span>}
      </li>;
    })}
  </ul>;
}
