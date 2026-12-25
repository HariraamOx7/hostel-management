import React, { useEffect, useRef, useState } from 'react';
import { Button } from 'antd';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { CORRIDOR, SPACE_TYPES, floorGeometry, spaceTypeLabel } from '../../../../../shared/roomLayout.js';
import './FloorPlan.css';

const PADDING = 22;
const polygon = points => points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
const shorten = (text, width) => {
  const room = Math.max(3, Math.floor(width / 6.8));
  return text.length > room ? `${text.slice(0, room - 1)}…` : text;
};

export const planView = ({ x, y, width, height }, padding = PADDING) => ({
  x: x - padding, y: y - padding, width: width + padding * 2, height: height + padding * 2,
});

// Enter and Space work on every plan button, as they do on an HTML button.
export const pressable = (onPress, label, extra = {}) => ({
  role: 'button', tabIndex: 0, 'aria-label': label, onClick: onPress,
  onKeyDown: event => {
    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onPress(event); }
  },
  ...extra,
});

const facility = space => (space.type === 'gap' ? null
  : { text: space.label || SPACE_TYPES.find(type => type.value === space.type)?.short, tone: 'facility', label: space.label || spaceTypeLabel(space.type) });

/*
 * Draws one floor. `describeRoom(space)` supplies what a room space shows:
 * { text, detail, tone, label, onPress, props }, plus `beds` ({ taken, total }, drawn as dots
 * in place of the detail), `flag` for a room needing attention and `dim`. Editors add their own layers through
 * `describeSpace` (all spaces), `sides`, `extraProps` and `children`.
 */
export default function FloorPlan({
  floor, geometry = floorGeometry(floor), view = planView(geometry.bounds), label, describeRoom, describeSpace,
  selectedId, problemIds, extraProps, sides, children, svgRef, notice, className = '',
}) {
  const scroller = useRef(null);
  const [available, setAvailable] = useState(0);
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    const element = scroller.current;
    if (!element) return undefined;
    const measure = () => setAvailable(element.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => { setZoom(null); }, [floor.id]);

  const fit = available ? available / view.width : 1;
  // Labels stay readable by default: they hold their size while the plan shrinks a
  // little, and a building too wide for that scrolls.
  const scale = zoom ?? Math.min(1.35, Math.max(0.85, fit));
  const text = Math.min(1.4, Math.max(1, 1 / scale));
  const change = factor => setZoom(Math.min(2.5, Math.max(0.3, scale * factor)));

  const describe = describeSpace || (space => (space.type === 'room' ? describeRoom?.(space) : facility(space)));

  return <div className={`floor-plan ${className}`.trim()}>
    <div className="floor-plan-zoom" role="group" aria-label="Zoom">
      <Button type="text" icon={<Minus size={16} />} aria-label="Zoom out" onClick={() => change(1 / 1.2)} />
      <Button type="text" icon={<Plus size={16} />} aria-label="Zoom in" onClick={() => change(1.2)} />
      <Button type="text" icon={<Maximize2 size={15} />} aria-label="Fit the whole floor" onClick={() => setZoom(Math.min(1.35, fit))} />
    </div>
    <div className="floor-plan-scroller" ref={scroller}>
      <svg ref={svgRef} role="group" aria-label={label || `${floor.name} floor plan`} className="floor-plan-svg" style={{ '--plan-text': text }}
        width={view.width * scale} height={view.height * scale} viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}>
        {geometry.wings.map(wing => wing.closed
          ? <polygon key={wing.id} className="floor-plan-corridor is-closed" points={polygon(wing.points)} strokeWidth={CORRIDOR * 2} />
          : <polyline key={wing.id} className="floor-plan-corridor" points={polygon(wing.points)} strokeWidth={CORRIDOR * 2} />)}
        {sides}
        {geometry.extras.map(extra => <g key={extra.id} aria-label={extra.name} role="img" {...extraProps?.(extra)}
          className={`floor-plan-extra${selectedId === extra.id ? ' is-selected' : ''}${problemIds?.has(extra.id) ? ' has-problem' : ''}`}>
          <polygon points={polygon(extra.corners)} />
          <text x={extra.x} y={extra.y + 4.5 * text}>{shorten(extra.name || 'Unnamed', extra.w / text)}</text>
        </g>)}
        {geometry.spaces.map(space => {
          const info = describe(space);
          if (!info) return null;
          const button = info.onPress ? pressable(info.onPress, [info.label, space.type === 'room' && describeSpace == null && space.label].filter(Boolean).join(' · ')) : { role: 'img', 'aria-label': info.label };
          const [x, y] = space.center;
          const annotation = space.type === 'room' && info.text !== space.label && space.label?.split(' (')[0];
          const detail = annotation || info.detail;
          const dots = !annotation && info.beds && info.beds.total > 0 && info.beds.total * 9 * text <= space.width - 4 ? info.beds : null;
          const topRight = [...space.corners].sort((a, b) => (a[1] - a[0]) - (b[1] - b[0]))[0];
          const corner = topRight.map((value, axis) => value * 0.74 + space.center[axis] * 0.26);
          return <g key={space.id} data-space={space.id} {...button} {...info.props}
            className={`floor-plan-space is-${info.tone || 'empty'}${info.onPress ? ' is-button' : ''}${info.dim ? ' is-dim' : ''}${selectedId === space.id ? ' is-selected' : ''}${problemIds?.has(space.id) ? ' has-problem' : ''}`}>
            {space.label && <title>{space.label}</title>}
            <polygon points={polygon(space.corners)} />
            {info.text && <text x={x} y={detail ? y + 1 - 3 * text : y + 4.5 * text}>{shorten(info.text, space.width / text)}</text>}
            {dots && Array.from({ length: dots.total }, (_, index) => <circle key={index} r={3 * text}
              className={`floor-plan-bed${index < dots.taken ? ' is-taken' : ''}`} cx={x + (index - (dots.total - 1) / 2) * 9 * text} cy={y - 2 + 11 * text} />)}
            {info.flag && <g className="floor-plan-flag"><circle cx={corner[0]} cy={corner[1]} r={6 * text} /><text x={corner[0]} y={corner[1] + 3.6 * text}>!</text></g>}
            {detail && !dots && <text className="floor-plan-detail" x={x} y={y - 2 + 15 * text}>{annotation ? shorten(detail, space.width / text) : detail}</text>}
          </g>;
        })}
        {children}
      </svg>
    </div>
    {notice}
  </div>;
}
