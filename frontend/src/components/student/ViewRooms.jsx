import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Tag } from 'antd';
import moment from 'moment';
import { useNavigate } from 'react-router-dom';
import { studentAPI } from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import { RequestPanel, requestPagination } from '../common/RequestQueue';
import RegisterTable from '../common/table/RegisterTable';
import WorkspaceAlert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import HostelMap from '../hostel-map/HostelMap';
import { errorText } from '../hostel-map/roomView';
import StudentRequestPage from './StudentRequestPage';

const requestStatusColors = { pending: 'gold', approved: 'green', rejected: 'red' };

export default function ViewRooms() {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [rooms, setRooms] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await studentAPI.getMyRoomRequests();
      setRequests(response.data?.data || []);
    } catch (failure) {
      setError(errorText(failure, 'Could not load your room requests.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { loadRequests(); }, [loadRequests]);

  const roomNumbers = useMemo(() => Object.fromEntries(rooms.map(room => [room.id, room.room_number])), [rooms]);
  const mine = rooms.find(room => room.mine);
  const pending = requests.find(request => request.status === 'pending');
  const marks = pending && { [pending.room_id]: 'Asked' };

  const requestRoom = async (room, { close, reload }) => {
    setAsking(true);
    try {
      const response = await studentAPI.requestRoom({ room_id: room.id });
      message.success(response.data?.message || 'Request submitted');
      close();
      await Promise.all([loadRequests(), reload()]);
    } catch (failure) {
      message.error(errorText(failure, 'Could not send this request.'));
    } finally {
      setAsking(false);
    }
  };

  // The panel's footer: one next step, or why there is none.
  const action = (room, controls) => {
    const note = room.mine ? null
      : mine ? `You live in Room ${mine.room_number}. Ask your warden if you want to move.`
        : pending ? pending.room_id === room.id ? 'You asked for this room. Your warden will decide.' : 'You are already waiting for another room.'
          : !room.canRequest ? 'This room has no bed for you to request.' : null;
    if (room.mine) return can('my-complaints', 'create')
      ? <Button type="primary" onClick={() => navigate('/submit-complaint?category=room')}>Report a problem with this room</Button> : null;
    if (note) return <div className="room-request"><p>{note}</p></div>;
    if (!can('my-rooms', 'create')) return null;
    return <div className="room-request"><p>Your warden approves each request.</p>
      <Button type="primary" loading={asking} onClick={() => requestRoom(room, controls)}>Request this room</Button></div>;
  };

  const history = <RequestPanel title="Room request history" count={requests.length}>
    <RegisterTable rowKey="id" dataSource={requests} loading={loading} error={error} pagination={requestPagination} scroll={{ x: 560 }}
      locale={{ emptyText: 'No room requests yet' }}
      columns={[
        { title: 'Request', dataIndex: 'id', render: id => `#${id}` },
        { title: 'Room', dataIndex: 'room_id', render: id => roomNumbers[id] || `Room #${id}` },
        { title: 'Requested on', dataIndex: 'requested_at', render: value => (value ? moment(value).format('DD MMM YYYY') : '—') },
        { title: 'Status', dataIndex: 'status', render: status => <Tag color={requestStatusColors[status]} className="capitalize">{status}</Tag> },
        { title: 'Remarks', dataIndex: 'remarks', render: value => value || '—' },
      ]} />
  </RequestPanel>;

  return <StudentRequestPage title="Hostel rooms" description="Look around your hostel, see who lives where, and ask for a room."
    tabs={[
      { key: 'request', label: 'Hostel layout', children: <>
        {error && <WorkspaceAlert type="error" showIcon title={error} action={<Button onClick={loadRequests}>Retry</Button>} />}
        <HostelMap marks={marks} action={action} onRooms={setRooms} />
      </> },
      { key: 'history', label: 'Request history', children: history },
    ]} />;
}
