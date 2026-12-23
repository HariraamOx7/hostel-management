import React from 'react';
import { Layers } from 'lucide-react';
import { usePermissions } from '../../context/PermissionContext';
import { adminRoomAssignment } from '../admin/AdminDashboard';
import WorkspacePageHeader from '../common/WorkspacePageHeader';
import { wardenRoomAssignment } from '../warden/WardenDashboard';
import HostelMap from './HostelMap';

const ABOUT = {
  parent: 'See where your child lives. Other residents are not named.',
  warden: 'Hover over a room for a summary. Click it to see everything and to assign a resident.',
  admin: 'Hover over a room for a summary. Click it to see everything and to assign a resident.',
};

// `hostelId` fixes the hostel; without it the server offers the ones this role may see.
export default function HostelLayoutPage({ role, hostelId }) {
  const { can } = usePermissions();
  const assignment = can('room-allotment', 'create') ? { admin: adminRoomAssignment, warden: wardenRoomAssignment }[role] : null;
  return <section className="module-page">
    <WorkspacePageHeader title="Hostel Layout" icon={Layers}
      description={ABOUT[role] || 'Hover over a room for a summary. Click it for residents and complaints.'} />
    <HostelMap hostelId={hostelId} staff={role !== 'parent'} viewer={role} chooseHostel={!hostelId} assignment={assignment}
      emptyReason={role === 'warden' ? 'Add them in Manage Rooms, under Room Layout Editor.' : undefined}
      complaintsLink={role === 'warden' && can('complaint-management')
        ? room => room.complaints.length > 0 && { to: '/complaints', label: 'Review these in Student Complaints' } : undefined} />
  </section>;
}
