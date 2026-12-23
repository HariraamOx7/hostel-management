import React from 'react';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Modal } from 'antd';
import RoomLayoutEditor from './RoomLayoutEditor';
import * as edit from './layoutActions';
import { buildPreset, createFloor, floorIssues, floorSpaces } from '../../../../../shared/roomLayout.js';
import { wardenAPI } from '../../../services/api';
import { message } from '../../common/workspaceFeedback';

// Visibility checks on hundreds of SVG shapes are very slow in jsdom.
configure({ defaultHidden: true });
vi.setConfig({ testTimeout: 30000 });
vi.mock('../../../services/api', () => ({ wardenAPI: { getLayout: vi.fn(), getRooms: vi.fn(), saveLayout: vi.fn() } }));
vi.mock('../../common/workspaceFeedback', () => ({ message: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

const room = (id, floor = 0, layout_slot = null) => ({ id, room_number: String(100 * (floor + 1) + id), floor, layout_slot, is_active: true, RoomType: { capacity: 2 } });
const layout = (...floors) => ({ version: 2, revision: 4, floors });
const hexagon = () => layout(createFloor(0, buildPreset('hexagon')), createFloor(1, buildPreset('hexagon')));

beforeAll(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
beforeEach(() => {
  wardenAPI.getLayout.mockResolvedValue({ data: { data: { layout_json: JSON.stringify(hexagon()) } } });
  wardenAPI.getRooms.mockResolvedValue({ data: { data: [room(1, 0, '0-u1'), room(2), room(3), room(4, 1), { ...room(5), is_active: false }] } });
  wardenAPI.saveLayout.mockImplementation(async body => ({ data: { data: { layout_json: JSON.stringify({ ...body.layout, revision: 5 }) } } }));
});
afterEach(() => { cleanup(); Modal.destroyAll(); vi.clearAllMocks(); delete document.elementFromPoint; });

async function open() {
  render(<MemoryRouter><RoomLayoutEditor hostelName="Hostel II" backTo="/create-room" /></MemoryRouter>);
  await screen.findByRole('group', { name: 'Ground floor plan' });
}
const plan = () => screen.getByRole('group', { name: /floor plan$/ });
const sides = () => within(plan()).getAllByRole('button', { name: /^Side \d+$/ });
const saved = async () => {
  const calls = wardenAPI.saveLayout.mock.calls.length;
  const button = screen.getByRole('button', { name: /Save layout/ });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
  await waitFor(() => expect(wardenAPI.saveLayout).toHaveBeenCalledTimes(calls + 1));
  return wardenAPI.saveLayout.mock.lastCall[0];
};
const pointer = (target, type, x, y, extra = {}) => fireEvent(target, Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, ...extra }), { pointerId: 1 }));
function drag(from, spaceId, inside = true) {
  document.elementFromPoint = () => (spaceId ? plan().querySelector(`[data-space="${spaceId}"]`) : inside ? plan() : document.body);
  act(() => pointer(from, 'pointerdown', 0, 0));
  act(() => pointer(window, 'pointermove', 60, 60));
  act(() => pointer(window, 'pointerup', 60, 60));
}
const chip = name => screen.getByRole('button', { name: new RegExp(`^Room ${name}, 2 beds`) });

it('loads a hexagon with its rooms and saves shape and positions', async () => {
  await open();
  expect(sides()).toHaveLength(6);
  expect(within(plan()).getByRole('button', { name: 'Room 101' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: /Rooms to place/ }));
  fireEvent.click(chip(102));
  fireEvent.click(plan().querySelector('[data-space="u2"]'));
  const body = await saved();
  expect(body.placements).toEqual([{ room_id: 1, slot: '0-u1' }, { room_id: 2, slot: '0-u2' }]);
  expect(body.layout.revision).toBe(4);
  await waitFor(() => expect(message.success).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect((await saved()).layout.revision).toBe(5);
});
it('changes the number of sides, side counts and corners, with undo', async () => {
  await open();
  const count = screen.getByRole('spinbutton', { name: 'Number of sides' });
  fireEvent.change(count, { target: { value: '8' } });
  fireEvent.blur(count);
  expect(sides()).toHaveLength(8);
  expect(within(plan()).getByRole('button', { name: 'Room 101' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(sides()).toHaveLength(6);
  fireEvent.click(within(plan()).getByRole('button', { name: 'Add a corner on side 1' }));
  expect(sides()).toHaveLength(7);
  const corner = within(plan()).getByRole('button', { name: /^Corner 2\./ });
  fireEvent.keyDown(corner, { key: 'ArrowUp' });
  fireEvent.keyDown(corner, { key: 'Delete' });
  expect(sides()).toHaveLength(6);
  fireEvent.click(sides()[0]);
  const outside = screen.getByRole('spinbutton', { name: 'Outside rooms' });
  fireEvent.change(outside, { target: { value: '6' } });
  fireEvent.blur(outside);
  const { layout: result } = await saved();
  expect(result.floors[0].wings[0].sides[0].outer).toHaveLength(6);
  expect(result.floors[1].wings[0].sides[0].outer).toHaveLength(3);
});
it('drags a corner as one undo step', async () => {
  await open();
  vi.spyOn(plan(), 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 500, height: 500 });
  const corner = within(plan()).getByRole('button', { name: /^Corner 1\./ });
  const before = corner.querySelector('.layout-handle').getAttribute('cx');
  act(() => pointer(corner, 'pointerdown', 100, 100));
  for (const x of [80, 60, 40]) act(() => pointer(window, 'pointermove', x, 90));
  act(() => pointer(window, 'pointerup', 40, 90));
  expect(corner.querySelector('.layout-handle').getAttribute('cx')).not.toBe(before);
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(corner.querySelector('.layout-handle').getAttribute('cx')).toBe(before);
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
});
it('drags rooms to place, swap and take them off the plan', async () => {
  await open();
  fireEvent.click(screen.getByRole('tab', { name: /Rooms to place/ }));
  drag(chip(102), 'u4');
  expect(within(plan()).getByRole('button', { name: 'Room 102' })).toHaveAttribute('data-space', 'u4');
  drag(plan().querySelector('[data-space="u4"]'), 'u1');
  expect(plan().querySelector('[data-space="u1"]')).toHaveAttribute('aria-label', 'Room 102');
  expect(plan().querySelector('[data-space="u4"]')).toHaveAttribute('aria-label', 'Room 101');
  drag(plan().querySelector('[data-space="u4"]'), null);
  expect(within(plan()).getByRole('button', { name: 'Room 101' })).toBeInTheDocument();
  drag(plan().querySelector('[data-space="u4"]'), null, false);
  expect(within(plan()).queryByRole('button', { name: 'Room 101' })).toBeNull();
  expect(chip(101)).toBeInTheDocument();
});
it('places a range on the current floor only', async () => {
  await open();
  fireEvent.click(screen.getByRole('tab', { name: /Rooms to place/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Place 2 rooms' }));
  expect((await saved()).placements).toEqual([1, 2, 3].map(id => ({ room_id: id, slot: `0-u${id}` })));
  fireEvent.click(screen.getByRole('tab', { name: 'Floor 1' }));
  expect(within(plan()).queryByRole('button', { name: 'Room 101' })).toBeNull();
});
it('adds, names, moves, resizes and removes a custom space', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Add a custom space' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: /Save layout/ }));
  expect(message.error).toHaveBeenCalledWith('Ground: Give every custom space a name.');
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Garden' } });
  const width = screen.getByRole('spinbutton', { name: 'Width' });
  fireEvent.change(width, { target: { value: '90' } });
  fireEvent.blur(width);
  fireEvent.keyDown(within(plan()).getByRole('button', { name: /^Garden, custom space/ }), { key: 'ArrowRight' });
  const start = edit.addExtra({ layout: hexagon(), placements: {} }, '0').state.layout.floors[0].extras[0].x;
  const [extra] = (await saved()).layout.floors[0].extras;
  expect(extra).toMatchObject({ name: 'Garden', w: 90, x: start + 10 });
  fireEvent.click(screen.getByRole('button', { name: 'Remove space' }));
  expect(within(plan()).queryByRole('button', { name: /^Garden/ })).toBeNull();
});
it('explains a problem and does not save it', async () => {
  const broken = hexagon();
  broken.floors[1].wings[0].points[0] = [2000, 2000];
  wardenAPI.getLayout.mockResolvedValue({ data: { data: { layout_json: JSON.stringify(broken) } } });
  await open();
  fireEvent.click(screen.getByRole('button', { name: /Save layout/ }));
  expect(message.error).toHaveBeenCalledWith(expect.stringMatching(/^Floor 1: /));
  expect(wardenAPI.saveLayout).not.toHaveBeenCalled();
  expect(screen.getByRole('tab', { name: 'Floor 1' })).toHaveAttribute('aria-selected', 'true');
});
it('keeps edits when saving fails and shows the server message', async () => {
  wardenAPI.saveLayout.mockRejectedValue(new Error('API Error: Someone else saved this layout.'));
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Rotate 15°' }));
  await saved();
  await waitFor(() => expect(message.error).toHaveBeenCalledWith('Someone else saved this layout.'));
  expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
});
it('adds a wing on any side of a shape without overlaps, and copies floors', () => {
  const state = { layout: layout(createFloor(0, buildPreset('hexagon'))), placements: { 1: '0-u2', 2: '0-u5' } };
  for (let side = 0; side < 6; side++) {
    const next = edit.addWing(state, '0', 'w1', side);
    expect(floorIssues(next.layout.floors[0])).toEqual([]);
  }
  expect(edit.addWing(state, '0', 'w1', 0).placements).toEqual({ 2: '0-u5' });
  const crowded = structuredClone(state);
  crowded.layout.floors[0].extras = [{ id: 'x1', name: 'Garden', ...crowded.layout.floors[0].wings[0].points.reduce((at, [x, y]) => ({ x: at.x, y: Math.min(at.y, y) }), { x: 0, y: 0 }), w: 110, h: 60, rotation: 0 }];
  for (const key of ['square', 'hexagon', 'plus', 'line']) expect(floorIssues(edit.replaceShape(crowded, '0', key).layout.floors[0])).toEqual([]);
  const added = edit.addFloor(state);
  expect(added.state.placements).toEqual(state.placements);
  expect(floorSpaces(edit.getFloor(added.state, added.id))).toHaveLength(18);
  expect(edit.removeFloor(added.state, '0').placements).toEqual({});
});
