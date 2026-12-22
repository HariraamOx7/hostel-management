import { useEffect, useState } from 'react';
import { Alert, Button, Skeleton } from 'antd';
import SidePanel from '../common/SidePanel';
import StudentProfileContent from './StudentProfileContent';
import { usePermissions } from '../../context/PermissionContext';
import { wardenAPI } from '../../services/api';
import './StudentNameLink.css';

function ProfileBody({ studentId }) {
  const [state, setState] = useState({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setState({});
    wardenAPI.getStudents({ include: 'staff' })
      .then(({ data }) => {
        const student = (data.data || []).find(row => Number(row.userId ?? row.id) === Number(studentId));
        if (active) setState(student ? { student } : { error: 'This student is not in the current resident list.' });
      })
      .catch(error => { if (active) setState({ error: error.response?.data?.message || 'Could not load the student profile.' }); });
    return () => { active = false; };
  }, [studentId, attempt]);

  if (state.error) return <Alert type="error" showIcon title={state.error} action={<Button onClick={() => setAttempt(value => value + 1)}>Retry</Button>} />;
  if (!state.student) return <Skeleton active />;
  return <StudentProfileContent key={studentId} student={state.student}
    hostelName={state.student.hostel_name || state.student.Hostel?.name} />;
}

// A student's name that opens their profile in a side panel. Roles without
// access to resident profiles see plain text.
export default function StudentNameLink({ studentId, children }) {
  const { can } = usePermissions();
  const [open, setOpen] = useState(false);
  if (!studentId || !can('students', 'view')) return children;
  // Events from the panel bubble through the React tree; keep them off clickable rows.
  return <span onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
    <button type="button" className="student-name-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>{children}</button>
    {open && <SidePanel open title="Student profile" width="min(1160px, 92vw)" zIndex={1100}
      className="warden-student-profile-modal" onCancel={() => setOpen(false)}
      footer={<Button type="primary" onClick={() => setOpen(false)}>Close profile</Button>}>
      <ProfileBody studentId={studentId} />
    </SidePanel>}
  </span>;
}
