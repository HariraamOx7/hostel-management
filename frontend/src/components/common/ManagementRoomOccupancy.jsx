import React, { useCallback, useEffect, useState } from 'react';
import { Spin } from 'antd';
import Alert from './WorkspaceAlert';
import api from '../../services/api';
import RoomOccupancyAnalysis from './RoomOccupancyAnalysis';
import WorkspacePageHeader from './WorkspacePageHeader';
import { adminAPI } from '../../services/api';
import { adminRoomAssignment } from '../admin/AdminDashboard';
import { usePermissions } from '../../context/PermissionContext';

export default function ManagementRoomOccupancy({ role }) {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');
  const { can } = usePermissions();
  const refresh = useCallback(async signal => {
    try {
      const response = await api.get('/oversight/room-occupancy', { params: { summary: 1 }, signal });
      setStats(response.data.data);
      setError('');
    } catch (error) {
      if (!signal?.aborted) setError(error.response?.data?.message || 'Unable to load room occupancy.');
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);
  const fetchDetails = useCallback(params => api.get('/oversight/room-occupancy', { params }), []);
  const edit = role === 'admin' && can('admin-rooms', 'edit');
  if (!stats) return error ? <Alert type="error" showIcon message={error} /> : <Spin />;
  return <section className="module-page" aria-labelledby="room-occupancy-page">
    <WorkspacePageHeader id="room-occupancy-page" title="Room Occupancy" description="Choose a room to see who is in it, or to assign a free bed." />
    {error && <Alert type="error" showIcon message={error} />}
    <RoomOccupancyAnalysis stats={stats} showHostelBreakdown title="Floors and rooms" defaultTab="map"
      fetchRoomDetails={fetchDetails} setRoomAvailability={edit ? adminAPI.setRoomAvailability : null}
      setRoomCategories={edit ? adminAPI.setRoomCategories : null}
      assignment={role === 'admin' && can('room-allotment', 'create') ? adminRoomAssignment : null}
      onRoomsChanged={() => refresh()} />
  </section>;
}
