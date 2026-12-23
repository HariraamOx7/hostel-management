import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ConfigProvider, Input, Tag } from 'antd';
import { RefreshCw } from 'lucide-react';
import moment from 'moment';
import { RequestPanel } from '../common/RequestQueue';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import RequestActions from '../common/RequestActions';
import RequestReviewDialog from '../common/RequestReviewDialog';
import ComplaintPhotos from '../common/ComplaintPhotos';
import { useScopeDraft, useWorkspaceScope } from '../common/WorkspaceScope';
import { PermissionButton as Button } from '../common/PermissionControls';
import RegisterTable from '../common/table/RegisterTable';
import TableFilters from '../common/table/TableFilters';
import useTableView from '../common/table/useTableView';
import Alert from '../common/WorkspaceAlert';
import { message } from '../common/workspaceFeedback';
import StatusTabs from '../ui/StatusTabs';
import { useAuth } from '../../context/AuthContext';
import { usePermissions } from '../../context/PermissionContext';
import { wardenAPI } from '../../services/api';
import StudentNameLink from './StudentNameLink';
import './ComplaintManagement.css';

const STATUS = {
  submitted: { color: 'warning', label: 'New' },
  in_progress: { color: 'blue', label: 'In progress' },
  resolved: { color: 'success', label: 'Solved' },
  closed: { color: 'default', label: 'Closed' },
};
const isOpen = row => ['submitted', 'in_progress'].includes(row.status);
const GROUPS = [
  { key: 'open', label: 'Open', has: isOpen },
  { key: 'submitted', label: 'New', has: row => row.status === 'submitted', urgent: true },
  { key: 'in_progress', label: 'In progress', has: row => row.status === 'in_progress' },
  { key: 'resolved', label: 'Solved', has: row => row.status === 'resolved' },
  { key: 'closed', label: 'Closed', has: row => row.status === 'closed' },
  { key: 'all', label: 'All', has: () => true },
];
const CATEGORY = { room: 'Room / Allotment', mess: 'Mess & Dining', facility: 'Facility', maintenance: 'Maintenance', discipline: 'Discipline', other: 'Other' };
const PRIORITY = { urgent: 'Urgent', high: 'High', medium: 'Medium', low: 'Low' };
const RANK = { urgent: 3, high: 2, medium: 1, low: 0 };
// Statuses that end a complaint, each with the note the server requires.
const ENDINGS = {
  resolved: { start: 'Mark as solved', confirm: 'Confirm solved', field: 'What was done?' },
  closed: { start: 'Close complaint', confirm: 'Confirm close', field: 'Why is it being closed?' },
};

const nameOf = row => row.Student?.userName || `Resident #${row.student_id}`;
const when = value => moment(value).format('DD MMM YYYY, h:mm A');
const age = row => {
  const days = moment().startOf('day').diff(moment(row.createdAt).startOf('day'), 'days');
  return days < 1 ? 'Raised today' : `${days} ${days === 1 ? 'day' : 'days'} open`;
};
const statusTag = status => <Tag color={STATUS[status]?.color} className={status === 'submitted' ? 'request-pending-tag' : undefined}>
  {STATUS[status]?.label || status}
</Tag>;

// Open work: most urgent, then longest waiting. Finished work: newest first.
const byUrgency = (a, b) => (isOpen(b) - isOpen(a))
  || (isOpen(a) ? (RANK[b.priority] ?? 0) - (RANK[a.priority] ?? 0) || moment(a.createdAt) - moment(b.createdAt)
    : moment(b.createdAt) - moment(a.createdAt));

const words = value => String(value || '').replace(/_/g, ' ').replace(/^./, letter => letter.toUpperCase());

function history(complaint) {
  const steps = [{ key: 'raised', title: 'Raised', at: complaint.createdAt, actor: complaint.Student?.userName }];
  let previous = 'submitted';
  (complaint.events || []).forEach((event, index) => {
    const title = event.status === previous ? 'Note added'
      : event.status === 'submitted' ? 'Reopened'
        : event.status === 'in_progress' ? 'Work started'
          : STATUS[event.status]?.label || words(event.status);
    steps.push({ key: index, title, at: event.at, actor: event.actor, note: event.note });
    previous = event.status;
  });
  return steps.sort((a, b) => moment(a.at) - moment(b.at));
}

const ComplaintManagement = () => {
  const scope = useWorkspaceScope();
  const { user } = useAuth();
  const { can } = usePermissions();
  const canEdit = can('complaint-management', 'edit');
  const hostel = scope?.name || user?.hostel?.name;
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const requested = params.get('status');
  const group = GROUPS.find(entry => entry.key === requested) || GROUPS[0];
  const [selected, setSelected] = useState(null);
  const [showModal, setShowModal] = useState(false);
  const [ending, setEnding] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [historyError, setHistoryError] = useState(false);
  const request = useRef(0);
  const reviewing = useRef(null);
  useScopeDraft(showModal && Boolean(note.trim()), busy);

  const fetchComplaints = useCallback(async () => {
    const sequence = ++request.current;
    setLoading(true);
    setError('');
    try {
      const response = await wardenAPI.getComplaints({});
      if (sequence === request.current) setComplaints(response.data.data || []);
    } catch (failure) {
      if (sequence === request.current) setError(failure.message || 'Could not load complaints.');
    } finally {
      if (sequence === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => { fetchComplaints(); return () => { request.current++; }; }, [fetchComplaints]);

  const setGroup = key => {
    const next = new URLSearchParams(params);
    if (key === 'open') next.delete('status');
    else next.set('status', key);
    setParams(next);
  };

  async function review(complaint) {
    reviewing.current = complaint.id;
    setSelected(complaint);
    setEnding('');
    setNote('');
    setSaveError('');
    setHistoryError(false);
    setShowModal(true);
    try {
      const response = await wardenAPI.getComplaints({ id: complaint.id });
      const full = (response.data.data || []).find(row => row.id === complaint.id);
      if (reviewing.current === complaint.id && full) setSelected(full);
    } catch {
      if (reviewing.current === complaint.id) setHistoryError(true);
    }
  }

  async function save(status) {
    if (!canEdit || !selected || busy) return;
    setSaveError('');
    setBusy(true);
    try {
      await wardenAPI.updateComplaint(selected.id, ENDINGS[status] ? { status, resolution: note.trim() } : { status });
      message.success(`Complaint #${selected.id}: ${STATUS[status].label.toLowerCase()}`);
      setShowModal(false);
      setNote('');
      fetchComplaints();
    } catch (failure) {
      setSaveError(failure.message || 'Could not save this complaint.');
    } finally {
      setBusy(false);
    }
  }

  const ready = !loading && !error;
  const ordered = [...complaints].filter(group.has).sort(byUrgency);
  const view = useTableView(ordered, [
    { key: 'resident', label: 'Resident', type: 'text', get: nameOf },
    { key: 'category', label: 'Category', type: 'choice', get: row => CATEGORY[row.category] || row.category },
    { key: 'priority', label: 'Priority', type: 'choice', get: row => PRIORITY[row.priority] || row.priority },
    { key: 'raised', label: 'Raised date', type: 'date', get: row => row.createdAt },
  ], { searchText: row => [nameOf(row), row.Student?.roll_number, row.subject, `CMP-${row.id}`, row.Room && `Room ${row.Room.room_number}`].join(' ') });

  const columns = [
    { title: 'Resident', key: 'resident', render: (_, row) => <>
      <strong><StudentNameLink studentId={row.student_id}>{nameOf(row)}</StudentNameLink></strong>
      {row.Student?.roll_number && <div className="complaint-meta">{row.Student.roll_number}</div>}
    </> },
    { title: 'Complaint', dataIndex: 'subject', render: (subject, row) => <>
      <strong>{subject}</strong>
      <div className="complaint-meta">#CMP-{row.id}{row.Room ? `, Room ${row.Room.room_number}` : ''}, {isOpen(row) ? age(row) : moment(row.createdAt).format('DD MMM YYYY')}</div>
    </> },
    { title: 'Category', dataIndex: 'category', render: value => CATEGORY[value] || value || '—' },
    { title: 'Priority', dataIndex: 'priority', render: value => <Tag color={value === 'urgent' ? 'error' : value === 'high' ? 'warning' : 'default'}>{PRIORITY[value] || '—'}</Tag> },
    { title: 'Status', dataIndex: 'status', render: statusTag },
    { title: 'Actions', key: 'actions', width: 120, align: 'right',
      render: (_, row) => <RequestActions reviewLabel={`Review complaint #${row.id}`} onReview={() => review(row)} /> },
  ];

  const open = selected && isOpen(selected);
  const actions = canEdit && open && (ending ? <>
    <Button disabled={busy} onClick={() => { setEnding(''); setNote(''); }}>Back</Button>
    <Button permissionAction="edit" type="primary" loading={busy} disabled={!note.trim()} onClick={() => save(ending)}>{ENDINGS[ending].confirm}</Button>
  </> : <>
    <Button permissionAction="edit" disabled={busy} onClick={() => setEnding('closed')}>{ENDINGS.closed.start}</Button>
    {selected.status === 'submitted' && <Button permissionAction="edit" loading={busy} onClick={() => save('in_progress')}>Start work</Button>}
    <Button permissionAction="edit" type="primary" disabled={busy} onClick={() => setEnding('resolved')}>{ENDINGS.resolved.start}</Button>
  </>);

  return (
    <ConfigProvider>
      <div className="module-page">
        <section className="request-queue">
          <WorkspaceContextHeader title="Student Complaints" description="Review, track, and resolve hostel complaints." scope={hostel} headingAs="h1" />
          <StatusTabs label="Complaint status" value={group.key} onChange={setGroup}
            tabs={GROUPS.map(entry => ({ key: entry.key, label: entry.label, urgent: entry.urgent,
              count: ready ? complaints.filter(entry.has).length : undefined }))} />
          <RequestPanel title={group.key === 'all' ? 'All complaints' : `${group.label} complaints`} count={ready ? view.rows.length : undefined} padded>
            {error && <Alert type="error" showIcon title={error} />}
            <TableFilters view={view} searchLabel="Search complaints" searchPlaceholder="Name, roll number, room or subject"
              actions={<Button icon={<RefreshCw size={16} />} onClick={fetchComplaints} loading={loading}>Refresh</Button>} />
            <RegisterTable rowKey="id" columns={columns} dataSource={ready ? view.rows : []} loading={loading}
              onRowClick={review} scroll={{ x: 760 }} filtering={view.filtering}
              pagination={{ pageSize: 10, showSizeChanger: false, hideOnSinglePage: true }}
              emptyText={error ? 'Complaints unavailable' : group.key === 'open' ? 'Nothing is waiting on you.' : 'No complaints in this group.'}
              noMatchText="No complaints match these filters." />
          </RequestPanel>
        </section>

        <RequestReviewDialog
          title={selected ? selected.subject : 'Review complaint'}
          open={showModal} busy={busy} onClose={() => { reviewing.current = null; setShowModal(false); }}
          status={selected && <div className="complaint-head">
            {statusTag(selected.status)}
            <Tag color={selected.priority === 'urgent' ? 'error' : selected.priority === 'high' ? 'warning' : 'default'}>{PRIORITY[selected.priority] || selected.priority} priority</Tag>
            <span>#CMP-{selected.id}{open ? `, ${age(selected).toLowerCase()}` : ''}</span>
          </div>}
          actions={actions || undefined}>
          {selected && (
            <div className="complaint-review">
              {saveError && <Alert type="error" showIcon title={saveError} />}
              <dl className="complaint-facts">
                <div><dt>Resident</dt><dd><StudentNameLink studentId={selected.student_id}>{nameOf(selected)}</StudentNameLink>
                  {selected.Student?.roll_number && <small>{selected.Student.roll_number}</small>}</dd></div>
                <div><dt>Hostel</dt><dd>{hostel || '—'}</dd></div>
                {selected.Room && <div><dt>Room</dt><dd>{selected.Room.room_number}</dd></div>}
                <div><dt>Category</dt><dd>{CATEGORY[selected.category] || selected.category}</dd></div>
                <div><dt>Raised</dt><dd>{moment(selected.createdAt).format('DD MMM YYYY')}<small>{moment(selected.createdAt).format('h:mm A')}</small></dd></div>
              </dl>
              <section>
                <h3>What the resident reported</h3>
                <p className="complaint-description">{selected.description}</p>
              </section>
              {Array.isArray(selected.photos) && selected.photos.length > 0 && (
                <section>
                  <h3>Attached photos</h3>
                  <ComplaintPhotos role="warden" complaint={selected} />
                </section>
              )}
              {selected.resolution && <section>
                <h3>Resolution</h3>
                <p className="complaint-description is-resolution">{selected.resolution}</p>
              </section>}
              {ending && <section>
                <h3><label htmlFor="complaint-note">{ENDINGS[ending].field}</label></h3>
                <Input.TextArea id="complaint-note" rows={4} autoFocus disabled={busy} value={note} onChange={event => setNote(event.target.value)} />
                <p className="complaint-meta">Required. The resident can read this.</p>
              </section>}
              <section>
                <h3>History</h3>
                {historyError && <p className="complaint-meta">Earlier steps could not be loaded.</p>}
                <ol className="complaint-history">
                  {history(selected).map(step => <li key={step.key}>
                    <strong>{step.title}</strong>
                    <span className="complaint-meta">{when(step.at)}{step.actor ? ` by ${step.actor}` : ''}</span>
                    {step.note && <p>{step.note}</p>}
                  </li>)}
                </ol>
              </section>
            </div>
          )}
        </RequestReviewDialog>
      </div>
    </ConfigProvider>
  );
};

export default ComplaintManagement;
