import { message } from '../common/workspaceFeedback';
import { PermissionButton } from '../common/PermissionControls';
import WorkspaceContextHeader from '../common/WorkspaceContextHeader';
import { useWardenHostelName } from './WardenWorkspace';
import React, { useCallback, useMemo, useState, useEffect } from "react";
import { Link, useSearchParams } from 'react-router-dom';
import { DndProvider, useDrag, useDrop } from "react-dnd";
import { HTML5Backend } from "react-dnd-html5-backend";
import { 
  Bed, ShieldCheck, ShowerHead, Trash2,
  MapPin, X, Laptop, Save, Home, MoveRight
} from "lucide-react";
import { wardenAPI } from "../../services/api"; 
import BulkRoomCreator from '../common/BulkRoomCreator';
import { useAuth } from '../../context/AuthContext';
import WardenRoomTemplates from './WardenRoomTemplates';
import { useScopeDraft } from '../common/WorkspaceScope';
import './CreateRoom.css';

/* ---------- ARCHITECTURAL CONSTANTS ---------- */

const ROOM_TYPES = {
  STUDENT: { key: "STUDENT", name: "Student Room", icon: Bed },
  WARDEN: { key: "WARDEN", name: "Warden Office", icon: ShieldCheck },
  FACULTY_ROOM: { key: "FACULTY_ROOM", name: "Faculty (Ensuite)", icon: Laptop },
  WASHROOM: { key: "WASHROOM", name: "Common Toilets", icon: ShowerHead },
};

/* ---------- DYNAMIC GRID GENERATOR ---------- */

const generateArchitecturalGrid = (config) => {
  const { building_type, top_rooms, bottom_rooms, left_rooms, right_rooms, orientation, open_side } = config;
  const width = Math.max(top_rooms || 0, bottom_rooms || 0) + 2;
  const height = Math.max(left_rooms || 0, right_rooms || 0) + 2;
  const grid = Array(height).fill(0).map(() => Array(width).fill("EMPTY"));

  const setType = (r, c, type) => { if (grid[r] && grid[r][c] !== undefined) grid[r][c] = type; };

  const hasTop = building_type === 'square' || (building_type === 'u' && open_side !== 't') || (building_type === 'l' && orientation.includes('t')) || building_type === 'single';
  const hasBottom = building_type === 'square' || (building_type === 'u' && open_side !== 'b') || (building_type === 'l' && orientation.includes('b'));
  const hasLeft = building_type === 'square' || (building_type === 'u' && open_side !== 'l') || (building_type === 'l' && orientation.includes('l'));
  const hasRight = building_type === 'square' || (building_type === 'u' && open_side !== 'r') || (building_type === 'l' && orientation.includes('r'));

  setType(0, 0, "VOID"); setType(0, width - 1, "VOID");
  setType(height - 1, 0, "VOID"); setType(height - 1, width - 1, "VOID");

  if (hasTop) for (let i = 1; i <= top_rooms; i++) { setType(0, i, "ROOM"); setType(1, i, "WALK_t"); }
  if (hasBottom) for (let i = 1; i <= bottom_rooms; i++) { setType(height - 1, i, "ROOM"); setType(height - 2, i, "WALK_b"); }
  if (hasLeft) for (let j = 1; j <= left_rooms; j++) { setType(j, 0, "ROOM"); setType(j, 1, "WALK_l"); }
  if (hasRight) for (let j = 1; j <= right_rooms; j++) { setType(j, width - 1, "ROOM"); setType(j, width - 2, "WALK_r"); }

  return grid;
};

const entranceNames = { t: 'Top', l: 'Left', r: 'Right', b: 'Bottom' };

export default function HostelBlueprintDesigner() {
  const { user } = useAuth();
  const hostelName = useWardenHostelName();
  const [params] = useSearchParams();
  const editingLayout = params.get('tab') === 'layout';
  const directoryParams = new URLSearchParams(params);
  directoryParams.delete('tab');
  const editorParams = new URLSearchParams(directoryParams);
  editorParams.set('tab', 'layout');
  const directoryUrl = { pathname: '/create-room', search: directoryParams.toString() };
  const [loading, setLoading] = useState(false);
  const [config, setConfig] = useState({
    building_type: 'u',
    entrance_side: 'b',
    floors: 1,
    top_rooms: 6,
    bottom_rooms: 4,
    left_rooms: 4,
    right_rooms: 4,
    orientation: 'tl',
    open_side: 'b'
  });

  const [cellData, setCellData] = useState({});
  const [activeModal, setActiveModal] = useState(null);
  const [layoutDirty, setLayoutDirty] = useState(false);
  useScopeDraft(layoutDirty, loading);
  const changeConfig = next => { setLayoutDirty(true); setConfig(next); };

  useEffect(() => { window.scrollTo(0, 0); }, [editingLayout]);

  // 1. DEBUG: Load Existing Data on Mount
  useEffect(() => {
    const fetchExistingLayout = async () => {
      try {
        const res = await wardenAPI.getLayout();
        if (res.data?.data) {
          const dbData = res.data.data;
          setConfig({
            building_type: dbData.building_type,
            entrance_side: dbData.entrance_side,
            floors: dbData.floors,
            top_rooms: dbData.top_rooms,
            bottom_rooms: dbData.bottom_rooms,
            left_rooms: dbData.left_rooms,
            right_rooms: dbData.right_rooms,
            orientation: dbData.orientation || 'tl',
            open_side: dbData.open_side || 'b'
          });
          if (dbData.layout_json) {
            setCellData(JSON.parse(dbData.layout_json));
          }
        }
      } catch (err) {
        message.error('Could not load the saved layout.');
      }
    };
    fetchExistingLayout();
  }, []);

  const grid = useMemo(() => generateArchitecturalGrid(config), [config]);


  const handleCommit = async () => {

    setLoading(true);
    try {
      const payload = {
        building_type: config.building_type,
        entrance_side: config.entrance_side,
        floors: Number(config.floors),
        top_rooms: Number(config.top_rooms),
        bottom_rooms: Number(config.bottom_rooms),
        left_rooms: Number(config.left_rooms),
        right_rooms: Number(config.right_rooms),
        orientation: config.building_type === 'l' ? config.orientation : null,
        open_side: config.building_type === 'u' ? config.open_side : null,
        layout_json: JSON.stringify(cellData)
      };


      const response = await wardenAPI.saveLayout(payload);
      

      if (response.data?.success || response.success) {
        setLayoutDirty(false);
        message.success("Layout saved.");
      } else {
        throw new Error(response.data?.message || "Server rejected data");
      }
    } catch {
      message.error('Could not save the layout. Check the room details and retry.');
    } finally {
      setLoading(false);
    }
  };

  const handleDrop = (slot, item) => {
    setLayoutDirty(true);

    setCellData(prev => ({
      ...prev,
      [slot]: { 
        typeKey: item.typeKey,
        room_number: `R-${1100 + Math.floor(Math.random() * 99)}` 
      }
    }));
  };

  if (!editingLayout) return <div className="module-page manage-rooms-page">
    <WorkspaceContextHeader title="Manage Rooms" headingAs="h1" scope={hostelName}
      description={hostelName ? `Create, organize, and manage rooms in ${hostelName}.` : 'Create, organize, and manage hostel rooms.'} />
    <BulkRoomCreator isAdmin={user?.role === 'admin'} showRooms />
    <Link className="manage-rooms-editor-link" to={{ pathname: '/create-room', search: editorParams.toString() }}>Room Layout Editor</Link>
  </div>;

  return (
    <DndProvider backend={HTML5Backend}>
      <div className="module-page manage-rooms-page">
        <WorkspaceContextHeader title="Room Layout Editor" headingAs="h1" scope={hostelName}
          description="Arrange rooms and set the building entrance." backTo={directoryUrl} backLabel="Back to Manage Rooms"
          actions={<>
            {user?.role !== 'admin' && <WardenRoomTemplates />}
            <PermissionButton permissionAction="edit" type="primary" icon={<Save size={16} />} loading={loading}
              disabled={loading} onClick={handleCommit}>Save Layout</PermissionButton>
          </>} />
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          
          {/* Sidebar Controls */}
          <aside className="min-w-0 space-y-6 xl:col-span-3">
            
            <section className="bg-white p-5 border border-blue-100 shadow-sm rounded-surface">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-blue-900 mb-5 border-b pb-2 flex items-center gap-2">
                <Home size={14} /> Block Structure
              </h3>
              <div className="space-y-4">
                <div>
                  <label className="text-[8px] font-black text-slate-400 uppercase">Building Shape</label>
                  <select className="w-full border-2 border-slate-50 p-2 text-xs font-bold uppercase outline-none focus:border-blue-900" value={config.building_type} onChange={e => changeConfig({...config, building_type: e.target.value})}>
                    <option value="single">Single (Linear)</option>
                    <option value="l">L-Shaped</option>
                    <option value="u">U-Shaped</option>
                    <option value="square">Square / Courtyard</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-4 border-t pt-4">
                  {['top', 'bottom', 'left', 'right'].map(side => (
                    <div key={side}>
                      <label className="text-[8px] font-black text-slate-400 uppercase">{side} Room Count</label>
                      <input type="number" value={config[`${side}_rooms`]} onChange={e => changeConfig({...config, [`${side}_rooms`]: Number(e.target.value)})} className="w-full border-2 border-slate-50 p-2 text-xs font-bold outline-none focus:border-blue-900" />
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="bg-slate-900 p-6 shadow-2xl rounded-surface">
              <h3 className="text-[10px] font-black uppercase tracking-widest text-blue-300 mb-5 flex items-center gap-2">
                <MoveRight size={14} /> Room Types
              </h3>
              <div className="space-y-2">
                {Object.entries(ROOM_TYPES).map(([key, room]) => (
                  <DraggableRoom key={key} typeKey={key} config={room} />
                ))}
              </div>
            </section>

            <section className="bg-white p-5 border border-blue-100 shadow-sm rounded-surface">
               <h3 className="text-[10px] font-black uppercase tracking-widest text-orange-600 mb-4 flex items-center gap-2">
                <MapPin size={14} /> Entrance (Side)
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(entranceNames).map(([side, label]) => (
                  <button type="button" key={side} aria-label={`${label} entrance`} aria-pressed={config.entrance_side === side}
                    className={`min-h-11 rounded-control border text-sm ${config.entrance_side === side ? 'bg-blue-900 text-white font-bold' : 'bg-white'}`}
                    onClick={() => changeConfig({ ...config, entrance_side: side })}>{label}</button>
                ))}
              </div>
            </section>
            <section className="bg-white p-5 border border-blue-100 rounded-surface">
              <details>
                <summary className="cursor-pointer font-semibold">Room list</summary>
                {grid.flatMap((row, r) => row.map((kind, c) => {
                  if (kind !== 'ROOM') return null;
                  const slot = `${r}-${c}`;
                  const room = cellData[slot];
                  const position = `Row ${r + 1}, column ${c + 1}`;
                  return <div key={slot} className="mt-3 text-sm">
                    <div>{position}</div>
                    {room ? <button type="button" className="min-h-11 text-blue-900 underline"
                      onClick={() => setActiveModal({ s: slot, d: room })}>
                      Edit {room.room_number} · {ROOM_TYPES[room.typeKey]?.name}
                    </button> : <select aria-label={`Room type · ${position}`} className="w-full min-h-11 border rounded-control"
                      value="" onChange={event => handleDrop(slot, { typeKey: event.target.value })}>
                      <option disabled value="">Choose room type</option>
                      {Object.entries(ROOM_TYPES).map(([key, type]) => <option key={key} value={key}>{type.name}</option>)}
                    </select>}
                  </div>;
                }))}
              </details>
            </section>
          </aside>

          {/* Canvas Floor Plan */}
          <section aria-label="Room layout editor" tabIndex={0}
            className="min-w-0 bg-white p-4 md:p-8 border border-slate-200 rounded-surface relative overflow-auto min-h-[420px] xl:col-span-9">
             {/* Blueprint Technical Grid */}
             <div className="absolute inset-0 opacity-[0.04] pointer-events-none" style={{ backgroundImage: 'linear-gradient(#1e3a8a 1px, transparent 1px), linear-gradient(90deg, #1e3a8a 1px, transparent 1px)', backgroundSize: '40px 40px' }} />
            
             <div className="relative z-10 flex w-max min-w-full flex-col items-center">
                {config.entrance_side === 't' && <EntranceLabel side="t" />}

                <div className="flex items-center">
                  {config.entrance_side === 'l' && <EntranceLabel side="l" />}
                  
                  <div className="inline-block bg-white border-[4px] border-blue-900 shadow-2xl relative">
                    {grid.map((row, rIdx) => (
                      <div key={rIdx} className="flex">
                        {row.map((type, cIdx) => (
                          <div key={`${rIdx}-${cIdx}`} className="w-[100px] h-[120px]">
                            <GridCell 
                              type={type}
                              slotId={`${rIdx}-${cIdx}`}
                              data={cellData[`${rIdx}-${cIdx}`]}
                              entranceSide={config.entrance_side}
                              onDrop={handleDrop}
                              onSetEntrance={(s) => changeConfig({...config, entrance_side: s})}
                              onEdit={(s, d) => setActiveModal({s, d})}
                            />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>

                  {config.entrance_side === 'r' && <EntranceLabel side="r" />}
                </div>

                {config.entrance_side === 'b' && <EntranceLabel side="b" />}
             </div>
          </section>
        </div>
      </div>

      {/* Edit Overlay */}
      {activeModal && (
        <div role="dialog" aria-modal="true" aria-labelledby="room-edit-title" className="fixed inset-0 z-50 flex items-center justify-center bg-blue-900/30 backdrop-blur-sm">
          <div className="bg-white w-72 border-[3px] border-blue-900 p-8 shadow-2xl">
            <h2 id="room-edit-title" className="text-sm font-bold uppercase border-b border-slate-100 pb-3 mb-6 tracking-wide text-blue-900">Room: {activeModal.d.room_number}</h2>
            <button
              type="button"
              onClick={() => { setLayoutDirty(true); setCellData(prev => (({ [activeModal.s]: _, ...rest }) => rest)(prev)); setActiveModal(null); }}
              className="w-full bg-red-600 text-white py-3 text-xs font-bold uppercase shadow-lg flex items-center justify-center gap-2 hover:bg-red-700"
            >
              <Trash2 size={14} aria-hidden="true" /> Delete Room
            </button>
            <button type="button" onClick={() => setActiveModal(null)} className="w-full mt-4 py-2 text-slate-600 text-xs font-bold uppercase hover:text-blue-900">Cancel</button>
          </div>
        </div>
      )}
    </DndProvider>
  );
}

/* ---------- INTERNAL HELPER COMPONENTS ---------- */

function DraggableRoom({ typeKey, config }) {
  const [{ isDragging }, drag] = useDrag(() => ({
    type: "ROOM_BLOCK",
    item: { typeKey },
    collect: (monitor) => ({ isDragging: monitor.isDragging() }),
  }));

  return (
    <div ref={drag} className={`p-4 border-2 rounded-control flex items-center gap-4 cursor-grab transition-all bg-white border-blue-100 hover:border-blue-900 shadow-sm ${isDragging ? 'opacity-30 scale-95' : ''}`}>
      <div className="text-blue-900"><config.icon size={18} /></div>
      <span className="text-[10px] font-bold uppercase tracking-widest text-slate-600">{config.name}</span>
    </div>
  );
}

function GridCell({ type, slotId, data, entranceSide, onDrop, onSetEntrance, onEdit }) {
  const [{ isOver }, drop] = useDrop(() => ({
    accept: "ROOM_BLOCK",
    drop: (item) => onDrop(slotId, item),
    collect: (monitor) => ({ isOver: monitor.isOver() }),
  }));

  if (type === "EMPTY") return <div className="w-full h-full" />;
  if (type === "VOID") return <div className="w-full h-full bg-blue-50/30 border border-blue-50 flex items-center justify-center"><X size={14} className="text-blue-100" /></div>;

  if (type.startsWith("WALK_")) {
    const side = type.split("_")[1];
    const isEntrance = entranceSide === side;
    return (
      <button type="button" aria-label={`Set ${entranceNames[side]} entrance`} aria-pressed={isEntrance}
        onClick={() => onSetEntrance(side)}
        className={`w-full h-full relative border-[0.5px] border-blue-100 flex items-center justify-center cursor-pointer transition-colors ${isEntrance ? 'bg-orange-50/50' : 'hover:bg-blue-50/50'}`}
      >
        <div className="absolute inset-0 opacity-[0.08]" style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg width='30' height='30' viewBox='0 0 30 30' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M0 0h15v15H0V0zm15 15h15v15H15V15z' fill='%231e3a8a'/%3E%3C/svg%3E")`, backgroundSize: '15px 15px' }} />
        <span className={`text-[7px] font-serif font-black uppercase tracking-widest z-10 ${isEntrance ? 'text-orange-600' : 'text-blue-200'}`}>
          {isEntrance ? "Entry" : "Walkway"}
        </span>
      </button>
    );
  }

  const roomConfig = data ? ROOM_TYPES[data.typeKey] : null;
  const IconComponent = roomConfig ? roomConfig.icon : null;
  const roomName = roomConfig ? roomConfig.name : "Modular Slot";

  return (
    <button type="button" ref={drop} aria-label={data ? `Edit ${data.room_number}, ${roomName}` : `Empty slot ${slotId}`}
      aria-disabled={!data} tabIndex={data ? 0 : -1} onClick={() => data && onEdit(slotId, data)} className={`w-full h-full p-1 cursor-pointer transition-transform ${isOver ? 'scale-95' : ''}`}>
      <div className={`w-full h-full border-[1.5px] border-blue-900 flex flex-col ${data ? 'bg-white shadow-sm' : 'bg-transparent border-dashed border-blue-200'}`}>
        {data && IconComponent ? (
          <>
            <div className="px-1 border-b border-blue-50 text-[8px] font-serif font-bold text-blue-900 py-0.5">{data.room_number}</div>
            <div className="flex-1 flex items-center justify-center opacity-30">
              <IconComponent size={20} className="text-blue-900" /> 
            </div>
            <div className="bg-blue-900 text-white text-[7px] font-serif font-black uppercase text-center py-1 truncate px-1">
              {roomName}
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-blue-100 text-[6px] font-serif font-bold uppercase tracking-widest text-center px-1">
            {data ? "Unknown Type" : "Empty Room Slot"}
          </div>
        )}
      </div>
    </button>
  );
}

function EntranceLabel({ side }) {
  const styles = {
    t: "mb-4 bg-orange-600 text-white px-8 py-1.5 text-[10px] font-black uppercase tracking-[0.3em] rounded-t-compact shadow-lg animate-pulse",
    b: "mt-4 bg-orange-600 text-white px-8 py-1.5 text-[10px] font-black uppercase tracking-[0.3em] rounded-b-compact shadow-lg animate-pulse",
    l: "mr-8 bg-orange-600 text-white px-1.5 py-8 text-[10px] font-black uppercase tracking-[0.3em] [writing-mode:vertical-lr] rotate-180 shadow-lg animate-pulse",
    r: "ml-8 bg-orange-600 text-white px-1.5 py-8 text-[10px] font-black uppercase tracking-[0.3em] [writing-mode:vertical-lr] shadow-lg animate-pulse"
  };
  return <div className={styles[side]}>Main Entrance</div>;
}
