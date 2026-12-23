import { useEffect, useState } from 'react';

// The floor being shown. Falls back to the first one when the layout changes.
export default function useFloor(layout, initialId) {
  const [floorId, setFloorId] = useState(null);
  useEffect(() => { setFloorId(null); }, [initialId]);
  const floors = layout?.floors || [];
  const floor = floors.find(item => item.id === (floorId ?? initialId)) || floors[0] || null;
  return [floor, setFloorId];
}
