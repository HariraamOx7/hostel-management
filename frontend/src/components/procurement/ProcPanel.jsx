import React from 'react';
import SidePanel from '../common/SidePanel';
import './procurement.css';
import './ProcPanel.css';

// Every procurement popup is a right-hand panel with this shell. SidePanel supplies the
// busy guard, so a save cannot be sent twice or dismissed midway.
export default function ProcPanel({ className = '', width = 520, ...props }) {
  return <SidePanel {...props} width={width} closePlacement="end" className={`proc-panel ${className}`.trim()}/>;
}
