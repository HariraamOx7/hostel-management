import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Skeleton } from 'antd';
import { BedDouble, Plus, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import moment from 'moment';
import AssignResidentToRoomModal from '../common/AssignResidentToRoomModal';
import SidePanel from '../common/SidePanel';
import WorkspaceAlert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import FactList from '../ui/FactList';
import { initials } from '../ui/PersonHeader';
import StatusBadge from '../ui/StatusBadge';
import StudentNameLink from '../warden/StudentNameLink';
import { hostelLayoutAPI } from '../../services/api';
import { errorText, ownWords, plural, roomStatus } from './roomView';

const COMPLAINT_STATUS = { submitted: ['New', 'warning'], in_progress: ['In progress', 'info'], resolved: ['Solved', 'success'], closed: ['Closed', 'neutral'] };
const JOB_STATUS = { reported: ['Reported', 'warning'], in_progress: ['In progress', 'info'] };
const day = value => moment(value).format('DD MMM YYYY');
const isOpen = row => ['submitted', 'in_progress'].includes(row.status);

function Beds({ room, viewer, onAssign }) {
  const free = Math.max(0, room.capacity - room.occupied);
  return <ul className="room-beds">
    {room.occupants.map(person => <li key={person.id} className="room-bed">
      <span className="ui-avatar" aria-hidden="true">{initials(person.name)}</span>
      <div>
        <strong><StudentNameLink studentId={person.id}>{person.name}</StudentNameLink>{person.self && ` (${ownWords(viewer)[2]})`}</strong>
        <span>{[person.roll, person.staff ? 'Staff' : person.department].filter(Boolean).join(', ') || 'No roll number'}</span>
        {person.since && <span>Here since {day(person.since)}</span>}
      </div>
    </li>)}
    {Array.from({ length: room.others }, (_, index) => <li key={`other-${index}`} className="room-bed">
      <span className="ui-avatar" aria-hidden="true"><UserRound size={16} /></span>
      <div><strong>Taken</strong><span>Name not shown</span></div>
    </li>)}
    {Array.from({ length: free }, (_, index) => <li key={`free-${index}`} className="room-bed is-free">
      {onAssign ? <button type="button" onClick={onAssign} aria-label={`Assign a resident to free bed ${index + 1}`}>
        <span className="ui-avatar" aria-hidden="true"><Plus size={16} /></span>
        <span className="room-bed-text"><strong>Assign a resident</strong><span>Free bed</span></span>
      </button> : <>
        <span className="ui-avatar" aria-hidden="true"><BedDouble size={16} /></span>
        <div><strong>{room.status === 'unavailable' ? 'Not in use' : 'Free bed'}</strong></div>
      </>}
    </li>)}
  </ul>;
}

function Record({ title, status, statuses, meta, text, note }) {
  const [label, tone] = statuses[status] || [status, 'neutral'];
  return <li className="room-record">
    <div className="room-record-head"><strong>{title}</strong><StatusBadge tone={tone}>{label}</StatusBadge></div>
    <p className="room-record-meta">{meta}</p>
    {text && <p>{text}</p>}
    {note && <p className="room-record-note">{note}</p>}
  </li>;
}

function Complaints({ room, staff, viewer }) {
  const [all, setAll] = useState(false);
  const open = room.complaints.filter(isOpen);
  const past = room.complaints.length - open.length;
  const shown = all ? room.complaints : open;
  return <section>
    <h3>{staff ? 'Complaints about this room' : `${ownWords(viewer)[3]} about this room`}{open.length > 0 && <StatusBadge tone="warning">{open.length} open</StatusBadge>}</h3>
    {shown.length > 0 ? <ul className="room-records">
      {shown.map(row => <Record key={row.id} title={row.subject} status={row.status} statuses={COMPLAINT_STATUS} text={row.description}
        note={row.resolution && `Outcome: ${row.resolution}`}
        meta={[`#CMP-${row.id}`, `${row.priority} priority`, `raised ${day(row.createdAt)}${staff && row.raisedBy ? ` by ${row.raisedBy}` : ''}`].join(', ')} />)}
    </ul> : <p className="room-none">No open complaints.</p>}
    {past > 0 && <Button type="link" className="room-more" onClick={() => setAll(value => !value)} aria-expanded={all}>
      {all ? 'Hide finished complaints' : `Show ${plural(past, 'finished complaint')}`}</Button>}
  </section>;
}

/*
 * Everything known about one room. `assignment` lets staff fill a free bed here;
 * `action(room)` supplies the footer, such as a student's room request.
 */
export default function RoomPanel({ room: summary, floorName, staff, viewer, assignment, action, complaintsLink, onClose, onChanged }) {
  const [room, setRoom] = useState(null);
  const [error, setError] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [busy, setBusy] = useState(false);
  const sequence = useRef(0);
  const { id } = summary;

  const load = useCallback(async () => {
    const current = ++sequence.current;
    setError('');
    try {
      const { data } = await hostelLayoutAPI.room(id);
      if (current === sequence.current) setRoom(data.data);
    } catch (failure) {
      if (current === sequence.current) setError(errorText(failure, 'Could not load this room.'));
    }
  }, [id]);
  useEffect(() => { load(); return () => { sequence.current++; }; }, [load]);

  const status = roomStatus(room || summary);
  const canAssign = room && assignment && Object.values(room.openSlotsByResident).some(count => count > 0);
  const assigned = async () => {
    setAssigning(false);
    message.success(`Resident assigned to Room ${summary.room_number}`);
    await Promise.all([load(), onChanged()]);
  };
  const footer = room && !assigning ? action?.(room) : null;

  return <SidePanel open width={560} className="room-panel" title={`Room ${summary.room_number}`} closable={!busy} maskClosable
    subtitle={[floorName, room?.hostelName].filter(Boolean).join(', ')} extra={<StatusBadge tone={status.badge}>{status.text}</StatusBadge>}
    onClose={onClose} footer={footer || null}>
    {error && <WorkspaceAlert type="error" showIcon title={error} action={<Button onClick={load}>Retry</Button>} />}
    {!room ? !error && <Skeleton active /> : assigning
      ? <AssignResidentToRoomModal embedded room={room} assignment={assignment} onBusyChange={setBusy}
        onClose={() => setAssigning(false)} onAssigned={assigned} />
      : <div className="room-panel-body">
        {room.closed && <WorkspaceAlert type="warning" showIcon title="This room is closed"
          description={[room.closed.reason, room.closed.until && `Expected back ${day(room.closed.until)}`].filter(Boolean).join('. ') || undefined} />}
        <FactList items={[
          { label: 'Room type', value: room.type },
          { label: 'For', value: room.category === 'staff' ? 'Staff' : 'Students' },
          { label: 'Beds taken', value: `${room.occupied} of ${room.capacity}` },
        ]} />
        <section>
          <h3>Who lives here</h3>
          <Beds room={room} viewer={viewer} onAssign={canAssign ? () => setAssigning(true) : null} />
        </section>
        {(staff || room.mine) && <Complaints room={room} staff={staff} viewer={viewer} />}
        {complaintsLink?.(room) && <Link className="room-panel-link" to={complaintsLink(room).to}>{complaintsLink(room).label}</Link>}
        {room.maintenance.length > 0 && <section>
          <h3>Maintenance</h3>
          <ul className="room-records">{room.maintenance.map(job => <Record key={job.id} title={job.issue_type} status={job.status} statuses={JOB_STATUS}
            text={job.description} meta={`${job.priority} priority, reported ${day(job.createdAt)}`} />)}</ul>
        </section>}
      </div>}
  </SidePanel>;
}
