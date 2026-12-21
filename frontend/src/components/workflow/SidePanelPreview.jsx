import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App, Button, ConfigProvider, Drawer, Input, Select, Tag } from 'antd';
import { ArrowLeft, ArrowRight, ArrowUpRight, BedDouble, Check, ChevronRight, ClipboardCheck, FileText, Home, LayoutGrid, Search, Settings, ShieldCheck, Users, X } from 'lucide-react';
import workspaceTheme from '../../theme/workspaceTheme';
import StatusBadge from '../ui/StatusBadge';
import InfoNotice from '../common/InfoNotice';
import RoomOccupancyAnalysis from '../common/RoomOccupancyAnalysis';
import { Chart as ChartJS, ArcElement, BarElement, CategoryScale, LinearScale, Legend, Tooltip } from 'chart.js';
ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Legend, Tooltip);
import './SidePanelPreview.css';

const phases = ['Request reviews', 'Today dashboard', 'Room occupancy', 'Warden management', 'Other workspaces'];
const names = ['Arjun Krishnan', 'Pranav Iyer', 'Karthik Raman', 'Vishal Kumar'];
const makeRequests = () => [
  { id: 'EX-1042', name: names[0], kind: 'Gate pass', purpose: 'Home visit', destination: 'Salem', room: 'S-101', department: 'CSE', year: 3, safe: true },
  { id: 'EX-1043', name: names[1], kind: 'Checkout', purpose: 'Family visit', destination: 'Tiruppur', room: 'S-102', department: 'ECE', year: 2, risk: 'Previous late return' },
  { id: 'MR-108', name: names[2], kind: 'Mess reduction', purpose: 'Medical appointment', destination: 'Coimbatore', room: 'S-105', department: 'IT', year: 3, risk: 'Evidence review required' },
  { id: 'CP-24', name: names[3], kind: 'Complaint', purpose: 'Water supply', destination: 'Bathroom · Ground floor', room: 'S-106', department: 'MECH', year: 1 },
  { id: 'RR-18', name: 'Naveen Raj', kind: 'Room request', purpose: 'Room transfer', destination: 'S-108', room: 'S-109', department: 'CSE', year: 2 },
  { id: 'SU-12', name: 'Aditya Kumar', kind: 'Suspension', purpose: 'Attendance review', destination: 'Boys Hostel 1', room: 'S-112', department: 'EEE', year: 2 },
].map(row => ({ ...row, status: 'Pending' }));
const rooms = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1, room: 'S-' + (101 + i), hostel: i < 8 ? 'Boys Hostel 1' : 'Boys Hostel 2',
  floor: i % 4 < 2 ? 'Ground floor' : 'First floor', capacity: i % 3 === 0 ? 3 : 4,
  occupied: [3, 3, 0, 2, 4, 1, 3, 0, 4, 2, 0, 1][i], available: i !== 7,
}));
const selectOptions = values => values.map(value => ({ label: value, value }));

function Badge({ status }) {
  return <StatusBadge tone={['Approved', 'Available', 'Completed', 'Full'].includes(status) ? 'success' :
    ['Rejected', 'Unavailable'].includes(status) ? 'danger' : ['Pending', 'Review needed', 'Has vacancy'].includes(status) ? 'warning' : 'neutral'} dot>{status}</StatusBadge>;
}
function Person({ row }) {
  return <div className="sp-person">
    <span className="sp-avatar">{row.name.split(' ').map(part => part[0]).slice(0, 2).join('')}</span>
    <div><strong>{row.name}</strong><small>NEC-10{row.year} · Room {row.room} · {row.department} · Year {row.year}</small></div>
  </div>;
}
function Facts({ entries }) {
  return <dl className="sp-facts">{entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}
function Section({ title, children }) {
  return <section className="sp-section"><h3>{title}</h3>{children}</section>;
}
function PreviewDrawer({ title, children, footer, wide, onClose, full }) {
  if (full) return <div className="sp-full-page">
    <header><Button icon={<ArrowLeft size={16}/>} onClick={onClose}>Back to queue</Button>{title}</header>
    <div className="sp-full-body">{children}</div>
    <footer>{footer}</footer>
  </div>;
  return <Drawer open placement="right" title={title} onClose={onClose}
    size={wide ? 'min(100%, 920px)' : 'min(100%, 640px)'}
    className="sp-drawer" footer={footer} mask={{ closable: false }} styles={{ body: { padding: 24 }, footer: { padding: '16px 24px' } }}>
    {children}
  </Drawer>;
}
function Notice({ message, close }) {
  useEffect(() => {
    if (!message) return;
    const timeout = setTimeout(close, 5000);
    return () => clearTimeout(timeout);
  }, [message, close]);
  return message && <div role="status" className="sp-notice"><Check size={18}/>{message}<button aria-label="Dismiss notification" onClick={close}><X size={18}/></button></div>;
}
function TripSchedule() {
  return <div className="sp-trip">
    <div><small>Departure</small><strong>8:30 am</strong><small>19 Dec 2026</small></div>
    <span className="sp-duration">8h 30m</span>
    <div><small>Expected return</small><strong>5:00 pm</strong><small>19 Dec 2026</small></div>
  </div>;
}
function RequestPrototype({ dashboard, notify }) {
  const [rows, setRows] = useState(makeRequests);
  const linkedRequest = location.hash.slice(1);
  const [selected, setSelected] = useState(makeRequests().some(item => item.id === linkedRequest) ? linkedRequest : null);
  const [kind, setKind] = useState('All requests');
  const [filter, setFilter] = useState('Pending');
  const [search, setSearch] = useState('');
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [full, setFull] = useState(Boolean(selected));
  const [conflict, setConflict] = useState(false);
  const [conflictText, setConflictText] = useState('');
  const pending = rows.filter(row => row.status === 'Pending');
  const visible = rows.filter(row => (kind === 'All requests' || row.kind === kind) &&
    (filter === 'All statuses' || row.status === filter) &&
    [row.name, row.id, row.purpose].join(' ').toLowerCase().includes(search.toLowerCase()));
  const row = rows.find(item => item.id === selected);
  function closeReview() {
    setSelected(null); setFull(false);
    history.replaceState(null, '', location.pathname);
  }
  function toggleFull() {
    history.replaceState(null, '', location.pathname + (full ? '' : '#' + selected));
    setFull(!full);
  }
  function review(id, decline = false) {
    setSelected(id); setDeclining(decline); setReason(''); setFull(false); setConflictText('');
    history.replaceState(null, '', location.pathname);
  }
  function decide(target, status, next = false) {
    if (conflict && status === 'Approved') {
      setRows(current => current.map(item => item.id === target.id ? { ...item, status: 'Rejected', actor: 'Meena', note: 'Already declined at 9:32 am' } : item));
      setConflict(false); setConflictText('Already declined by Meena at 9:32 am.'); review(target.id);
      setConflictText('Already declined by Meena at 9:32 am.');
      return;
    }
    setRows(current => current.map(item => item.id === target.id ? { ...item, status, actor: 'Arun Prakash', note: status === 'Rejected' ? reason : '' } : item));
    notify(target.id + ' ' + status.toLowerCase());
    const following = next && visible.find(item => item.id !== target.id && item.status === 'Pending');
    if (following) review(following.id);
    else closeReview();
  }
  return <>
    <div className="sp-heading"><div><h1>{dashboard ? 'Today' : 'Request approvals'}</h1><p>Boys Hostel 1 · Saturday, 19 Dec 2026</p></div>
      <Button onClick={() => { setRows(makeRequests()); setConflict(false); closeReview(); setFilter('Pending'); setKind('All requests'); setSearch(''); }}>Reset sample</Button></div>
    {dashboard && <div className="sp-metrics">
      {[[pending.length, 'Needs attention'], [rows.length - pending.length, 'Done today'], [pending.filter(item => item.safe).length, 'Eligible for quick approval']].map(([value, label]) =>
        <div className="sp-metric" key={label}><small>{label}</small><strong>{value}</strong></div>)}
    </div>}
    <section className="sp-card">
      <div className="sp-heading"><div><h2>{dashboard ? 'Needs attention' : 'Review queue'}</h2><p>{pending.length} requests awaiting review</p></div><Badge status={pending.length ? 'Pending' : 'Completed'}/></div>
      <div className="sp-filters">
        <Input prefix={<Search size={16}/>} placeholder="Search by name or request ID" value={search} onChange={event => setSearch(event.target.value)}/>
        <Select aria-label="Request type" value={kind} onChange={setKind} options={selectOptions(['All requests', ...makeRequests().map(item => item.kind)])}/>
        <Select aria-label="Status" value={filter} onChange={setFilter} options={selectOptions(['Pending', 'Approved', 'Rejected', 'All statuses'])}/>
      </div>
      {visible.length ? visible.map(item => <article className="sp-row" key={item.id}>
        <Person row={item}/>
        <div className="sp-row-info"><strong>{item.kind}</strong><small>{item.id} · {item.purpose}</small>
          {item.risk && <Tag color="orange">{item.risk}</Tag>}</div>
        <div className="sp-row-actions"><Badge status={item.status}/>
          <Button onClick={() => review(item.id)}>{item.status === 'Pending' ? 'Review' : 'View details'}</Button>
          {dashboard && item.status === 'Pending' && item.safe && <><Button type="primary" onClick={() => decide(item, 'Approved')}>Approve</Button><Button danger onClick={() => review(item.id, true)}>Decline</Button></>}
        </div>
      </article>) : <div className="sp-empty"><Check size={28}/><strong>{pending.length ? 'No matching requests' : 'All caught up'}</strong></div>}
      {dashboard && <label className="sp-demo-control"><input type="checkbox" checked={conflict} onChange={event => setConflict(event.target.checked)}/> Simulate a concurrent decision on the next approval</label>}
    </section>
    {row && <PreviewDrawer title={<div className="sp-drawer-title"><span>{row.kind} · {row.id}</span><Button size="small" icon={<ArrowUpRight size={15}/>} onClick={toggleFull}>{full ? 'Side panel' : 'Open full page'}</Button></div>} full={full} onClose={closeReview}
      footer={<div className="sp-footer"><Button onClick={closeReview}>Close</Button>{row.status === 'Pending' && (declining ? <Button danger type="primary" disabled={!reason.trim()} onClick={() => decide(row, 'Rejected')}>Confirm decline</Button> : <><Button danger onClick={() => setDeclining(true)}>Decline</Button><Button type="primary" onClick={() => decide(row, 'Approved', !dashboard)}>{row.kind === 'Complaint' ? 'Resolve complaint' : dashboard ? 'Approve' : 'Approve & next'}</Button></>)}</div>}>
      <div className="sp-stack">
        <div className="sp-identity"><Person row={row}/><Badge status={row.status}/></div>
        {row.risk && <div className="sp-warning"><ShieldCheck size={18}/>{row.risk}</div>}
        {conflictText && <div className="sp-warning" role="alert">{conflictText}</div>}
        {['Gate pass', 'Checkout', 'Mess reduction'].includes(row.kind) && <Section title="Travel schedule"><TripSchedule/></Section>}
        <Section title={row.kind === 'Complaint' ? 'Complaint details' : 'Request details'}><Facts entries={[
          ['Purpose', row.purpose], [row.kind === 'Room request' ? 'Requested room' : 'Location', row.destination], ['Reason', row.kind === 'Complaint' ? 'Water supply stopped this morning.' : 'Requested by student for ' + row.purpose.toLowerCase()], ['Contact number', '98765 43210'],
        ]}/></Section>
        {row.kind === 'Mess reduction' && <Section title="Supporting evidence"><div className="sp-file"><FileText size={22}/><div><strong>Medical certificate.pdf</strong><small>PDF · Sample document</small></div><Button onClick={() => notify('Sample evidence opened')}>View</Button></div><p>Requested absence · 3 days</p></Section>}
        {row.kind === 'Complaint' && <Section title="Resolution"><Input.TextArea placeholder="Add resolution notes" rows={3}/></Section>}
        {row.kind === 'Room request' && <Section title="Room selection"><Select aria-label="Choose room" defaultValue="S-108" options={selectOptions(['S-108', 'S-110', 'S-114'])}/></Section>}
        <Section title="Decision history"><div className="sp-timeline"><div><Check size={16}/><span><strong>Request submitted</strong><small>{row.name} · 18 Dec, 8:45 am</small></span></div><div><Check size={16}/><span><strong>Parent approved</strong><small>Lakshmi · 18 Dec, 9:19 am</small></span></div><div><ClipboardCheck size={16}/><span><strong>{row.status === 'Pending' ? 'Awaiting warden' : row.status}</strong><small>{row.actor || 'Warden'}{row.note ? ' · ' + row.note : ''}</small></span></div></div></Section>
        {declining && <Section title="Reason for declining"><Input.TextArea autoFocus value={reason} onChange={event => setReason(event.target.value)} placeholder="Explain the decision" rows={3}/></Section>}
      </div>
    </PreviewDrawer>}
  </>;
}

const actualRoomStatus = room => !room.available ? 'unavailable' : room.occupied === room.capacity ? 'full' : room.occupied === 0 ? 'empty' : 'partial';

function roomRow(room) {
  const hostelId = room.hostel.endsWith('1') ? 1 : 2;
  return {
    ...room, hostel_id: hostelId, hostelId, hostelName: room.hostel, room_number: room.room,
    floor: room.floor === 'Ground floor' ? 0 : 1, floorLabel: room.floor,
    status: actualRoomStatus(room), room_category: room.category || 'student',
    availability: room.available ? 'available' : 'unavailable',
    room_type_id: room.capacity, roomTypeId: room.capacity, roomTypeName: room.capacity === 3 ? 'Triple room' : 'Four-bed room',
    openSlots: room.capacity - room.occupied, categoryOpenSlots: room.available ? room.capacity - room.occupied : 0,
    openSlotsByResident: { student: room.available && room.category !== 'staff' ? room.capacity - room.occupied : 0, staff: room.available && room.category === 'staff' ? room.capacity - room.occupied : 0 },
    occupants: room.residents || Array.from({length:room.occupied},(_,index)=>({userId:room.id*10+index,userName:names[index%names.length],roll_number:'NEC-'+(room.id*10+index),resident_type:room.category||'student'})),
  };
}

function occupancySummary(group) {
  const active = group.map(roomRow);
  const fullRooms = active.filter(room => room.status === 'full').length;
  const partiallyOccupiedRooms = active.filter(room => room.status === 'partial').length;
  const emptyRooms = active.filter(room => room.status === 'empty').length;
  const totalRooms = active.length;
  const occupiedRooms = active.filter(room => room.occupied > 0).length;
  const allottedStudents = active.filter(room=>room.room_category==='student').reduce((sum,room)=>sum+room.occupied,0);
  const byCategory = Object.fromEntries(['student','staff'].map(category=>{
    const matching = active.filter(room=>room.room_category===category);
    const capacity = matching.reduce((sum,room)=>sum+room.capacity,0);
    const occupied = matching.reduce((sum,room)=>sum+room.occupied,0);
    return [category,{ availableBeds:matching.reduce((sum,room)=>sum+room.categoryOpenSlots,0),occupancyRate:capacity?Math.round(occupied/capacity*100):0 }];
  }));
  return {totalRooms,fullRooms,partiallyOccupiedRooms,emptyRooms,occupiedRooms,
    unavailableRooms:active.filter(room=>room.status==='unavailable').length,
    roomsWithVacancy:active.filter(room=>room.categoryOpenSlots>0).length,
    occupancyRate:totalRooms?Math.round(occupiedRooms/totalRooms*100):0,
    allottedStudents,activeStudents:allottedStudents+2,unallottedStudents:2,inactiveRooms:0,pendingRoomRequests:0,
    byCategory,staffInStudentRooms:0,openSlots:active.reduce((sum,room)=>sum+room.categoryOpenSlots,0)};
}

function OccupancyPrototype({ notify }) {
  const [role, setRole] = useState('Warden');
  const [data, setData] = useState(rooms);
  const currentRooms = useRef(rooms);
  const editable = ['Warden','Admin'].includes(role);
  const scoped = useMemo(()=>role==='Warden'?data.filter(room=>room.hostel.endsWith('1')):data,[role,data]);
  const stats = useMemo(()=>{
    const hostelNames=[...new Set(scoped.map(room=>room.hostel))];
    return {roomAnalysis:{
      summary:occupancySummary(scoped),
      byHostel:hostelNames.map(hostelName=>({hostelId:hostelName.endsWith('1')?1:2,hostelName,...occupancySummary(scoped.filter(room=>room.hostel===hostelName))})),
      byRoomType:hostelNames.flatMap(hostelName=>[3,4].map(capacity=>({hostelId:hostelName.endsWith('1')?1:2,hostelName,roomTypeId:capacity,roomTypeName:capacity===3?'Triple room':'Four-bed room',capacity,...occupancySummary(scoped.filter(room=>room.hostel===hostelName&&room.capacity===capacity))}))),
      byBatch:hostelNames.map(hostelName=>({hostelId:hostelName.endsWith('1')?1:2,hostelName,sessionId:2024,batchName:'2024–2028',college:'nec',...occupancySummary(scoped.filter(room=>room.hostel===hostelName))})),
    }};
  },[scoped]);
  function update(transform) {currentRooms.current=transform(currentRooms.current);setData(currentRooms.current);}
  const fetchRoomDetails=useCallback(async(params={})=>({data:{data:currentRooms.current.map(roomRow).filter(room=>
    (role!=='Warden'||room.hostel_id===1)&&(!params.hostel_id||Number(params.hostel_id)===room.hostel_id)&&
    (!params.room_type_id||Number(params.room_type_id)===room.room_type_id)&&
    (!params.status||params.status==='all'||params.status===room.status||(params.status==='available'&&room.categoryOpenSlots>0)||(params.status==='occupied'&&room.occupied>0))&&
    (!params.search||room.room_number.toLowerCase().includes(params.search.toLowerCase()))&&
    (!params.category||params.category===room.room_category)&&(!params.availability||params.availability===room.availability)
  )}}),[role]);
  const assignment=useMemo(()=>({
    loadResidents:async room=>[{userId:9001,userName:'Naveen Raj',roll_number:'NEC-9001',hostel_id:room.hostel_id,resident_type:room.room_category}],
    assign:async(room)=>{update(current=>current.map(item=>item.id===room.id?{...item,occupied:item.occupied+1,residents:[...room.occupants,{userId:9001,userName:'Naveen Raj',roll_number:'NEC-9001',resident_type:room.room_category}]}:item));notify('Resident assigned in preview');}
  }),[notify]);
  const setAvailability=useCallback(async(id,change)=>{
    const room=roomRow(currentRooms.current.find(item=>item.id===id));
    if(change.dry_run)return {data:{data:{occupants:room.occupants.map(person=>({...person,student_id:person.userId})),moves:[],unplaced:change.occupant_handling==='move'?room.occupants:[]}}};
    update(current=>current.map(item=>item.id===id?{...item,available:change.availability==='available'}:item));
    notify('Room availability updated in preview');
    return {data:{data:{},message:'Room availability updated in preview'}};
  },[notify]);
  return <>
    <div className="sp-heading"><div><h1>Room occupancy analysis</h1><p>{role==='Warden'?'Boys Hostel 1':'Assigned hostels'} · Sample data</p></div>
      <Select aria-label="Preview role" value={role} options={selectOptions(['Warden','Admin','Associate Warden','Principal'])} onChange={setRole}/></div>
    <App><RoomOccupancyAnalysis key={role} title="Room Occupancy Overview" stats={stats} showHostelBreakdown={role!=='Warden'}
      fetchRoomDetails={fetchRoomDetails} assignment={editable?assignment:null} setRoomAvailability={editable?setAvailability:null}/></App>
  </>;
}

const management = {
  Warden: [
    ['Residents', 'Arjun Krishnan', 'Profile', ['Roll number|NEC-101', 'Room|S-101', 'Department|CSE', 'Batch|2024–2028'], 'view'],
    ['Resident transfer', 'Pranav Iyer', 'Transfer resident', ['Current hostel|Boys Hostel 1', 'Destination hostel|Boys Hostel 2', 'Room|S-208', 'Reason|Transfer'], 'edit'],
    ['Room templates', 'Standard 4-bed', 'Room template', ['Template name|Standard 4-bed', 'Capacity|4', 'Room type|Standard'], 'edit'],
    ['Room allotment', 'Room S-108', 'Assign resident', ['Resident|Naveen Raj', 'Room|S-108', 'Effective date|19 Dec 2026'], 'edit'],
    ['Holidays', 'Pongal', 'Holiday', ['Holiday name|Pongal', 'Start date|14 Jan 2027', 'End date|16 Jan 2027'], 'edit'],
    ['Suspensions', 'EX-1043', 'Student suspension', ['Student|Pranav Iyer', 'From|19 Dec 2026', 'Until|22 Dec 2026', 'Reason|Late return'], 'edit'],
    ['IMS differences', 'Batch 2024', 'IMS differences', ['Local residents|124', 'IMS residents|127', 'New records|3', 'Conflicts|0'], 'view'],
  ],
  Admin: [
    ['Users', 'Arun Prakash', 'User details', ['Name|Arun Prakash', 'Role|Warden', 'Assigned hostel|Boys Hostel 1', 'Email|arun@example.test'], 'edit'],
    ['Hostels', 'Boys Hostel 1', 'Hostel details', ['Name|Boys Hostel 1', 'Capacity|180', 'Location|Main campus'], 'edit'],
    ['Room types', 'Standard', 'Room type', ['Name|Standard', 'Capacity|4', 'Description|Four bed room'], 'edit'],
    ['Rooms', 'S-101', 'Room details', ['Room number|S-101', 'Floor|Ground floor', 'Capacity|4'], 'edit'],
    ['Batches', '2024–2028', 'Batch details', ['Admission year|2024', 'Completion year|2028', 'College|NEC'], 'edit'],
    ['Inventories', 'Boys Mess', 'Inventory assignments', ['Inventory name|Boys Mess', 'Assigned hostel|Boys Hostel 1'], 'edit'],
    ['Maintenance', 'Water purifier', 'Maintenance request', ['Equipment|Water purifier', 'Room|Dining hall', 'Status|In progress'], 'edit'],
  ],
  Mess: [
    ['Suppliers', 'Sri Lakshmi Traders', 'Supplier details', ['Name|Sri Lakshmi Traders', 'Contact|98765 43210', 'Location|Kovilpatti'], 'edit'],
    ['Items', 'Rice', 'Item details', ['Name|Rice', 'Unit|kg', 'Category|Grains'], 'edit'],
    ['Stock transactions', 'ST-108', 'Stock transaction', ['Item|Rice', 'Quantity|50 kg', 'Date|18 Dec 2026', 'Recorded by|Mess manager'], 'view'],
    ['Expenses', 'EXP-44', 'Expense details', ['Description|Kitchen supplies', 'Amount|2400', 'Category|Maintenance'], 'edit'],
    ['Food items', 'Lemon rice', 'Food item', ['Name|Lemon rice', 'Price|35', 'Category|Lunch'], 'edit'],
    ['Bills', 'BILL-101', 'Bill details', ['Student|Arjun Krishnan', 'Month|December 2026', 'Amount|3200', 'Status|Unpaid'], 'view'],
    ['Menu changes', 'Saturday lunch', 'Menu change', ['Meal|Lunch', 'Date|19 Dec 2026', 'Menu|Rice, sambar, poriyal'], 'edit'],
  ],
  Student: [
    ['Food order history', 'FO-24', 'Food order', ['Item|Lemon rice', 'Quantity|2', 'Amount|₹70', 'Status|Completed'], 'view'],
    ['Gate pass history', 'GP-42', 'Gate pass', ['Destination|Salem', 'Departure|12 Dec, 8:30 am', 'Return|12 Dec, 5:00 pm', 'Status|Returned'], 'view'],
    ['Mess reduction history', 'MR-15', 'Mess reduction', ['Reason|Home visit', 'Absence|3 days', 'Status|Approved'], 'view'],
  ],
  Tutor: [['Legacy request reviews', 'LR-29', 'Leave request review', ['Student|Arjun Krishnan', 'Purpose|Medical appointment', 'Date|19 Dec 2026', 'Status|Pending'], 'review']],
};
function ManagementPrototype({ other, notify }) {
  const [role, setRole] = useState(other ? 'Admin' : 'Warden');
  const [category, setCategory] = useState(0);
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState({});
  const [form, setForm] = useState([]);
  const [decline, setDecline] = useState(false);
  const [reason, setReason] = useState('');
  const [query, setQuery] = useState('');
  const entry = management[role][category];
  const key = role + entry[0];
  const values = records[key] || entry[3].map(value => value.split('|'));
  function show() { setForm(values.map(value => [...value])); setOpen(true); setDecline(false); setReason(''); }
  return <>
    <div className="sp-heading"><div><h1>{other ? 'Other workspaces' : 'Warden management'}</h1><p>{role} · Management tools</p></div>{other && <Select aria-label="Preview role" value={role} options={selectOptions(['Admin', 'Mess', 'Student', 'Tutor'])} onChange={value => { setRole(value); setCategory(0); setQuery(''); }}/>}</div>
    <div className="sp-management">
      <nav className="sp-menu">{management[role].map((item, index) => <button key={item[0]} aria-pressed={index === category} onClick={() => { setCategory(index); setQuery(''); }}><LayoutGrid size={17}/>{item[0]}<ChevronRight size={15}/></button>)}</nav>
      <section className="sp-card">
        <div className="sp-heading"><div><h2>{entry[0]}</h2><p>{role} workspace · Sample records</p></div>{entry[4] === 'edit' && <Button type="primary" onClick={show} icon={<Settings size={16}/>}>Manage</Button>}</div>
        <Input prefix={<Search size={16}/>} placeholder="Search records" value={query} onChange={event => setQuery(event.target.value)}/>
        {entry[1].toLowerCase().includes(query.toLowerCase()) && <article className="sp-row"><div className="sp-person"><span className="sp-avatar"><FileText size={20}/></span><div><strong>{entry[1]}</strong><small>{entry[2]}</small></div></div><div className="sp-row-info"><strong>{values[0][1]}</strong><small>{values[0][0]}</small></div><Button onClick={show}>{entry[4] === 'view' ? 'View details' : entry[4] === 'review' ? 'Review' : 'Edit'}</Button></article>}
      </section>
    </div>
    {open && <PreviewDrawer title={entry[2]} onClose={() => setOpen(false)} footer={<div className="sp-footer"><Button onClick={() => setOpen(false)}>Close</Button>{entry[4] === 'edit' && <Button type="primary" onClick={() => {setRecords(current => ({...current, [key]:form})); setOpen(false); notify('Sample record saved');}} disabled={form.some(([,value]) => !value.trim())}>Save changes</Button>}
      {entry[4] === 'review' && (decline ? <Button danger type="primary" disabled={!reason.trim()} onClick={() => {setOpen(false);notify('Request declined in preview');}}>Confirm decline</Button> : <><Button danger onClick={() => setDecline(true)}>Decline</Button><Button type="primary" onClick={() => {setOpen(false);notify('Request approved in preview');}}>Approve</Button></>)}</div>}>
      <div className="sp-stack"><div className="sp-identity"><div className="sp-person"><span className="sp-avatar"><FileText size={20}/></span><div><strong>{entry[1]}</strong><small>{role} · {entry[0]}</small></div></div></div>
        <Section title={entry[4] === 'edit' ? 'Edit details' : 'Record information'}>{entry[4] === 'edit' ? <div className="sp-form">{form.map(([label,value], index) => <label key={label}>{label}<Input value={value} onChange={event => setForm(current => current.map((field,i) => i === index ? [label,event.target.value] : field))}/></label>)}</div> : <Facts entries={form}/>}</Section>
        {decline && <Section title="Decline reason"><Input.TextArea placeholder="Explain your decision" value={reason} onChange={event => setReason(event.target.value)}/></Section>}
      </div>
    </PreviewDrawer>}
  </>;
}

export default function SidePanelPreview() {
  const phase = Number(location.pathname.match(/\/(\d)\/?$/)?.[1] || 1);
  const [notice, notify] = useState('');
  const close = React.useCallback(() => notify(''), []);
  return <ConfigProvider theme={workspaceTheme}><div className="sp-app">
    <aside className="sp-sidebar"><div className="sp-brand"><span><Home size={22}/></span><div><strong>Hostel Management</strong><small>Design review</small></div></div>
      <nav aria-label="Prototype phases">{phases.map((title, index) => { const Icon = [ClipboardCheck, Home, BedDouble, Users, Settings][index]; return <a key={title} aria-current={phase === index+1 ? 'page' : undefined} href={'/side-panel-preview/' + (index+1)}><Icon size={18}/><span>{title}</span>{phase === index+1 && <ChevronRight size={16}/>}</a>; })}</nav>
      <InfoNotice size="compact" className="sp-sidebar-note" icon={false} closeLabel="Dismiss prototype note">
        <Tag color="blue">Prototype</Tag>
        <p className="mt-2">Sample data. Changes reset on reload.</p>
      </InfoNotice>
    </aside>
    <main className="sp-main"><div className="sp-top"><span>Design review <ChevronRight size={15}/> Phase {phase}</span><Tag color="blue">Interactive preview</Tag></div>
      {phase <= 2 ? <RequestPrototype dashboard={phase === 2} notify={notify}/> : phase === 3 ? <OccupancyPrototype notify={notify}/> : <ManagementPrototype other={phase === 5} notify={notify}/>}
      <div className="sp-phase-nav">{phase > 1 && <a href={'/side-panel-preview/' + (phase-1)}><ArrowLeft size={16}/> Previous phase</a>}{phase < 5 && <a href={'/side-panel-preview/' + (phase+1)}>Next phase <ArrowRight size={16}/></a>}</div>
    </main><Notice message={notice} close={close}/></div></ConfigProvider>;
}
