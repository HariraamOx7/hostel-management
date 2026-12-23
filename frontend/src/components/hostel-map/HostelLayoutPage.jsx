import React from 'react';
import { Button } from 'antd';
import { Layers, PencilRuler } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { usePermissions } from '../../context/PermissionContext';
import { adminRoomAssignment } from '../admin/AdminDashboard';
import WorkspacePageHeader from '../common/WorkspacePageHeader';
import { wardenRoomAssignment } from '../warden/WardenDashboard';
import HostelMap from './HostelMap';
import EditButton from '../common/EditButton';

const ABOUT = {
  parent: 'See where your child lives. Other residents are not named.',
  warden: 'Hover over a room for a summary, or click it to assign a resident.',
  admin: 'Hover over a room for a summary, or click it to assign a resident.',
};

// `hostelId` fixes the hostel; without it the server offers the ones this role may see.
export default function HostelLayoutPage({ role, hostelId }) {
  const { can } = usePermissions();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const openEditor = () => {
    const search = new URLSearchParams(params);
    search.set('tab', 'layout');
    search.set('from', 'hostel-layout');
    navigate({ pathname: '/create-room', search: search.toString() });
  };
  const assignment = can('room-allotment', 'create') ? { admin: adminRoomAssignment, warden: wardenRoomAssignment }[role] : null;
  return <section className="module-page">
    <WorkspacePageHeader title="Hostel Layout" icon={Layers}
      description={ABOUT[role] || 'Hover over a room for a summary. Click it for residents and complaints.'}>
      {role === 'warden' && can('warden-rooms', 'edit') && <EditButton onClick={openEditor}>Edit layout</EditButton>}
    </WorkspacePageHeader>
    <HostelMap hostelId={hostelId} staff={role !== 'parent'} viewer={role} chooseHostel={!hostelId} assignment={assignment}
      emptyReason={role === 'warden' ? 'Use Edit layout to place them.' : undefined}
      complaintsLink={role === 'warden' && can('complaint-management')
        ? room => room.complaints.length > 0 && { to: '/complaints', label: 'Review these in Student Complaints' } : undefined} />
  </section>;
}
