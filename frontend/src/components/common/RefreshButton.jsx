import React from 'react';
import { Button } from 'antd';
import { RefreshCw } from 'lucide-react';

/* Reloading is secondary everywhere: an icon that stays out of the primary button's way. */
export default function RefreshButton({ onClick, loading }) {
  return <Button type="text" aria-label="Refresh" title="Refresh" loading={loading} onClick={onClick}
    icon={<RefreshCw size={16} aria-hidden="true" />} />;
}
