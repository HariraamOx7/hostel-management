import { useWorkspaceFeedback } from '../common/workspaceFeedback';
import RequestDesk, { RequestPerson, Waiting } from '../common/RequestDesk';
import RequestReviewDialog from '../common/RequestReviewDialog';
import { usePermissions } from '../../context/PermissionContext';
import { PermissionButton as Button } from '../common/PermissionControls';
import React, { useEffect, useRef, useState } from 'react';
import WorkspaceAlert from '../common/WorkspaceAlert';
import { useWorkspaceScope } from '../common/WorkspaceScope';
import { useAuth } from '../../context/AuthContext';
import { Tag, Input, ConfigProvider, Radio } from 'antd';
import { RefreshCw } from 'lucide-react';
import moment from 'moment';
import { wardenAPI } from '../../services/api';
import RegisterTable from '../common/table/RegisterTable';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';

const STATUS = {
  pending: { color: 'warning', label: 'Pending' },
  approved: { color: 'success', label: 'Approved' },
  rejected: { color: 'error', label: 'Rejected' },
  cancelled: { color: 'default', label: 'Cancelled' },
};
const TABS = [
  { key: 'pending', label: 'Awaiting review', urgent: true },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All' },
];
const inTab = (row, key) => key === 'all' || row.status === key;
const nameOf = row => row.Student?.userName || `Resident #${row.student_id}`;
const statusTag = status => <Tag color={STATUS[status]?.color}>{STATUS[status]?.label || status}</Tag>;

function Beds({ room, asking }) {
  const capacity = Number(room?.RoomType?.capacity) || 0;
  const taken = Number(room?.occupancy_count) || 0;
  if (!capacity) return <span className="request-sub">Capacity not set</span>;
  const full = taken >= capacity;
  return <span className="bed-strip">
    {Array.from({ length: capacity }, (_, bed) => <i key={bed} aria-hidden="true"
      className={bed < taken ? 'is-taken' : asking && bed === taken ? 'is-asked' : undefined} />)}
    <span className={full ? 'is-full' : undefined}>{full ? 'Full' : `${capacity - taken} of ${capacity} free`}</span>
  </span>;
}

const RoomRequests = () => {
  const scope = useWorkspaceScope();
  const { user } = useAuth();
  const { message } = useWorkspaceFeedback();
  const { can } = usePermissions();
  const canDecide = can('room-requests', 'approve');
  const hostel = scope?.name || user?.hostel?.name;
  const [requests, setRequests] = useState([]);
  const [tab, setTab] = useState('pending');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const request = useRef(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [decision, setDecision] = useState('approved');
  const [remarks, setRemarks] = useState('');
  const [saveError, setSaveError] = useState('');

  const fetchRequests = async () => {
    const revision = ++request.current;
    setLoading(true);
    setLoadError('');
    try {
      const res = await wardenAPI.getRoomRequests({});
      if (revision === request.current) {
        const updated = res.data?.data || [];
        setRequests(updated);
        return updated;
      }
    } catch (err) {
      if (revision === request.current) {
        setRequests([]);
        setLoadError(err.message || 'Unable to load room requests.');
      }
    } finally {
      if (revision === request.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
    return () => { request.current++; };
  }, []);

  const openReview = record => {
    setSelectedRequest(record);
    setDecision('approved');
    setRemarks('');
    setSaveError('');
    setDialogOpen(true);
  };

  // Pending work: longest waiting first. Everything else: newest first.
  const ordered = requests.filter(row => inTab(row, tab)).sort((a, b) =>
    (tab === 'pending' ? 1 : -1) * (moment(a.requested_at) - moment(b.requested_at)));
  const view = useTableView(ordered, [
    { key: 'resident', label: 'Resident', type: 'text', get: nameOf },
    { key: 'type', label: 'Room type', type: 'choice', get: row => row.Room?.RoomType?.name },
    { key: 'requested', label: 'Requested date', type: 'date', get: row => row.requested_at },
  ], { searchText: row => [nameOf(row), row.Student?.roll_number, row.Room?.room_number].join(' ') });

  const handleDecisionSubmit = async () => {
    if (selectedRequest?.status !== 'pending' || !canDecide || processing) return;
    setSaveError('');
    setProcessing(true);
    try {
      await wardenAPI.updateRoomRequest(selectedRequest.id, { decision, remarks });
      message.success(`Request ${decision} successfully`);
      setDialogOpen(false);
      setRemarks('');
      const updated = await fetchRequests();
      if (decision === 'approved' && Array.isArray(updated)) {
        const waiting = new Set(updated.filter(row => row.status === 'pending' && row.id !== selectedRequest.id).map(row => row.id));
        const next = view.rows.find(row => waiting.has(row.id));
        if (next) openReview(updated.find(row => row.id === next.id));
      }
    } catch (err) {
      setSaveError(err.message || 'Could not save the room decision.');
    } finally {
      setProcessing(false);
    }
  };

  const ready = !loading && !loadError;
  const columns = [
    { title: 'Resident', key: 'student', width: 260,
      render: (_, row) => <RequestPerson studentId={row.student_id} name={nameOf(row)} meta={row.Student?.roll_number || 'No roll number'} /> },
    { title: 'Room asked for', key: 'room', width: 180,
      render: (_, row) => <><strong>Room {row.Room?.room_number}</strong><span className="request-sub">{row.Room?.RoomType?.name}</span></> },
    { title: 'Beds now', key: 'beds', width: 210, render: (_, row) => <Beds room={row.Room} asking={row.status === 'pending'} /> },
    tab === 'pending'
      ? { title: 'Waiting', key: 'waiting', width: 110, render: (_, row) => <Waiting since={row.requested_at} /> }
      : { title: 'Requested', key: 'requested', width: 130, render: (_, row) => moment(row.requested_at).format('D MMM YYYY') },
    ...(tab === 'all' ? [{ title: 'Status', key: 'status', width: 120, render: (_, row) => statusTag(row.status) }] : []),
    { title: 'Actions', key: 'action', align: 'right', width: 110,
      render: (_, row) => <Button size="small"
        aria-label={`Review room request for ${nameOf(row)}`} onClick={() => openReview(row)}>
        {row.status === 'pending' && canDecide ? 'Review' : 'View'}
      </Button> },
  ];

  const pending = canDecide && selectedRequest?.status === 'pending';

  return (
    <ConfigProvider>
      <RequestDesk title="Room Requests" description="Residents asking to be allotted a room." scope={hostel}
        tabsLabel="Room request status" tab={tab} onTab={setTab}
        tabs={TABS.map(entry => ({ ...entry, count: ready ? requests.filter(row => inTab(row, entry.key)).length : undefined }))}>
        {loadError && <WorkspaceAlert type="error" title={loadError} showIcon />}
        <TableFilters view={view} searchLabel="Search room requests" searchPlaceholder="Name, roll number or room"
          actions={<Button icon={<RefreshCw size={16} />} onClick={fetchRequests} loading={loading}>Refresh</Button>} />
        <RegisterTable rowKey="id" columns={columns} dataSource={ready ? view.rows : []} loading={loading}
          onRowClick={openReview} scroll={{ x: 790 }} filtering={view.filtering}
          pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
          emptyText={loadError ? 'Room requests could not be loaded' : tab === 'pending' ? 'Nothing is waiting on you.' : 'No room requests in this group.'}
          noMatchText="No room requests match these filters." />
      </RequestDesk>

      <RequestReviewDialog
        title="Room request"
        open={dialogOpen} busy={processing} onClose={() => setDialogOpen(false)}
        person={selectedRequest && <RequestPerson studentId={selectedRequest.student_id} name={nameOf(selectedRequest)} meta={selectedRequest.Student?.roll_number} />}
        hostel={hostel}
        status={selectedRequest && statusTag(selectedRequest.status)}
        actions={pending && <Button type="primary" danger={decision !== 'approved'} loading={processing} onClick={handleDecisionSubmit}>
          {decision === 'approved' ? 'Approve & next' : decision === 'rejected' ? 'Confirm rejection' : 'Cancel request'}
        </Button>}>
        {selectedRequest && <>
          <div className="room-ask">
            <div>
              <small>Room asked for</small>
              <strong>Room {selectedRequest.Room?.room_number}</strong>
              <small>{selectedRequest.Room?.RoomType?.name}</small>
            </div>
            <Beds room={selectedRequest.Room} asking={selectedRequest.status === 'pending'} />
          </div>
          {selectedRequest.status !== 'pending' && <div><strong className="request-review-label">Warden remarks</strong>
            <p className="request-review-note">{selectedRequest.remarks || 'No remarks recorded.'}</p>
          </div>}
          {pending && <div className="room-decision">
            <div>
              <strong className="request-review-label">Warden decision</strong>
              <Radio.Group aria-label="Warden decision" optionType="button" value={decision} disabled={processing}
                onChange={event => setDecision(event.target.value)}
                options={[{ value: 'approved', label: 'Approve and allot' }, { value: 'rejected', label: 'Reject' }, { value: 'cancelled', label: 'Cancel request' }]} />
              {decision === 'approved' && <p className="request-review-note">Approving assigns the resident to this room.</p>}
            </div>
            <div>
              <label htmlFor="room-request-remarks">Warden remarks</label>
              <Input.TextArea id="room-request-remarks" rows={3} disabled={processing} value={remarks}
                onChange={event => setRemarks(event.target.value)} />
            </div>
            {saveError && <WorkspaceAlert type="error" showIcon title={saveError} />}
          </div>}
        </>}
      </RequestReviewDialog>
    </ConfigProvider>
  );
};

export default RoomRequests;
