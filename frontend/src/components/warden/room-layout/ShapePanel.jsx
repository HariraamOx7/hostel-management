import React from 'react';
import { Button, InputNumber, Select } from 'antd';
import { Plus, RotateCw } from 'lucide-react';
import { PRESETS } from '../../../../../shared/roomLayout.js';

const ICONS = {
  triangle: 'M13 4 23 22H3Z', square: 'M4 4H22V22H4Z', pentagon: 'M13 3 23 11 19 23H7L3 11Z', hexagon: 'M8 4H18L24 13 18 22H8L2 13Z',
  octagon: 'M9 3H17L23 9V17L17 23H9L3 17V9Z', line: 'M2 13H24', l: 'M5 3V22H23', u: 'M4 23V4H22V23', t: 'M3 5H23M13 5V23', h: 'M5 3V23M21 3V23M5 13H21',
  plus: 'M13 3V23M3 13H23', y: 'M4 5 13 13 22 5M13 13V23',
};

export default function ShapePanel({ floor, onShape, onRooms, onRotate, onAddSpace, onAddRoom, selectedSide, onSelectSide }) {
  const polygon = floor.wings.length === 1 && floor.wings[0].closed ? floor.wings[0] : null;
  const counts = polygon?.sides.map(side => side.outer.length);
  return <div className="layout-shape">
    <h2>Start from a shape</h2>
    <div className="layout-gallery" role="group" aria-label="Building shapes">
      {PRESETS.map(({ key, label }) => <button key={key} type="button" onClick={() => onShape(key, undefined, label)}>
        <svg viewBox="0 0 26 26" aria-hidden="true"><path d={ICONS[key]} /></svg>{label}
      </button>)}
    </div>
    <p className="layout-hint">Then drag any corner to make it your own.</p>
    {polygon && <>
      <div className="layout-setting">
        <span id="layout-sides">Number of sides</span>
        <InputNumber aria-labelledby="layout-sides" min={3} max={12} precision={0} value={polygon.points.length}
          onChange={sides => { if (sides) onShape('polygon', { sides, rooms: Math.max(1, Math.round(counts.reduce((sum, count) => sum + count, 0) / sides)) }); }} />
      </div>
      <div className="layout-setting">
        <span id="layout-side-rooms">Rooms on every side</span>
        <InputNumber aria-labelledby="layout-side-rooms" min={0} max={40} precision={0} value={counts.every(count => count === counts[0]) ? counts[0] : null}
          placeholder="Mixed" onChange={count => { if (count != null) onRooms(count); }} />
      </div>
    </>}
    <div className="layout-setting">
      <span id="layout-edit-side">Edit a side</span>
      <Select aria-labelledby="layout-edit-side" value={selectedSide} placeholder="Select side"
        options={floor.wings.flatMap((wing, wingIndex) => wing.sides.map((_, index) => ({
          value: wing.id + ':' + index,
          label: (floor.wings.length > 1 ? `Wing ${wingIndex + 1}, ` : '') + `Side ${index + 1}`,
        })))}
        onChange={value => {
          const [wingId, side] = value.split(':');
          onSelectSide({ kind: 'side', wingId, side: Number(side) });
        }} />
    </div>
    <div className="layout-shape-actions">
      <Button icon={<Plus size={16} />} onClick={onAddRoom}>Add custom room</Button>
      <Button icon={<Plus size={16} />} onClick={onAddSpace}>Add a custom space</Button>
      <Button icon={<RotateCw size={15} />} onClick={onRotate}>Rotate 15°</Button>
    </div>
  </div>;
}
