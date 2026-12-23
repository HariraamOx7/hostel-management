import { withScreenPermission } from '../../auth/PermissionContext';
import { SectionTitle, Text } from '../../components/common/ReferenceDesign';
import React, { useState, useEffect, useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { wardenAPI } from '../../api/api';
import WardenPage, { ListState, StatTiles } from '../../components/warden/WardenPage';
import { InfoNote } from '../../components/warden/WardenUI';
import FloorPlan, { FloorTabs } from '../../components/rooms/FloorPlan';
import colors from '../../theme/colors';
import { floorSpaces, formatSlot, readLayout, roomsBySlot } from '../../../../shared/roomLayout.js';

const ViewLayoutScreen = () => {
  const [layout, setLayout] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [floorId, setFloorId] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadLayout = async () => {
    setError('');
    try {
      const [layoutRes, roomsRes] = await Promise.all([wardenAPI.getLayout(), wardenAPI.getRooms()]);
      setLayout(readLayout(layoutRes.data.data));
      setRooms((roomsRes.data.data || []).filter(room => room.is_active !== false));
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load the hostel layout.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { loadLayout(); }, []);

  const slots = useMemo(() => roomsBySlot(rooms), [rooms]);
  const floor = layout?.floors.find(item => item.id === floorId) || layout?.floors[0];
  const spaces = floor ? floorSpaces(floor).filter(space => space.type === 'room') : [];
  const placed = spaces.filter(space => slots[formatSlot(floor.id, space.id)]).length;

  const describeRoom = space => {
    const room = slots[formatSlot(floor.id, space.id)];
    if (!room) return { text: '–', tone: 'unavailable', label: 'No room placed here' };
    const used = Number(room.occupancy?.occupied ?? room.occupancy_count) || 0;
    const capacity = Number(room.occupancy?.capacity ?? room.RoomType?.capacity) || 0;
    const closed = room.availability === 'unavailable';
    const full = capacity > 0 && used >= capacity;
    const detail = closed ? 'Closed' : full ? 'Full' : `${used}/${capacity || '–'}`;
    return { text: String(room.room_number), detail, tone: closed ? 'unavailable' : full ? 'full' : 'open', label: `Room ${room.room_number}, ${detail}` };
  };

  return <WardenPage title="Hostel layout" refreshing={false} onRefresh={loadLayout}>
    <ListState loading={loading} error={error} onRetry={loadLayout} empty={!floor}
      emptyTitle="No layout saved yet" emptyBody="Create the hostel layout in the web app under Manage Rooms → Room Layout Editor.">
      {floor && <>
        <FloorTabs floors={layout.floors} value={floor.id} onChange={setFloorId} />
        <StatTiles items={[['Floors', layout.floors.length], ['Room spaces', spaces.length], ['Rooms placed', placed, 'primary']]} />
        <SectionTitle title={floor.name} />
        <View style={styles.card}>
          <Text style={styles.key}>1/2 means one of two beds is taken. A dash means no room is placed there.</Text>
          <FloorPlan floor={floor} describeRoom={describeRoom} />
        </View>
        <InfoNote>To change the shape or place rooms, use Manage Rooms → Room Layout Editor in the web app. Changes appear here after saving.</InfoNote>
      </>}
    </ListState>
  </WardenPage>;
};

const styles = StyleSheet.create({
  card: { backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 16, padding: 14, gap: 12 },
  key: { fontSize: 13, color: colors.mutedText },
});

export default withScreenPermission(ViewLayoutScreen, 'warden-rooms');
