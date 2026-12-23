import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, Dropdown, Input, InputNumber, Modal, Skeleton } from 'antd';
import { CircleAlert, MoreHorizontal, Plus, Redo2, Save, Undo2 } from 'lucide-react';
import {
  LAYOUT_LIMITS, LAYOUT_VERSION, SPACE_TYPES, buildPreset, createFloor, floorGeometry, floorIssues, floorSpaces,
  readLayout, rotatePoint, roomSlots, roomsBySlot, spaceTypeLabel,
} from '../../../../../shared/roomLayout.js';
import { compareRoomNumbers } from '../../../../../shared/roomAllocationRules';
import { wardenAPI } from '../../../services/api';
import { message } from '../../common/workspaceFeedback';
import confirmAction from '../../common/confirmAction';
import { PermissionButton } from '../../common/PermissionControls';
import WorkspaceAlert from '../../common/WorkspaceAlert';
import WorkspaceContextHeader from '../../common/WorkspaceContextHeader';
import { useScopeDraft } from '../../common/WorkspaceScope';
import StatusTabs from '../../ui/StatusTabs';
import FloorPlan, { planView } from '../../common/floor-plan/FloorPlan';
import PlanHandles, { SideLines, movable } from './PlanHandles';
import RoomTray from './RoomTray';
import SelectionBar from './SelectionBar';
import ShapePanel from './ShapePanel';
import useLayoutEditor from './useLayoutEditor';
import * as edit from './layoutActions';
import './RoomLayoutEditor.css';

const errorText = (error, fallback) => error.response?.data?.message || error.message?.replace(/^API Error:\s*/, '') || fallback;

export default function RoomLayoutEditor({ hostelName, backTo, backLabel = 'Back to Manage Rooms', extraActions }) {
  const editor = useLayoutEditor();
  const { state, dirty, change, begin, preview, reset } = editor;
  const [rooms, setRooms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [floorId, setFloorId] = useState(null);
  const [selection, setSelection] = useState(null);
  const [tab, setTab] = useState('shape');
  const [picked, setPicked] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [ghost, setGhost] = useState(null);
  const [frozenView, setFrozenView] = useState(null);
  const svgRef = useRef(null);
  const stopDrag = useRef(null);
  const nameEdit = useRef(false);
  useScopeDraft(dirty, saving);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [layoutResponse, roomsResponse] = await Promise.all([wardenAPI.getLayout(), wardenAPI.getRooms()]);
      const active = (roomsResponse.data?.data || []).filter(room => room.is_active !== false)
        .sort((a, b) => compareRoomNumbers(a.room_number, b.room_number));
      const layout = readLayout(layoutResponse.data?.data) || { version: LAYOUT_VERSION, revision: 0, floors: [createFloor(0, buildPreset('square'))] };
      const slots = roomSlots(layout);
      const placements = Object.fromEntries(Object.entries(roomsBySlot(active)).filter(([slot]) => slots.has(slot)).map(([slot, room]) => [room.id, slot]));
      setRooms(active);
      setFloorId(current => (layout.floors.some(floor => floor.id === current) ? current : layout.floors[0].id));
      setSelection(null);
      setPicked(null);
      reset({ layout, placements });
    } catch (err) {
      setError(errorText(err, 'Could not load the room layout.'));
    } finally {
      setLoading(false);
    }
  }, [reset]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => () => stopDrag.current?.(), []);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = event => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const floor = state && (edit.getFloor(state, floorId) || state.layout.floors[0]);
  const geometry = useMemo(() => floor && floorGeometry(floor), [floor]);
  const issues = useMemo(() => (floor ? floorIssues(floor, geometry) : []), [floor, geometry]);
  const problemIds = useMemo(() => new Set(issues.flatMap(issue => issue.ids || [])), [issues]);
  const roomsById = useMemo(() => new Map(rooms.map(room => [room.id, room])), [rooms]);

  const header = <WorkspaceContextHeader title="Room Layout Editor" headingAs="h1" scope={hostelName}
    description="Shape each floor, then place your rooms on it." backTo={backTo} backLabel={backLabel}
    actions={<>
      {extraActions}
      <Button icon={<Undo2 size={16} />} aria-label="Undo" disabled={!editor.canUndo} onClick={() => { editor.undo(); setSelection(null); setPicked(null); }} />
      <Button icon={<Redo2 size={16} />} aria-label="Redo" disabled={!editor.canRedo} onClick={() => { editor.redo(); setSelection(null); setPicked(null); }} />
      <PermissionButton permissionAction="edit" type="primary" icon={<Save size={16} />} loading={saving} disabled={!state || saving} onClick={save}>Save layout</PermissionButton>
    </>} />;

  async function save() {
    for (const item of state.layout.floors) {
      const unnamed = item.extras.find(extra => !extra.name.trim());
      const problem = unnamed ? 'Give every custom space a name.' : floorIssues(item)[0]?.message;
      if (problem) {
        setFloorId(item.id);
        setSelection(unnamed ? { kind: 'extra', id: unnamed.id } : null);
        message.error(`${item.name}: ${problem}`);
        return;
      }
    }
    setSaving(true);
    try {
      const response = await wardenAPI.saveLayout({
        layout: state.layout, placements: Object.entries(state.placements).map(([roomId, slot]) => ({ room_id: Number(roomId), slot })),
      });
      const layout = readLayout(response.data.data);
      reset({ ...state, layout });
      message.success('Layout saved.');
    } catch (err) {
      message.error(errorText(err, 'Could not save the layout. Your changes are still here, so try again.'));
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="module-page manage-rooms-page">{header}<div className="layout-panel"><Skeleton active paragraph={{ rows: 8 }} /></div></div>;
  if (error) return <div className="module-page manage-rooms-page">{header}
    <WorkspaceAlert type="error" showIcon title={error} action={<Button onClick={load}>Retry</Button>} /></div>;

  const id = floor.id;
  const placed = edit.placedOn(state, id);
  const unplaced = rooms.filter(room => !state.placements[room.id]);
  const spaces = floorSpaces(floor).filter(space => space.type === 'room');
  const placedCount = spaces.filter(space => placed[space.id]).length;
  const view = frozenView || planView(geometry.bounds);
  const select = next => { nameEdit.current = false; setSelection(next); };

  const placeOn = (spaceId, roomId) => {
    const space = floorSpaces(floor).find(item => item.id === spaceId);
    if (space?.type !== 'room') { message.warning(`That space is used as ${spaceTypeLabel(space?.type).toLowerCase()}. Choose a room space.`); return; }
    change(current => edit.placeRoom(current, id, spaceId, roomId));
    setPicked(null);
    select({ kind: 'space', id: spaceId });
  };

  /* ---------- Dragging ---------- */

  // Follows the pointer until it is released, wherever on the page that happens.
  const track = (event, { onMove, onEnd }) => {
    stopDrag.current?.();
    const pointer = event.pointerId;
    const same = next => next.pointerId === pointer;
    const move = next => { if (same(next)) onMove(next); };
    const end = next => { if (!same(next)) return; stop(); onEnd(next, next.type === 'pointercancel'); };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      stopDrag.current = null;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stopDrag.current = stop;
  };

  const dragShape = (event, target, move) => {
    if (event.button) return;
    event.preventDefault();
    event.currentTarget.focus?.({ preventScroll: true });
    select(target);
    // The view stays still during a drag, so the plan does not slide under the pointer.
    const toPlan = next => {
      const rect = svgRef.current.getBoundingClientRect();
      return [view.x + ((next.clientX - rect.left) / rect.width) * view.width, view.y + ((next.clientY - rect.top) / rect.height) * view.height];
    };
    const origin = toPlan(event);
    let started = false;
    track(event, {
      onMove: next => {
        const point = toPlan(next);
        if (!started) {
          if (Math.hypot(point[0] - origin[0], point[1] - origin[1]) < 3) return;
          started = true;
          setFrozenView(view);
          begin();
        }
        preview(current => move(current, point, next, origin));
      },
      onEnd: () => setFrozenView(null),
    });
  };

  const dragCorner = (event, wingId, corner) => dragShape(event, { kind: 'corner', wingId, corner },
    (current, point, next) => edit.moveCorner(current, id, wingId, corner, point, !next.altKey));
  const dragExtra = (event, extra) => dragShape(event, { kind: 'extra', id: extra.id },
    (current, point, _, origin) => edit.changeExtra(current, id, extra.id, { x: Math.round(extra.x + point[0] - origin[0]), y: Math.round(extra.y + point[1] - origin[1]) }));
  const dragSize = (event, extraId) => {
    const extra = floor.extras.find(item => item.id === extraId);
    dragShape(event, { kind: 'extra', id: extraId }, (current, point) => {
      const local = rotatePoint([point[0] - extra.x, point[1] - extra.y], -(extra.rotation || 0));
      const size = value => Math.min(2000, Math.max(20, Math.round(value / 10) * 10));
      const w = size(local[0] + extra.w / 2);
      const h = size(local[1] + extra.h / 2);
      const shift = rotatePoint([(w - extra.w) / 2, (h - extra.h) / 2], extra.rotation || 0);
      return edit.changeExtra(current, id, extraId, { w, h, x: Math.round(extra.x + shift[0]), y: Math.round(extra.y + shift[1]) });
    });
  };

  const dragRoom = (event, room, onPlan = false) => {
    if (event.button) return;
    const start = [event.clientX, event.clientY];
    let moving = false;
    const under = next => {
      const element = document.elementFromPoint(next.clientX, next.clientY);
      return { spaceId: element?.closest('[data-space]')?.dataset.space, inside: Boolean(element?.closest('.floor-plan')) };
    };
    track(event, {
      onMove: next => {
        if (!moving && Math.hypot(next.clientX - start[0], next.clientY - start[1]) < 6) return;
        moving = true;
        setGhost({ x: next.clientX, y: next.clientY, text: room.room_number, over: under(next).spaceId });
      },
      onEnd: (next, cancelled) => {
        setGhost(null);
        if (!moving || cancelled) return;
        const { spaceId, inside } = under(next);
        if (spaceId) placeOn(spaceId, room.id);
        else if (onPlan && !inside) { change(current => edit.removeRoom(current, room.id)); select(null); }
      },
    });
  };

  /* ---------- Actions ---------- */

  const chooseShape = (key, options, label) => {
    const apply = () => { change(current => edit.replaceShape(current, id, key, options)); select(null); };
    // Changing the side count keeps the kind of shape, so it does not need a question.
    if (!label || !placedCount) return apply();
    return confirmAction({ action: 'Change', record: `${floor.name} to ${label}`, confirmLabel: 'Change shape', keepLabel: 'Keep current shape', onConfirm: apply,
      consequence: 'Rooms move to the new shape in the same order. Any that do not fit go back to the list.' });
  };
  const addSpace = () => {
    const result = edit.addExtra(state, id);
    if (!result.id) { message.warning(`A floor can have at most ${LAYOUT_LIMITS.extras} custom spaces.`); return; }
    change(result.state);
    select({ kind: 'extra', id: result.id });
  };
  const placeRange = (roomIds, where) => {
    let targets = floorSpaces(floor);
    if (where === 'side') {
      const side = selection.kind === 'side' ? floor.wings.find(wing => wing.id === selection.wingId).sides[selection.side]
        : floor.wings.flatMap(wing => wing.sides).find(item => [...item.outer, ...item.inner].some(space => space.id === selection.id));
      targets = [...side.outer, ...side.inner];
    } else if (where === 'from') {
      const index = targets.findIndex(space => space.id === selection.id);
      targets = [...targets.slice(index), ...targets.slice(0, index)];
    }
    const free = edit.emptySpaces(state, id, targets).length;
    const count = Math.min(free, roomIds.length);
    if (!count) { message.warning('There are no empty room spaces there.'); return; }
    change(current => edit.fillRooms(current, id, roomIds, targets));
    setPicked(null);
    message.success(`${count} ${count === 1 ? 'room' : 'rooms'} placed.${count < roomIds.length ? ` ${roomIds.length - count} did not fit.` : ''}`);
  };
  const removeCorner = (wingId, corner) => {
    if (!edit.canRemoveCorner(floor.wings.find(wing => wing.id === wingId))) { message.warning('This shape needs its remaining corners.'); return; }
    change(current => edit.removeCorner(current, id, wingId, corner));
    select(null);
  };
  const removeExtra = extraId => { change(current => edit.removeExtra(current, id, extraId)); select(null); };
  const { wingId, side } = selection || {};
  const actions = {
    setRow: (row, count) => change(current => edit.setRowCount(current, id, wingId, side, row, count)),
    copyToAllSides: () => change(current => edit.copySideCounts(current, id, wingId, side)),
    addWing: () => { change(current => edit.addWing(current, id, wingId, side)); select(null); },
    removeWing: () => { change(current => edit.removeWing(current, id, wingId)); select(null); },
    removeCorner: () => removeCorner(wingId, selection.corner),
    setType: type => change(current => edit.setSpaceType(current, id, selection.id, type)),
    placeHere: roomId => placeOn(selection.id, roomId),
    unplace: roomId => change(current => edit.removeRoom(current, roomId)),
    beginName: () => { nameEdit.current = false; },
    renameExtra: name => {
      if (!nameEdit.current) { begin(); nameEdit.current = true; }
      preview(current => edit.changeExtra(current, id, selection.id, { name }));
    },
    changeExtra: values => change(current => edit.changeExtra(current, id, selection.id, values)),
    removeExtra: () => removeExtra(selection.id),
  };

  const goToFloor = next => { setFloorId(next); select(null); setPicked(null); };
  const newFloor = () => { const result = edit.addFloor(state); change(result.state); goToFloor(result.id); };
  const floors = state.layout.floors;
  const floorMenu = {
    items: [
      { key: 'rename', label: 'Rename floor' },
      ...(floors.length > 1 ? [{ key: 'copy', label: 'Copy shape from', children: floors.filter(item => item.id !== id).map(item => ({ key: `copy:${item.id}`, label: item.name })) },
        { type: 'divider' }, { key: 'remove', label: 'Remove floor', danger: true }] : []),
    ],
    onClick: ({ key }) => {
      if (key === 'rename') setRenaming({ name: floor.name, number: floor.number });
      else if (key === 'remove') confirmAction({ action: 'Remove', record: floor.name, danger: true, confirmLabel: 'Remove floor',
        consequence: 'Its shape is removed and its rooms go back to the list. The rooms and their residents are not affected.',
        onConfirm: () => { change(current => edit.removeFloor(current, id)); goToFloor(floors.find(item => item.id !== id).id); } });
      else {
        const source = floors.find(item => `copy:${item.id}` === key);
        confirmAction({ action: 'Copy', record: `the ${source.name} shape to ${floor.name}`, confirmLabel: 'Copy shape',
          consequence: `${floor.name} is replaced, and its placed rooms go back to the list.`,
          onConfirm: () => { change(current => edit.copyFloorShape(current, source.id, id)); select(null); } });
      }
    },
  };
  const renameError = renaming && (!renaming.name.trim() ? 'Enter a floor name.' : renaming.number == null ? 'Enter a floor number.'
    : floors.some(item => item.id !== id && item.number === renaming.number) ? 'Another floor uses this number.' : '');

  const describeSpace = space => {
    const room = roomsById.get(placed[space.id]);
    const label = room ? `Room ${room.room_number}` : space.type === 'room' ? 'Empty room space' : spaceTypeLabel(space.type);
    const facility = SPACE_TYPES.find(type => type.value === space.type);
    return {
      text: room ? String(room.room_number) : space.type === 'room' ? '+' : facility.short,
      tone: room ? 'placed' : space.type === 'room' ? 'empty' : space.type === 'gap' ? 'gap' : 'facility',
      label: problemIds.has(space.id) ? `${label}, overlaps another space` : label,
      onPress: () => (picked ? placeOn(space.id, picked) : select({ kind: 'space', id: space.id })),
      props: room ? { onPointerDown: event => dragRoom(event, room, true), style: { touchAction: 'none', cursor: 'grab' } } : undefined,
    };
  };

  return <div className="module-page manage-rooms-page">
    {header}
    <div className="layout-floors">
      <StatusTabs label="Floors" value={id} onChange={goToFloor} tabs={floors.map(item => ({ key: item.id, label: item.name }))} />
      {floors.length < LAYOUT_LIMITS.floors && <Button icon={<Plus size={16} />} onClick={newFloor}>Add floor</Button>}
      <Dropdown menu={floorMenu} trigger={['click']}><Button icon={<MoreHorizontal size={16} />} aria-label={`More actions for ${floor.name}`} /></Dropdown>
      <p>{spaces.length} room {spaces.length === 1 ? 'space' : 'spaces'} · {placedCount} placed · {spaces.length - placedCount} empty</p>
    </div>
    <div className="layout-workspace"><div className="layout-editor">
      <aside className="layout-panel">
        <StatusTabs label="Editing" value={tab} onChange={setTab} tabs={[{ key: 'shape', label: 'Shape' }, { key: 'rooms', label: 'Rooms to place', count: unplaced.length }]} />
        {tab === 'shape' ? <ShapePanel floor={floor} onShape={chooseShape} onRotate={() => change(current => edit.rotateFloor(current, id))} onAddSpace={addSpace}
          onRooms={count => change(current => floor.wings[0].sides.reduce((next, _, index) => edit.setRowCount(next, id, floor.wings[0].id, index, 'outer', count), current))} />
          : <RoomTray key={id} floor={floor} unplaced={unplaced} hasRooms={rooms.length > 0} picked={picked} selection={selection} onPick={setPicked}
            onDragStart={dragRoom} onPlaceRange={placeRange} hasPlaced={placedCount > 0}
            onClear={() => { change(current => edit.clearRooms(current, id)); select(null); }} />}
      </aside>
      <section className="layout-canvas" aria-label="Floor plan editor">
        <FloorPlan className={ghost ? 'is-dragging' : ''} floor={floor} geometry={geometry} view={view} svgRef={svgRef} problemIds={problemIds}
          selectedId={ghost?.over || (['space', 'extra'].includes(selection?.kind) ? selection.id : undefined)} describeSpace={describeSpace}
          sides={<SideLines geometry={geometry} selection={selection} onSelect={select} />}
          extraProps={extra => ({ style: { touchAction: 'none', cursor: 'move' }, ...movable({
            label: `${extra.name || 'Unnamed'}, custom space. Arrow keys move it, Delete removes it.`,
            onSelect: () => select({ kind: 'extra', id: extra.id }),
            onMove: ([dx, dy]) => change(current => edit.changeExtra(current, id, extra.id, { x: extra.x + dx, y: extra.y + dy })),
            onRemove: () => removeExtra(extra.id), onPointerDown: event => dragExtra(event, extra),
          }) })}
          notice={<div className="layout-issues" aria-live="polite">{issues.length > 0 && <ul>
            {issues.map(issue => <li key={issue.message}><CircleAlert size={15} aria-hidden="true" />{issue.message}</li>)}</ul>}</div>}>
          <PlanHandles geometry={geometry} selection={selection} extra={selection?.kind === 'extra' ? geometry.extras.find(extra => extra.id === selection.id) : null}
            onSelect={select} onDragCorner={dragCorner} onDragSize={dragSize} onRemoveCorner={removeCorner}
            onAddCorner={(wing, index) => { change(current => edit.addCorner(current, id, wing, index)); select({ kind: 'corner', wingId: wing, corner: index + 1 }); }}
            onMoveCorner={(wing, corner, point) => { change(current => edit.moveCorner(current, id, wing, corner, point)); select({ kind: 'corner', wingId: wing, corner }); }} />
        </FloorPlan>
        <SelectionBar floor={floor} selection={selection} placed={placed} rooms={roomsById} unplaced={unplaced} onClear={() => select(null)} actions={actions} />
      </section>
    </div></div>
    <Modal open={Boolean(renaming)} title="Rename floor" okText="Save name" onCancel={() => setRenaming(null)} okButtonProps={{ disabled: Boolean(renameError) }}
      onOk={() => { change(current => edit.updateFloor(current, id, item => ({ ...item, name: renaming.name.trim(), number: renaming.number }))); setRenaming(null); }}>
      {renaming && <div className="layout-rename">
        <label className="layout-field"><span>Floor name</span><Input maxLength={LAYOUT_LIMITS.name} value={renaming.name} onChange={event => setRenaming({ ...renaming, name: event.target.value })} /></label>
        <label className="layout-field"><span>Floor number in Manage Rooms</span><InputNumber min={-5} max={100} precision={0} value={renaming.number} onChange={number => setRenaming({ ...renaming, number })} /></label>
        <p className={renameError ? 'layout-error' : 'layout-hint'}>{renameError || 'Rooms with this floor number are listed first.'}</p>
      </div>}
    </Modal>
    {ghost && createPortal(<div className="layout-ghost" style={{ left: ghost.x, top: ghost.y }} aria-hidden="true">{ghost.text}</div>, document.body)}
  </div>;
}
