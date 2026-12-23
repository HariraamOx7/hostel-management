import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button, Card, Checkbox, Empty, Pagination, Progress, Select, Space, Tabs, Tag, Typography, Descriptions, Skeleton,
} from 'antd';
import Alert from './WorkspaceAlert';
import { Bar, Doughnut } from 'react-chartjs-2';
import { ArrowLeft, BedDouble, DoorOpen, Eye, Layers, UserPlus, Users } from 'lucide-react';
import SidePanel from './SidePanel';
import RoomAvailabilityModal, { RoomStatusBadges } from './RoomAvailabilityModal';
import RoomCategoryBar from './RoomCategoryBar';
import RoomOccupants from './RoomOccupants';
import OccupancyDrillFilters, { emptyDrillFilters } from './OccupancyDrillFilters';
import RoomOccupancyLists from './RoomOccupancyLists';
import FloorMap from './FloorMap';
import AssignResidentToRoomModal from './AssignResidentToRoomModal';
import StudentNameLink from '../warden/StudentNameLink';
import RegisterTable from '../common/table/RegisterTable';

const { Text } = Typography;

const BLUE = '#2454ed';
const SKY = '#6591ef';
const GOLD = '#f4b544';

const doughnutOptions = {
  cutout: '74%',
  maintainAspectRatio: false,
  plugins: { legend: { display: false } },
};

const stackedBarOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: { position: 'bottom', labels: { usePointStyle: true, padding: 14, font: { size: 12 } } },
  },
  scales: {
    x: { stacked: true, grid: { display: false } },
    y: { stacked: true, beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#f1f5f9' } },
  },
};

const statusTagColor = {
  full: 'blue',
  partial: 'cyan',
  empty: 'gold',
  unavailable: 'red',
};

const statusLabel = {
  full: 'Full',
  partial: 'Partial',
  empty: 'Empty',
  unavailable: 'Unavailable',
};

function computeSummaryFromHostels(hostels) {
  return hostels.reduce(
    (acc, h) => {
      acc.totalRooms += h.totalRooms || 0;
      acc.inactiveRooms += h.inactiveRooms || 0;
      acc.occupiedRooms += h.occupiedRooms || 0;
      acc.fullRooms += h.fullRooms || 0;
      acc.partiallyOccupiedRooms += h.partiallyOccupiedRooms || 0;
      acc.emptyRooms += h.emptyRooms || 0;
      acc.roomsWithVacancy += h.roomsWithVacancy || 0;
      acc.activeStudents += h.activeStudents || 0;
      acc.allottedStudents += h.allottedStudents || 0;
      acc.unallottedStudents += h.unallottedStudents || 0;
      acc.requiresBedUnallotted += h.requiresBedUnallotted || 0;
      acc.pendingRoomRequests += h.pendingRoomRequests || 0;
      return acc;
    },
    {
      totalRooms: 0,
      inactiveRooms: 0,
      occupiedRooms: 0,
      fullRooms: 0,
      partiallyOccupiedRooms: 0,
      emptyRooms: 0,
      roomsWithVacancy: 0,
      activeStudents: 0,
      allottedStudents: 0,
      unallottedStudents: 0,
      requiresBedUnallotted: 0,
      pendingRoomRequests: 0,
    }
  );
}

const RoomOccupancyAnalysis = ({
  stats,
  showHostelBreakdown = false,
  fetchRoomDetails,
  setRoomAvailability = null,
  setRoomCategories = null,
  assignment = null,
  onRoomsChanged = null,
  title = 'Room occupancy analysis',
  defaultTab = null,
}) => {
  const [availabilityRoom, setAvailabilityRoom] = useState(null);
  const [assignmentRoom, setAssignmentRoom] = useState(null);
  const [inspectedRoom, setInspectedRoom] = useState(null);
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [selectedRoomIds, setSelectedRoomIds] = useState([]);
  const [listRevision, setListRevision] = useState(0);
  const [activeTab, setActiveTab] = useState(null);
  const analysis = stats?.roomAnalysis;
  const byHostel = useMemo(() => analysis?.byHostel || [], [analysis]);
  const allTypes = useMemo(() => analysis?.byRoomType || [], [analysis]);
  const allBatches = useMemo(() => analysis?.byBatch || [], [analysis]);

  const [selectedHostelId, setSelectedHostelId] = useState('all');
  const [chartView, setChartView] = useState(showHostelBreakdown ? 'hostel' : 'type');
  const [drillOpen, setDrillOpen] = useState(false);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState('');
  const [drillRooms, setDrillRooms] = useState([]);
  const [compactDrill, setCompactDrill] = useState(() => window.innerWidth < 900);
  const [drillPage, setDrillPage] = useState(1);
  useEffect(() => {
    const resize = () => setCompactDrill(window.innerWidth < 900);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const drillRequest = useRef(0);
  const searchTimer = useRef(null);
  useEffect(() => () => clearTimeout(searchTimer.current), []);
  const [drillFilters, setDrillFilters] = useState(emptyDrillFilters);

  const activeHostelFilter = showHostelBreakdown && byHostel.length > 1 ? selectedHostelId : 'all';

  useEffect(() => {
    if (!showHostelBreakdown || activeHostelFilter !== 'all') {
      setChartView('type');
    }
  }, [showHostelBreakdown, activeHostelFilter]);

  const scopedSummary = useMemo(() => {
    if (activeHostelFilter !== 'all') {
      const match = byHostel.find((h) => String(h.hostelId) === String(activeHostelFilter));
      if (match) return match;
    }
    if (analysis?.summary) return analysis.summary;
    if (byHostel.length > 0) return computeSummaryFromHostels(byHostel);

    const totalRooms = stats?.totalRooms ?? 0;
    const occupiedRooms = stats?.occupiedRooms ?? 0;
    const emptyRooms = stats?.emptyRooms ?? stats?.availableRooms ?? 0;
    const fullRooms = stats?.fullRooms ?? 0;
    const partiallyOccupiedRooms = stats?.partiallyOccupiedRooms ?? Math.max(0, occupiedRooms - fullRooms);
    return {
      totalRooms,
      inactiveRooms: 0,
      occupiedRooms,
      fullRooms,
      partiallyOccupiedRooms,
      emptyRooms,
      roomsWithVacancy: stats?.roomsWithVacancy ?? (emptyRooms + partiallyOccupiedRooms),
      activeStudents: stats?.totalStudents ?? 0,
      allottedStudents: 0,
      unallottedStudents: 0,
      requiresBedUnallotted: 0,
      pendingRoomRequests: 0,
    };
  }, [activeHostelFilter, analysis, byHostel, stats]);

  const totalRooms = scopedSummary.totalRooms ?? 0;
  const occupiedRooms = scopedSummary.occupiedRooms ?? 0;
  const fullRooms = scopedSummary.fullRooms ?? 0;
  const partiallyOccupiedRooms = scopedSummary.partiallyOccupiedRooms ?? 0;
  const emptyRooms = scopedSummary.emptyRooms ?? scopedSummary.availableRooms ?? 0;
  const unavailableRooms = scopedSummary.unavailableRooms ?? 0;
  const roomsWithVacancy = scopedSummary.roomsWithVacancy ?? (emptyRooms + partiallyOccupiedRooms);
  const occupancyRate = scopedSummary.occupancyRate
    ?? scopedSummary.roomOccupancyRate
    ?? (totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0);

  const scopedTypes = useMemo(
    () => (activeHostelFilter === 'all' ? allTypes : allTypes.filter((t) => String(t.hostelId) === String(activeHostelFilter))),
    [activeHostelFilter, allTypes]
  );
  const scopedBatches = useMemo(
    () => (activeHostelFilter === 'all' ? allBatches : allBatches.filter((b) => String(b.hostelId) === String(activeHostelFilter))),
    [activeHostelFilter, allBatches]
  );

  const hasRoomBreakdown =
    analysis != null || (stats?.fullRooms != null && stats?.partiallyOccupiedRooms != null);

  const doughnutSegments = hasRoomBreakdown
    ? [
        { label: 'Full rooms', count: fullRooms, color: BLUE, status: 'full' },
        { label: 'Partially occupied', count: partiallyOccupiedRooms, color: SKY, status: 'partial' },
        { label: 'Empty rooms', count: emptyRooms, color: GOLD, status: 'empty' },
        ...(unavailableRooms ? [{ label: 'Unavailable rooms', count: unavailableRooms, color: '#cf334b', status: 'unavailable' }] : []),
      ]
    : [
        { label: 'Occupied rooms', count: occupiedRooms, color: BLUE, status: 'occupied' },
        { label: 'Empty rooms', count: emptyRooms, color: GOLD, status: 'empty' },
      ];

  const doughnutData = {
    labels: doughnutSegments.map((s) => s.label),
    datasets: [
      {
        data: doughnutSegments.map((s) => s.count ?? 0),
        backgroundColor: doughnutSegments.map((s) => s.color),
        borderWidth: 0,
      },
    ],
  };

  const barSource = chartView === 'hostel' && showHostelBreakdown && byHostel.length > 0
    ? byHostel
    : scopedTypes;

  const barData = {
    labels: barSource.map((item) =>
      barSource === byHostel
        ? item.hostelName
        : (showHostelBreakdown && activeHostelFilter === 'all' && byHostel.length > 1
          ? `${item.hostelName} • ${item.roomTypeName}`
          : `${item.roomTypeName} (${item.capacity}-bed)`)
    ),
    datasets: [
      { label: 'Full', data: barSource.map((i) => i.fullRooms ?? 0), backgroundColor: BLUE, borderRadius: 4 },
      { label: 'Partial', data: barSource.map((i) => i.partiallyOccupiedRooms ?? 0), backgroundColor: SKY, borderRadius: 4 },
      { label: 'Empty', data: barSource.map((i) => i.emptyRooms ?? 0), backgroundColor: GOLD, borderRadius: 4 },
      ...(barSource.some(row => row.unavailableRooms) ? [{
        label: 'Unavailable', data: barSource.map(row => row.unavailableRooms ?? 0), backgroundColor: '#cf334b', borderRadius: 4,
      }] : []),
    ],
  };

  const loadDrillDown = useCallback(async (filters) => {
    if (!fetchRoomDetails) return;
    clearTimeout(searchTimer.current);
    const request = ++drillRequest.current;
    setSelectedRoomIds([]);
    setDrillPage(1);
    setDrillRooms([]);
    setDrillLoading(true);
    setDrillError('');
    try {
      const params = {};
      if (filters.hostel_id && filters.hostel_id !== 'all') params.hostel_id = filters.hostel_id;
      if (filters.room_type_id && filters.room_type_id !== 'all') params.room_type_id = filters.room_type_id;
      if (filters.status && filters.status !== 'all') params.status = filters.status;
      if (filters.search?.trim()) params.search = filters.search.trim();
      if (filters.category !== 'all') params.category = filters.category;
      if (filters.availability !== 'all') params.availability = filters.availability;
      const res = await fetchRoomDetails(params);
      if (request === drillRequest.current) setDrillRooms(res?.data?.data || []);
    } catch (err) {
      if (request === drillRequest.current) {
        setDrillRooms([]);
        setDrillError(err?.response?.data?.message || err?.message || 'Unable to load room details.');
      }
    } finally {
      if (request === drillRequest.current) setDrillLoading(false);
    }
  }, [fetchRoomDetails]);

  const openDrillDown = (overrides = {}) => {
    if (!fetchRoomDetails) return;
    const next = {
      ...emptyDrillFilters,
      hostel_id: activeHostelFilter,
      ...overrides,
    };
    setDrillFilters(next);
    setInspectedRoom(null);
    setDrillOpen(true);
    loadDrillDown(next);
  };

  const changeDrillFilters = (values) => {
    const next = { ...drillFilters, ...values };
    setDrillFilters(next);
    clearTimeout(searchTimer.current);
    // Wait for a pause in typing; menus and Clear apply at once.
    const typing = Object.keys(values).length === 1 && values.search;
    if (typing) searchTimer.current = setTimeout(() => loadDrillDown(next), 350);
    else loadDrillDown(next);
  };

  const refreshRooms = async () => {
    setListRevision(value => value + 1);
    await Promise.all([drillOpen && loadDrillDown(drillFilters), onRoomsChanged?.()]);
  };

  const typeOptions = useMemo(() => {
    const seen = new Map();
    const source = drillFilters.hostel_id !== 'all'
      ? allTypes.filter((t) => String(t.hostelId) === String(drillFilters.hostel_id))
      : allTypes;
    for (const t of source) {
      if (!seen.has(String(t.roomTypeId))) {
        seen.set(String(t.roomTypeId), `${t.roomTypeName} (${t.capacity} beds)`);
      }
    }
    return [...seen.entries()].map(([value, label]) => ({ value, label }));
  }, [allTypes, drillFilters.hostel_id]);

  const kpiCards = [
    { key: 'all', label: 'Total active rooms', value: totalRooms, status: 'all' },
    { key: 'full', label: 'Full rooms', value: fullRooms, status: 'full' },
    { key: 'partial', label: 'Partially occupied', value: partiallyOccupiedRooms, status: 'partial' },
    { key: 'empty', label: 'Empty rooms', value: emptyRooms, status: 'empty' },
    { key: 'available', label: 'Rooms with vacancy', value: roomsWithVacancy, status: 'available' },
    { key: 'unallotted', label: 'Unallotted students', value: scopedSummary.unallottedStudents ?? 0, status: null },
  ];

  const typeColumns = [
    ...(showHostelBreakdown && activeHostelFilter === 'all' && byHostel.length > 1
      ? [{ title: 'Hostel', dataIndex: 'hostelName', key: 'hostelName' }]
      : []),
    { title: 'Room type', dataIndex: 'roomTypeName', key: 'roomTypeName' },
    { title: 'Capacity / room', dataIndex: 'capacity', key: 'capacity', align: 'right' },
    { title: 'Total rooms', dataIndex: 'totalRooms', key: 'totalRooms', align: 'right' },
    { title: 'Full', dataIndex: 'fullRooms', key: 'fullRooms', align: 'right' },
    { title: 'Partial', dataIndex: 'partiallyOccupiedRooms', key: 'partiallyOccupiedRooms', align: 'right' },
    { title: 'Empty', dataIndex: 'emptyRooms', key: 'emptyRooms', align: 'right' },
    { title: 'Open slots', dataIndex: 'openSlots', key: 'openSlots', align: 'right' },
    {
      title: 'Occupancy',
      key: 'occupancyRate',
      render: (_, row) => <Progress percent={row.occupancyRate ?? 0} size="small" strokeColor={BLUE} />,
    },
    ...(fetchRoomDetails
      ? [{
          title: 'Inspect',
          key: 'action',
          align: 'right',
          render: (_, row) => (
            <Button
              size="small"
              type="link"
              icon={<Eye size={14} />}
              onClick={() => openDrillDown({ hostel_id: String(row.hostelId), room_type_id: String(row.roomTypeId), status: 'all' })}
            >
              Rooms
            </Button>
          ),
        }]
      : []),
  ];

  const hostelColumns = [
    { title: 'Hostel', dataIndex: 'hostelName', key: 'hostelName' },
    { title: 'Rooms', dataIndex: 'totalRooms', key: 'totalRooms', align: 'right' },
    { title: 'Full', dataIndex: 'fullRooms', key: 'fullRooms', align: 'right' },
    { title: 'Partial', dataIndex: 'partiallyOccupiedRooms', key: 'partiallyOccupiedRooms', align: 'right' },
    { title: 'Empty', dataIndex: 'emptyRooms', key: 'emptyRooms', align: 'right' },
    {
      title: 'Students (Allotted / Active)',
      key: 'students',
      align: 'right',
      render: (_, row) => `${row.allottedStudents ?? 0} / ${row.activeStudents ?? 0}`,
    },
    {
      title: 'Occupancy',
      key: 'occupancyRate',
      render: (_, row) => <Progress percent={row.occupancyRate ?? 0} size="small" strokeColor={BLUE} />,
    },
    ...(fetchRoomDetails
      ? [{
          title: 'Inspect',
          key: 'action',
          align: 'right',
          render: (_, row) => (
            <Button
              size="small"
              type="link"
              icon={<Eye size={14} />}
              onClick={() => openDrillDown({ hostel_id: String(row.hostelId), status: 'all' })}
            >
              Rooms
            </Button>
          ),
        }]
      : []),
  ];

  const batchColumns = [
    ...(showHostelBreakdown && activeHostelFilter === 'all' && byHostel.length > 1
      ? [{ title: 'Hostel', dataIndex: 'hostelName', key: 'hostelName' }]
      : []),
    { title: 'Batch', dataIndex: 'batchName', key: 'batchName' },
    {
      title: 'College',
      dataIndex: 'college',
      key: 'college',
      render: (val) => (val ? <Tag>{String(val).toUpperCase()}</Tag> : '—'),
    },
    { title: 'Active students', dataIndex: 'activeStudents', key: 'activeStudents', align: 'right' },
    { title: 'Allotted', dataIndex: 'allottedStudents', key: 'allottedStudents', align: 'right' },
    {
      title: 'Unallotted',
      dataIndex: 'unallottedStudents',
      key: 'unallottedStudents',
      align: 'right',
      render: (val) => <Tag color={val > 0 ? 'orange' : 'green'}>{val ?? 0}</Tag>,
    },
  ];

  const detailColumns = [
    {
      title: 'Room',
      dataIndex: 'room_number',
      key: 'room_number',
      render: (number, row) => (
        <div className="room-cell">
          <Button type="link" size="small" onClick={() => setInspectedRoom(row)}>{number}</Button>
          <span className="room-cell-meta">{[showHostelBreakdown && row.hostelName, row.roomTypeName].filter(Boolean).join(' · ')}</span>
        </div>
      ),
    },
    {
      title: 'Occupancy',
      dataIndex: 'status',
      key: 'status',
      render: (st, row) => (
        <div className="room-cell">
          <span className="room-cell-status">
            {st !== 'unavailable' && <Tag color={statusTagColor[st] || 'default'}>{statusLabel[st] || st}</Tag>}
            <RoomStatusBadges room={row} />
          </span>
          <span className="room-cell-meta">{row.occupied} / {row.capacity} beds · {row.categoryOpenSlots ?? row.openSlots} open</span>
        </div>
      ),
    },
    { title: 'Occupants', key: 'occupants', render: (_, row) => <RoomOccupants room={row} /> },
    ...(setRoomAvailability || assignment ? [{
      title: 'Action',
      key: 'availability',
      fixed: 'right',
      render: (_, row) => <Space size="small">
        {assignment && Object.values(row.openSlotsByResident ?? {}).some(slots => slots > 0) &&
          <Button size="small" icon={<UserPlus size={14} />} aria-label={`Assign a resident to room ${row.room_number}`}
            onClick={() => setAssignmentRoom(row)}>Assign</Button>}
        {setRoomAvailability && <Button size="small" onClick={() => setAvailabilityRoom(row)}
          aria-label={`${row.availability === 'unavailable' ? 'Mark available' : 'Mark unavailable'}: room ${row.room_number}`}>
          {row.availability === 'unavailable' ? 'Mark available' : 'Mark unavailable'}
        </Button>}
      </Space>,
    }] : []),
  ];

  const tabItems = [
    ...(defaultTab === 'map' && fetchRoomDetails ? [{
      key: 'map',
      label: 'Floor map',
      children: <FloorMap fetchRoomDetails={fetchRoomDetails} hostelId={activeHostelFilter} revision={listRevision}
        active={(activeTab ?? defaultTab) === 'map'} onSelect={setInspectedRoom} />,
    }] : []),
    ...(showHostelBreakdown && byHostel.length > 0
      ? [{
          key: 'hostels',
          label: `By Hostel (${byHostel.length})`,
          children: (
            <RegisterTable
              size="small"
              rowKey={(r) => String(r.hostelId)}
              dataSource={byHostel}
              columns={hostelColumns}
              pagination={false}
              scroll={{ x: 'max-content' }}
            />
          ),
        }]
      : []),
    {
      key: 'types',
      label: `By Room Type (${scopedTypes.length})`,
      children: scopedTypes.length ? (
        <RegisterTable
          size="small"
          rowKey={(r) => `${r.hostelId}-${r.roomTypeId}`}
          dataSource={scopedTypes}
          columns={typeColumns}
          pagination={false}
          scroll={{ x: 'max-content' }}
        />
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No room types found for this selection." />
      ),
    },
    {
      key: 'batches',
      label: `Student Allotment by Batch (${scopedBatches.length})`,
      children: scopedBatches.length ? (
        <RegisterTable
          size="small"
          rowKey={(r) => `${r.hostelId}-${r.sessionId ?? 'none'}`}
          dataSource={scopedBatches}
          columns={batchColumns}
          pagination={{ pageSize: 8, hideOnSinglePage: true }}
          scroll={{ x: 'max-content' }}
        />
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No active student batches found." />
      ),
    },
    ...(fetchRoomDetails ? [
      { key: 'floors', label: 'By Floor' },
      { key: 'unavailable', label: 'Unavailable rooms' },
    ].map(item => ({
      ...item,
      children: <RoomOccupancyLists fetchRoomDetails={fetchRoomDetails} setRoomAvailability={setRoomAvailability}
        onAvailabilityChange={setAvailabilityRoom} hostelId={activeHostelFilter} showHostel={showHostelBreakdown}
        view={item.key} active={activeTab === item.key} revision={listRevision} />,
    })) : []),
  ];

  const tabs = (analysis || fetchRoomDetails) && (
        <Tabs
          activeKey={activeTab ?? defaultTab ?? (showHostelBreakdown && byHostel.length > 0 ? 'hostels' : 'types')}
          onChange={setActiveTab}
          items={tabItems}
        />
  );

  return (
    <Card
      className="admin-surface mb-5"
      title={
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex items-center gap-2">
            <DoorOpen size={18} className="text-blue-600" />
            <h3 id="room-occupancy-title" className="m-0 text-base font-semibold">{title}</h3>
            <Tag color="blue">{occupancyRate}% occupied</Tag>
            {scopedSummary.pendingRoomRequests > 0 && (
              <Tag color="orange">{scopedSummary.pendingRoomRequests} pending request(s)</Tag>
            )}
          </div>
          <Space wrap>
            {showHostelBreakdown && byHostel.length > 1 && (
              <Select
                aria-label="Filter room occupancy by hostel"
                value={selectedHostelId}
                onChange={setSelectedHostelId}
                style={{ minWidth: 190 }}
                options={[
                  { value: 'all', label: 'All Hostels' },
                  ...byHostel.map((h) => ({ value: String(h.hostelId), label: h.hostelName })),
                ]}
              />
            )}
            {fetchRoomDetails && (
              <Button icon={<Eye size={15} />} onClick={() => openDrillDown({ status: 'all' })}>
                Inspect rooms
              </Button>
            )}
          </Space>
        </div>
      }
    >
      {scopedSummary.byCategory && (
        <dl aria-label="Bed occupancy by room category" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
          {[
            ['Student beds free', scopedSummary.byCategory.student.availableBeds],
            ['Staff beds free', scopedSummary.byCategory.staff.availableBeds],
            ['Unavailable rooms', unavailableRooms],
            ['Student bed occupancy', `${scopedSummary.byCategory.student.occupancyRate}%`],
            ['Staff bed occupancy', `${scopedSummary.byCategory.staff.occupancyRate}%`],
            ['Staff in student rooms', scopedSummary.staffInStudentRooms],
          ].map(([label, value]) => <div key={label} className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="m-0 mt-1 text-xl font-bold text-slate-900">
              {label === 'Unavailable rooms' && fetchRoomDetails
                ? <button type="button" aria-label="View unavailable rooms" onClick={() => setActiveTab('unavailable')}>{value}</button>
                : value ?? 0}
            </dd>
          </div>)}
        </dl>
      )}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-5">
        {kpiCards.map((card) => (
          <button
            key={card.key}
            type="button"
            disabled={!fetchRoomDetails || !card.status}
            onClick={() => card.status && openDrillDown({ status: card.status })}
            className={`text-left p-3 rounded-lg border border-slate-200 bg-slate-50/60 transition ${
              fetchRoomDetails && card.status ? 'hover:border-blue-400 hover:bg-blue-50/40 cursor-pointer' : 'cursor-default'
            }`}
          >
            <div className="text-xs text-slate-500">{card.label}</div>
            <div className="text-xl font-bold text-slate-900 mt-1">{card.value ?? 0}</div>
          </button>
        ))}
      </div>

      {defaultTab === 'map' && tabs}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 mb-5">
        <div className="lg:col-span-5 p-4 rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between mb-2">
            <Text strong>Room status distribution</Text>
            <Text type="secondary" className="text-xs">
              {occupiedRooms} of {totalRooms} occupied
            </Text>
          </div>
          <div className="admin-occupancy">
            <div className="admin-occupancy-chart">
              {totalRooms > 0 && (
                <Doughnut
                  data={doughnutData}
                  options={doughnutOptions}
                  aria-label={doughnutSegments.map(({ label, count }) => `${label}: ${count ?? 0}`).join(', ')}
                  role="img"
                />
              )}
              <div className="admin-occupancy-total">
                <strong>{totalRooms}</strong>
                <span>total rooms</span>
              </div>
            </div>
            <ul className="admin-legend admin-role-list flex-1 min-w-[140px]">
              {doughnutSegments.map(({ label, color, count }) => (
                <li key={label}>
                  <span className="admin-legend-dot" style={{ backgroundColor: color }} />
                  <span>{label}</span>
                  <strong>{count ?? 0}</strong>
                </li>
              ))}
            </ul>
          </div>
          <dl className="grid grid-cols-3 gap-2 pt-3 mt-4 mb-0 border-t border-slate-100">
            <div>
              <dt className="text-[11px] text-slate-500">Available for allotment</dt>
              <dd className="m-0 mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                {roomsWithVacancy} rooms
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500">Allotted students</dt>
              <dd className="m-0 mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                {scopedSummary.allottedStudents ?? 0} / {scopedSummary.activeStudents ?? 0}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-slate-500">Inactive rooms</dt>
              <dd className="m-0 mt-0.5 text-sm font-semibold text-slate-800 tabular-nums">
                {scopedSummary.inactiveRooms ?? 0}
              </dd>
            </div>
          </dl>
        </div>

        <div className="lg:col-span-7 p-4 rounded-lg border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <Text strong className="inline-flex items-center gap-2">
              <Layers size={15} aria-hidden="true" />
              {barSource === byHostel ? 'Room occupancy by hostel' : 'Room occupancy by room type'}
            </Text>
            {showHostelBreakdown && activeHostelFilter === 'all' && byHostel.length > 1 && (
              <Space size="small">
                <Button
                  size="small"
                  type={chartView === 'hostel' ? 'primary' : 'default'}
                  onClick={() => setChartView('hostel')}
                >
                  By Hostel
                </Button>
                <Button
                  size="small"
                  type={chartView === 'type' ? 'primary' : 'default'}
                  onClick={() => setChartView('type')}
                >
                  By Room Type
                </Button>
              </Space>
            )}
          </div>
          {barSource.length > 0 ? (
            <>
              <div style={{ height: 220 }} aria-hidden="true">
                <Bar data={barData} options={stackedBarOptions} />
              </div>
              <details>
                <summary>Room counts</summary>
                <div style={{ overflowX: 'auto' }}>
                  <table className="w-full text-left">
                    <thead><tr><th scope="col">{barSource === byHostel ? 'Hostel' : 'Room type'}</th>
                      {barData.datasets.map(series => <th key={series.label} scope="col">{series.label}</th>)}
                    </tr></thead>
                    <tbody>{barData.labels.map((label, index) => (
                      <tr key={`${label}-${index}`}><th scope="row">{label}</th>
                        {barData.datasets.map(series => <td key={series.label}>{series.data[index]}</td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No room breakdown available yet." />
          )}
        </div>
      </div>

      {defaultTab !== 'map' && tabs}

      <SidePanel className="occupancy-side-panel"
        title={
          <div className="flex items-center gap-2">
            <BedDouble size={18} className="text-blue-600" />
            <span>{inspectedRoom ? `Room ${inspectedRoom.room_number}` : assignmentRoom || availabilityRoom ? 'Room management' : 'Room Occupancy Details'}</span>
          </div>
        }
        open={drillOpen}
        closable={!roomActionBusy}
        onCancel={() => { clearTimeout(searchTimer.current); setDrillOpen(false); setInspectedRoom(null); setAssignmentRoom(null); setAvailabilityRoom(null); }}
        footer={null}
        width={1200}
      >
        {(inspectedRoom || assignmentRoom || availabilityRoom) && <Button className="mb-4" disabled={roomActionBusy} icon={<ArrowLeft size={16}/>}
          onClick={() => { if (assignmentRoom || availabilityRoom) { setAssignmentRoom(null); setAvailabilityRoom(null); } else setInspectedRoom(null); }}>Back to {inspectedRoom && (assignmentRoom || availabilityRoom) ? 'room details' : 'room list'}</Button>}
        {inspectedRoom && !assignmentRoom && !availabilityRoom && <div className="workspace-side-panel-embedded">
          <Descriptions bordered column={{ xs: 1, sm: 2 }} items={[
            { key: 'hostel', label: 'Hostel', children: inspectedRoom.hostelName || 'Assigned hostel' },
            { key: 'type', label: 'Room type', children: inspectedRoom.roomTypeName },
            { key: 'capacity', label: 'Capacity', children: inspectedRoom.capacity },
            { key: 'occupied', label: 'Occupied', children: inspectedRoom.occupied },
            { key: 'status', label: 'Status', children: <><Tag color={statusTagColor[inspectedRoom.status]}>{statusLabel[inspectedRoom.status] || inspectedRoom.status}</Tag><RoomStatusBadges room={inspectedRoom}/></> },
          ]}/>
          <Progress percent={inspectedRoom.capacity ? Math.round(inspectedRoom.occupied / inspectedRoom.capacity * 100) : 0} />
          <h3>Residents</h3>
          {inspectedRoom.occupants?.length ? inspectedRoom.occupants.map(person => <Card size="small" key={person.userId}><Text strong><StudentNameLink studentId={person.resident_type === 'staff' ? null : person.userId}>{person.userName}</StudentNameLink></Text><br/><Text type="secondary">{[person.roll_number, person.resident_type === 'staff' && 'Staff'].filter(Boolean).join(' · ')}</Text></Card>) : <Text type="secondary">{inspectedRoom.occupied ? `${inspectedRoom.occupied} occupants recorded` : 'No residents assigned'}</Text>}
          <Space wrap>{assignment && Object.values(inspectedRoom.openSlotsByResident ?? {}).some(slots => slots > 0) && <Button type="primary" onClick={() => setAssignmentRoom(inspectedRoom)}>Assign resident</Button>}
            {setRoomAvailability && <Button onClick={() => setAvailabilityRoom(inspectedRoom)}>{inspectedRoom.availability === 'unavailable' ? 'Mark available' : 'Mark unavailable'}</Button>}</Space>
        </div>}
        {drillOpen && assignmentRoom && assignment && <AssignResidentToRoomModal embedded onBusyChange={setRoomActionBusy} room={assignmentRoom} assignment={assignment}
          onClose={() => setAssignmentRoom(null)} onAssigned={async () => { setAssignmentRoom(null); setInspectedRoom(null); await refreshRooms(); }} />}
        {drillOpen && availabilityRoom && setRoomAvailability && <RoomAvailabilityModal embedded onBusyChange={setRoomActionBusy} open room={availabilityRoom} setAvailability={setRoomAvailability}
          onClose={() => setAvailabilityRoom(null)} onChanged={async () => { setInspectedRoom(null); await refreshRooms(); }} />}
        <div hidden={Boolean(inspectedRoom || assignmentRoom || availabilityRoom)}>
        <OccupancyDrillFilters filters={drillFilters} typeOptions={typeOptions} rooms={drillRooms}
          hostelOptions={showHostelBreakdown ? byHostel.map((h) => ({ value: String(h.hostelId), label: h.hostelName })) : []}
          loading={drillLoading} failed={Boolean(drillError)}
          onChange={changeDrillFilters} onSearchNow={() => loadDrillDown(drillFilters)} />

        {drillError && <Alert type="error" showIcon title={drillError} className="mb-3" />}
        {setRoomCategories && (
          <RoomCategoryBar selectedRooms={drillRooms.filter(room => selectedRoomIds.includes(room.id))} setRoomCategories={setRoomCategories}
            onClear={() => setSelectedRoomIds([])}
            onChanged={refreshRooms} />
        )}
        {compactDrill ? <div className="occupancy-compact-list">
          {drillLoading ? <Skeleton active paragraph={{rows:4}}/> : !drillRooms.length ? <Empty description="No rooms match these filters."/> :
            drillRooms.slice((drillPage - 1) * 10, drillPage * 10).map(room => <article className="occupancy-compact-room" key={room.id}>
              <div className="occupancy-compact-room-heading">
                {setRoomCategories && <Checkbox aria-label={`Select room ${room.room_number}`} checked={selectedRoomIds.includes(room.id)}
                  onChange={event=>setSelectedRoomIds(current=>event.target.checked?[...current,room.id]:current.filter(id=>id!==room.id))}/>}
                <div><Button type="link" onClick={()=>setInspectedRoom(room)}>Room {room.room_number}</Button>
                  <small>{[room.hostelName, room.floorLabel, room.roomTypeName].filter(Boolean).join(' · ')}</small></div>
                <span>{room.status !== 'unavailable' && <Tag color={statusTagColor[room.status]}>{statusLabel[room.status] || room.status}</Tag>}<RoomStatusBadges room={room}/></span>
              </div>
              <div className="occupancy-compact-progress"><Progress percent={room.capacity ? Math.round(room.occupied / room.capacity * 100) : 0} showInfo={false}/>
                <span>{room.occupied} / {room.capacity} occupied · {room.categoryOpenSlots ?? room.openSlots ?? 0} open</span></div>
              <div className="occupancy-compact-foot">
                <Button onClick={()=>setInspectedRoom(room)}>View details</Button>
                {assignment && Object.values(room.openSlotsByResident ?? {}).some(slots => slots > 0) && <Button aria-label={`Assign a resident to room ${room.room_number}`} onClick={()=>setAssignmentRoom(room)}>Assign</Button>}
                {setRoomAvailability && <Button onClick={()=>setAvailabilityRoom(room)} aria-label={`${room.availability === 'unavailable' ? 'Mark available' : 'Mark unavailable'}: room ${room.room_number}`}>{room.availability === 'unavailable' ? 'Mark available' : 'Mark unavailable'}</Button>}
              </div>
            </article>)}
          {drillRooms.length > 10 && <Pagination current={drillPage} pageSize={10} total={drillRooms.length} onChange={setDrillPage} showSizeChanger={false} size="small"/>}
        </div> : <RegisterTable
          rowSelection={setRoomCategories ? { selectedRowKeys: selectedRoomIds, onChange: setSelectedRoomIds } : undefined}
          size="small"
          loading={drillLoading}
          rowKey="id"
          dataSource={drillRooms}
          columns={detailColumns}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 'max-content', y: 'min(58vh, 620px)' }}
        />}
        </div>
      </SidePanel>
      {!drillOpen && assignmentRoom && assignment && <AssignResidentToRoomModal room={assignmentRoom} assignment={assignment}
        onClose={() => setAssignmentRoom(null)} onAssigned={async () => {
          setAssignmentRoom(null);
          await refreshRooms();
        }} />}
      {!drillOpen && setRoomAvailability && (
        <RoomAvailabilityModal open={Boolean(availabilityRoom)} room={availabilityRoom} setAvailability={setRoomAvailability}
          onClose={() => setAvailabilityRoom(null)}
          onChanged={refreshRooms} />
      )}
    </Card>
  );
};

export default RoomOccupancyAnalysis;
