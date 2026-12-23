import React, { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import BulkRoomCreator from '../common/BulkRoomCreator';
import { useAuth } from '../../context/AuthContext';
import { useWardenHostelName } from './WardenWorkspace';
import WardenRoomTemplates from './WardenRoomTemplates';
import RoomLayoutEditor from './room-layout/RoomLayoutEditor';
import './CreateRoom.css';

export default function CreateRoom() {
  const { user } = useAuth();
  const hostelName = useWardenHostelName();
  const [params] = useSearchParams();
  const editingLayout = params.get('tab') === 'layout';
  const directoryParams = new URLSearchParams(params);
  directoryParams.delete('tab');
  const editorParams = new URLSearchParams(directoryParams);
  editorParams.set('tab', 'layout');

  useEffect(() => { window.scrollTo(0, 0); }, [editingLayout]);

  if (editingLayout) return <RoomLayoutEditor hostelName={hostelName} backTo={{ pathname: '/create-room', search: directoryParams.toString() }}
    extraActions={user?.role !== 'admin' && <WardenRoomTemplates />} />;

  return <div className="module-page manage-rooms-page">
    <WorkspaceContextHeader title="Manage Rooms" headingAs="h1" scope={hostelName}
      description={hostelName ? `Create, organize, and manage rooms in ${hostelName}.` : 'Create, organize, and manage hostel rooms.'} />
    <BulkRoomCreator isAdmin={user?.role === 'admin'} showRooms />
    <Link className="manage-rooms-editor-link" to={{ pathname: '/create-room', search: editorParams.toString() }}>Room Layout Editor</Link>
  </div>;
}
