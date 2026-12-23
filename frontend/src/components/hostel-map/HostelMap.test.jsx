import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import HostelMap from './HostelMap';
import { hostelLayoutAPI } from '../../services/api';

configure({ defaultHidden: true });
vi.setConfig({ testTimeout: 30000 });
vi.mock('../../context/PermissionContext', () => ({ usePermissions: () => ({ can: () => false }) }));
vi.mock('../../services/api', () => ({ hostelLayoutAPI: { map: vi.fn(), room: vi.fn() }, wardenAPI: {} }));
beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(cleanup);

const base = { hostel_id: 1, layout_slot: null, status: 'partial', category: 'student', capacity: 2, type: 'Double', mine: false };
const rooms = [
  { ...base, id: 1, room_number: '101', occupied: 1, openSlots: 1, openSlotsByResident: { student: 1, staff: 0 }, others: 0, openComplaints: 1, occupants: [{ id: 5, name: 'Asha', roll: 'R5' }] },
  { ...base, id: 2, room_number: '102', occupied: 2, openSlots: 0, openSlotsByResident: { student: 0, staff: 0 }, others: 2, openComplaints: 0, occupants: [] },
];
beforeEach(() => {
  vi.clearAllMocks();
  hostelLayoutAPI.map.mockResolvedValue({ data: { data: { hostels: [{ id: 1, name: 'North' }], hostel: { id: 1, name: 'North' }, layout: null, rooms } } });
  hostelLayoutAPI.room.mockResolvedValue({ data: { data: { ...rooms[0], hostelName: 'North', maintenance: [], complaints: [
    { id: 8, subject: 'Fan is broken', status: 'submitted', priority: 'high', createdAt: '2026-12-01', raisedBy: 'Asha' },
    { id: 7, subject: 'Old leak', status: 'resolved', priority: 'low', createdAt: '2026-11-01', raisedBy: 'Asha' }] } } });
});

it('lists rooms without a plan, narrows them, and assigns a resident to a free bed', async () => {
  const assignment = { loadResidents: vi.fn().mockResolvedValue([{ userId: 9, userName: 'Chitra', hostel_id: 1, resident_type: 'student' }]), assign: vi.fn().mockResolvedValue({}) };
  render(<MemoryRouter><HostelMap staff assignment={assignment} /></MemoryRouter>);
  const tile = await screen.findByRole('button', { name: 'Room 101, 1 of 2 beds taken, 1 open complaint' });
  fireEvent.click(screen.getByRole('button', { name: /^Full/ }));
  expect(tile).toHaveClass('is-dim');
  expect(screen.getByText('1 room matches')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /^Full/ }));
  fireEvent.change(screen.getByLabelText('Find a room or resident'), { target: { value: 'asha' } });
  expect(tile).not.toHaveClass('is-dim');

  fireEvent.click(tile);
  expect(await screen.findByText('Fan is broken')).toBeInTheDocument();
  expect(screen.queryByText('Old leak')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Show 1 finished complaint' }));
  expect(screen.getByText('Old leak')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Assign a resident to free bed 1' }));
  fireEvent.click(await screen.findByRole('radio', { name: /Chitra/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Assign resident' }));
  await waitFor(() => expect(assignment.assign).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }), 9));
  await waitFor(() => expect(hostelLayoutAPI.map).toHaveBeenCalledTimes(2));
});

it('does not name hidden residents or offer assignment to a viewer', async () => {
  hostelLayoutAPI.room.mockResolvedValue({ data: { data: { ...rooms[1], hostelName: 'North', maintenance: [], complaints: [] } } });
  render(<MemoryRouter><HostelMap /></MemoryRouter>);
  const tile = await screen.findByRole('button', { name: 'Room 102, 2 of 2 beds taken' });
  fireEvent.pointerEnter(tile); // jsdom has no :focus-visible; focus uses the same card.
  expect(within(screen.getByRole('tooltip')).getByText('2 more residents, names not shown')).toBeInTheDocument();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('tooltip')).toBeNull();
  fireEvent.click(tile);
  expect(await screen.findAllByText('Name not shown')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: /Assign/ })).toBeNull();
});
