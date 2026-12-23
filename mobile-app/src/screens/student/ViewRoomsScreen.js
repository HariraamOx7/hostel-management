import TouchableOpacity from '../../components/common/Touchable';
import { withScreenPermission } from '../../auth/PermissionContext';
import { Text } from "../../components/common/ReferenceDesign";
import colors from '../../theme/colors';
import React, { useEffect, useMemo, useState, useCallback } from "react";
import { View, ScrollView, ActivityIndicator, StyleSheet, Modal, Image } from 'react-native';
import { AppAlert } from '../../utils/appAlert';
import { SafeAreaView } from "react-native-safe-area-context";
import { X, ChevronRight, Users, User as UserIcon } from 'lucide-react-native';
import { studentAPI } from "../../api/api";
import Header from '../../components/student/StudentHeader';
import FloorPlan, { FloorTabs } from '../../components/rooms/FloorPlan';
import { formatSlot, parseSlot, readLayout, roomsBySlot } from '../../../../shared/roomLayout.js';

const ViewRoomsScreen = ({ navigation }) => {
  const [loading, setLoading] = useState(true);
  const [layout, setLayout] = useState(null);
  const [rooms, setRooms] = useState([]);
  const [floorId, setFloorId] = useState(null);
  const [myRoomId, setMyRoomId] = useState(null);
  const [myRequests, setMyRequests] = useState([]);
  const [hasActiveAllotment, setHasActiveAllotment] = useState(false);
  
  const [selectedRoom, setSelectedRoom] = useState(null);
  const [occupants, setOccupants] = useState([]);
  const [occupantsLoading, setOccupantsLoading] = useState(false);
  const [requestingRoomId, setRequestingRoomId] = useState(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [layoutRes, roomsRes, requestsRes, profileRes] = await Promise.all([
        studentAPI.getLayout(),
        studentAPI.getRooms(),
        studentAPI.getMyRoomRequests(),
        studentAPI.getProfile(),
      ]);

      setLayout(readLayout(layoutRes.data?.data));
      setRooms(roomsRes.data?.data || []);
      setMyRequests(requestsRes.data?.data || []);
      const allotment = profileRes.data?.data?.tbl_RoomAllotments?.[0];
      setHasActiveAllotment(!!allotment);
      setMyRoomId(allotment?.room_id ?? null);
    } catch (err) {
      console.error("Fetch Error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const slots = useMemo(() => roomsBySlot(rooms), [rooms]);
  // Open on the student's own floor when their room is on the plan.
  const myFloorId = parseSlot(rooms.find(room => room.id === myRoomId)?.layout_slot)?.floorId;
  const floor = layout?.floors.find(item => item.id === (floorId ?? myFloorId)) || layout?.floors[0];
  const isRequested = room => myRequests.some(request => request.room_id === room?.id && request.status === 'pending');

  const describeRoom = space => {
    const room = slots[formatSlot(floor.id, space.id)];
    if (!room) return { text: '–', tone: 'unavailable', label: 'Not available' };
    const capacity = room.RoomType?.capacity || 0;
    const mine = room.id === myRoomId;
    const requested = isRequested(room);
    const full = room.occupancy_count >= capacity;
    const taken = `${room.occupancy_count}/${capacity}`;
    return {
      text: String(room.room_number), detail: mine ? 'Yours' : requested ? 'Asked' : full ? 'Full' : taken,
      tone: mine || requested ? 'mine' : full ? 'full' : 'open', onPress: () => handleRoomClick(room),
      label: `Room ${room.room_number}, ${mine ? 'your room' : requested ? 'requested' : full ? 'full' : `${room.occupancy_count} of ${capacity} beds taken`}`,
    };
  };

  const handleRoomClick = async (room) => {
    setSelectedRoom(room);
    setOccupantsLoading(true);
    try {
      const res = await studentAPI.getRoomOccupants(room.id);
      setOccupants(res.data?.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setOccupantsLoading(false);
    }
  };

  const handleRequestRoom = async (roomId) => {
    setRequestingRoomId(roomId);
    try {
      await studentAPI.requestRoom({ room_id: roomId, is_change_request: hasActiveAllotment });
      AppAlert.alert("Success", "Room request submitted.");
      setSelectedRoom(null);
      loadData();
    } catch (err) {
      AppAlert.alert("Error", err.response?.data?.message || "Booking failed.");
    } finally {
      setRequestingRoomId(null);
    }
  };

  if (loading) return <View style={styles.center}><ActivityIndicator color={colors.primary} /><Text style={styles.loadingText}>Loading rooms…</Text></View>;

  return (
    <SafeAreaView style={styles.container} edges={['bottom', 'left', 'right']}>
      <Header title="Room details" back />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16 }}>
        
        {!floor ? <View style={styles.planCard}><Text style={styles.planTitle}>No room map yet</Text>
          <Text style={styles.planHint}>Your warden has not published the hostel layout.</Text></View> : <>
          <FloorTabs floors={layout.floors} value={floor.id} onChange={setFloorId} />
          <View style={styles.planCard}>
            <Text style={styles.planTitle}>{floor.name}</Text>
            <Text style={styles.planHint}>Tap a room to see it. 1/2 means one of two beds is taken. A dash means not available.</Text>
            <FloorPlan floor={floor} describeRoom={describeRoom} />
          </View>
        </>}
      </ScrollView>

      {/* Interaction Modal */}
      <RoomModal 
        visible={!!selectedRoom}
        room={selectedRoom}
        occupants={occupants}
        loading={occupantsLoading}
        isRequesting={requestingRoomId === selectedRoom?.id}
        hasRequested={isRequested(selectedRoom)}
        hasActiveAllotment={hasActiveAllotment}
        onClose={() => setSelectedRoom(null)}
        onConfirm={() => handleRequestRoom(selectedRoom.id)}
      />
    </SafeAreaView>
  );
};

/* ---------- SUB-COMPONENTS ---------- */

const RoomModal = ({ visible, room, occupants, loading, isRequesting, hasRequested, hasActiveAllotment, onClose, onConfirm }) => {
  if (!room) return null;
  const capacity = room.RoomType?.capacity || 1;
  const isFull = room.occupancy_count >= capacity;

  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <View>
                <Text style={styles.modalLabel}>INDEX</Text>
                <Text style={styles.modalTitle}>{room.room_number}</Text>
            </View>
            <TouchableOpacity onPress={onClose}><X color={colors.primaryDark} size={24} /></TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: 32 }} keyboardShouldPersistTaps="handled" style={styles.occupantList}>
            <Text style={styles.sectionTitle}><Users size={12} color={colors.primaryDark} /> OCCUPANTS</Text>
            {loading ? <ActivityIndicator /> : occupants.length === 0 ? <Text style={styles.emptyText}>EMPTY ROOM</Text> : 
              occupants.map(occ => (
                <View key={occ.user_id} style={styles.occCard}>
                  <View style={styles.occAvatar}>
                    {occ.profileImage ? <Image source={{uri: occ.profileImage}} style={styles.fullImg} /> : <UserIcon size={14} color={colors.primaryDark} />}
                  </View>
                  <View>
                    <Text style={styles.occName}>{occ.userName.toUpperCase()}</Text>
                    <Text style={styles.occRoll}>ROLL: {occ.roll_number || 'N/A'}</Text>
                  </View>
                </View>
              ))
            }
          </ScrollView>

          <View style={styles.modalFooter}>
             <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>CLASS</Text>
                <Text style={styles.infoVal}>{room.RoomType?.name.toUpperCase()}</Text>
             </View>
             <View style={styles.infoRow}>
                <Text style={styles.infoLabel}>BEDS AVAILABLE</Text>
                <Text style={[styles.infoVal, { color: isFull ? colors.danger : colors.success }]}>{capacity - room.occupancy_count} OF {capacity}</Text>
             </View>

             {hasRequested ? (
               <View style={styles.statusBanner}><Text style={styles.statusText}>ACTIVE REQUEST</Text></View>
             ) : isFull ? (
               <View style={[styles.statusBanner, { backgroundColor: colors.warning }]}><Text style={styles.statusText}>ROOM FULL</Text></View>
             ) : (
               <TouchableOpacity style={styles.bookingBtn} onPress={onConfirm} disabled={isRequesting}>
                 {isRequesting ? <ActivityIndicator color={colors.card} /> : <><ChevronRight color={colors.card} size={18} /><Text style={styles.bookingText}>{hasActiveAllotment ? 'REQUEST CHANGE' : 'INITIALIZE BOOKING'}</Text></>}
               </TouchableOpacity>
             )}
          </View>
        </View>
      </View>
    </Modal>
  );
};

/* ---------- STYLES ---------- */
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: 10, fontSize: 14, color: colors.mutedText },
  planCard: { gap: 8, marginTop: 8, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.card },
  planTitle: { fontSize: 16, fontWeight: '600', color: colors.text },
  planHint: { fontSize: 13, color: colors.mutedText },
  modalOverlay: { flex: 1, backgroundColor: colors.withOpacity(colors.primaryDark, 0.7), justifyContent: 'center', padding: 20 },
  modalContent: { backgroundColor: colors.card, borderWidth: 4, borderColor: colors.primaryDark },
  modalHeader: { padding: 20, flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.surface },
  modalLabel: { fontSize: 12, fontWeight: '800', color: colors.primary },
  modalTitle: { fontSize: 32, fontWeight: '900', color: colors.primaryDark },
  occupantList: { padding: 20, maxHeight: 300 },
  sectionTitle: { fontSize: 10, fontWeight: '900', color: colors.primaryDark, marginBottom: 15 },
  emptyText: { fontSize: 10, fontWeight: '800', color: colors.borderStrong },
  occCard: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12, padding: 10, borderWidth: 1, borderColor: colors.surface },
  occAvatar: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  fullImg: { width: '100%', height: '100%' },
  occName: { fontSize: 11, fontWeight: '900', color: colors.primaryDark },
  occRoll: { fontSize: 12, fontWeight: '700', color: colors.mutedText },
  modalFooter: { padding: 20, borderTopWidth: 1, borderTopColor: colors.surface },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10, borderBottomWidth: 1, borderBottomColor: colors.background, paddingBottom: 5 },
  infoLabel: { fontSize: 12, fontWeight: '800', color: colors.mutedText },
  infoVal: { fontSize: 10, fontWeight: '900', color: colors.primaryDark },
  bookingBtn: { backgroundColor: colors.buttonBackground, padding: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  bookingText: { color: colors.card, fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  statusBanner: { padding: 16, backgroundColor: colors.success, alignItems: 'center' },
  statusText: { color: colors.card, fontSize: 12, fontWeight: '900' }
});

export default withScreenPermission(ViewRoomsScreen, 'my-rooms');
