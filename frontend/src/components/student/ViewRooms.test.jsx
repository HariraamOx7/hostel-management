import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ViewRooms from './ViewRooms';
import { hostelLayoutAPI, studentAPI } from '../../services/api';
import { buildPreset, createFloor } from '../../../../shared/roomLayout.js';

// Visibility checks on hundreds of SVG shapes are very slow in jsdom.
configure({ defaultHidden: true });
vi.setConfig({ testTimeout: 30000 });
vi.mock('../../context/PermissionContext', () => ({ usePermissions: () => ({ can: () => true }) }));
vi.mock('../../services/api', () => ({ hostelLayoutAPI: { map: vi.fn(), room: vi.fn() }, wardenAPI: {}, studentAPI: { getMyRoomRequests: vi.fn(), requestRoom: vi.fn() } }));
beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(cleanup);

const asha = { id: 7, name: 'Asha', roll: 'R7', self: true };
const room = (id, room_number, layout_slot, occupied, extra = {}) => ({ id, room_number, layout_slot, occupied, capacity: 2, openSlots: 2 - occupied, status: 'x', category: 'student',
  type: 'Double', occupants: [], others: 0, openComplaints: 0, mine: false, canRequest: occupied < 2, openSlotsByResident: { student: 2 - occupied, staff: 0 }, ...extra });
let rooms;
beforeEach(() => {
  vi.clearAllMocks();
  rooms = [room(1, '101', '0-u1', 1, { occupants: [{ id: 3, name: 'Bala', roll: 'R3' }] }), room(2, '201', '1-u1', 2), room(3, '202', '1-u2', 0), room(4, '300', null, 0)];
  hostelLayoutAPI.map.mockImplementation(async () => ({ data: { data: { hostels: [{ id: 1, name: 'North' }], hostel: { id: 1, name: 'North' }, rooms,
    layout: { version: 2, revision: 1, floors: [createFloor(0, buildPreset('hexagon')), createFloor(1, buildPreset('hexagon'))] } } } }));
  hostelLayoutAPI.room.mockImplementation(async id => ({ data: { data: { ...rooms.find(item => item.id === id), hostelName: 'North', complaints: [], maintenance: [] } } }));
  studentAPI.getMyRoomRequests.mockResolvedValue({ data: { data: [] } });
  studentAPI.requestRoom.mockResolvedValue({ data: { message: 'Request submitted' } });
});
const open = () => render(<MemoryRouter><ViewRooms /></MemoryRouter>);

it('shows who lives in a room on hover and requests a room from the panel', async () => {
  open();
  const ground = await screen.findByRole('group', { name: 'Ground floor plan' });
  expect(within(ground).getAllByRole('img', { name: 'Not available' })).toHaveLength(17);
  const tile = within(ground).getByRole('button', { name: 'Room 101, 1 of 2 beds taken' });
  fireEvent.pointerEnter(tile);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Bala');
  fireEvent.pointerLeave(tile);
  expect(screen.queryByRole('tooltip')).toBeNull();
  expect(screen.getByRole('button', { name: 'Room 300, 0 of 2 beds taken' })).toBeInTheDocument(); // Not on the plan yet.

  fireEvent.click(screen.getByRole('tab', { name: 'Floor 1' }));
  const first = screen.getByRole('group', { name: 'Floor 1 floor plan' });
  fireEvent.click(within(first).getByRole('button', { name: 'Room 202, 0 of 2 beds taken' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Request this room' }));
  await waitFor(() => expect(studentAPI.requestRoom).toHaveBeenCalledWith({ room_id: 3 }));
});

it('offers a room complaint, not another request, to someone who has a room', async () => {
  rooms[0] = room(1, '101', '0-u1', 1, { mine: true, occupants: [asha] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Room 101, your room, 1 of 2 beds taken' }));
  expect(await screen.findByRole('button', { name: 'Report a problem with this room' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByRole('button', { name: 'Room 300, 0 of 2 beds taken' }));
  expect(await screen.findByText(/You live in Room 101/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Request this room' })).toBeNull();
});
