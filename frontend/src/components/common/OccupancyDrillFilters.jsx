import React from 'react';
import { Button, Input, Select } from 'antd';
import { Search, X } from 'lucide-react';
import { categoryOptions } from '../../utils/roomDirectory';
import './OccupancyDrillFilters.css';

export const emptyDrillFilters = {
  hostel_id: 'all', room_type_id: 'all', status: 'all', search: '', category: 'all', availability: 'all',
};

// Status and availability overlap, so they share one menu. "In service" is the only choice that sets availability.
const IN_SERVICE = 'in_service';
const statusOptions = [
  { value: 'all', label: 'All statuses' },
  { value: 'available', label: 'Has vacancy' },
  { value: 'full', label: 'Full' },
  { value: 'partial', label: 'Partially occupied' },
  { value: 'empty', label: 'Empty' },
  { value: IN_SERVICE, label: 'In service' },
  { value: 'unavailable', label: 'Unavailable' },
];

function Field({ label, className = '', children }) {
  return <div className={`drill-filter ${className}`}><span aria-hidden="true">{label}</span>{children}</div>;
}

/** Filters of the room occupancy side panel. Every change is applied at once; the caller delays typed searches. */
export default function OccupancyDrillFilters({ filters, hostelOptions, typeOptions, rooms, loading, failed, onChange, onSearchNow }) {
  const filtered = Object.keys(emptyDrillFilters).some(key => filters[key] !== emptyDrillFilters[key]);
  const occupied = rooms.reduce((sum, room) => sum + Number(room.occupied || 0), 0);
  return <div className="drill-filters" role="search" aria-label="Filter rooms">
    <div className="drill-filters-fields">
      <Field label="Room number" className="drill-filter-search">
        <Input aria-label="Search room number" placeholder="Search room #" allowClear prefix={<Search size={14} aria-hidden="true" />}
          value={filters.search} onChange={event => onChange({ search: event.target.value })} onPressEnter={onSearchNow} />
      </Field>
      {hostelOptions.length > 1 && <Field label="Hostel">
        <Select aria-label="Hostel" value={filters.hostel_id} options={[{ value: 'all', label: 'All hostels' }, ...hostelOptions]}
          onChange={value => onChange({ hostel_id: value, room_type_id: 'all' })} />
      </Field>}
      <Field label="Room type">
        <Select aria-label="Room type" value={filters.room_type_id} options={[{ value: 'all', label: 'All room types' }, ...typeOptions]}
          onChange={value => onChange({ room_type_id: value })} />
      </Field>
      <Field label="Status">
        <Select aria-label="Status" value={filters.availability === 'available' ? IN_SERVICE : filters.status} options={statusOptions}
          onChange={value => onChange(value === IN_SERVICE
            ? { status: 'all', availability: 'available' } : { status: value, availability: 'all' })} />
      </Field>
      <Field label="Room for">
        <Select aria-label="Room for" value={filters.category} onChange={value => onChange({ category: value })}
          options={categoryOptions.map(option => option.value === 'all' ? { ...option, label: 'Students and staff' } : option)} />
      </Field>
    </div>
    <div className="drill-filters-summary">
      <span role="status">{loading ? 'Loading rooms…' : !failed && <>
        <strong>{rooms.length} {rooms.length === 1 ? 'room' : 'rooms'}</strong> · {occupied} occupied {occupied === 1 ? 'bed' : 'beds'}
      </>}</span>
      {filtered && <Button type="link" size="small" icon={<X size={14} aria-hidden="true" />}
        onClick={() => onChange(emptyDrillFilters)}>Clear filters</Button>}
    </div>
  </div>;
}
