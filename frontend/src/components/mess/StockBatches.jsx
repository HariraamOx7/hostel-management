import React, { useCallback, useEffect, useState } from 'react';
import { Button, Table } from 'antd';
import moment from 'moment';
import Alert from '../common/WorkspaceAlert';
import ExpandDetail, { ExpandSection } from '../common/table/ExpandDetail';
import { messAPI } from '../../services/api';

const date = value => value ? moment(value).format('DD MMM YYYY') : '—';
const columns = [
  { title: 'Purchased on', dataIndex: 'purchase_date', render: date },
  { title: 'Purchase rate', dataIndex: 'unit_price', align: 'right', render: value => `₹${Number(value || 0).toFixed(2)}` },
  { title: 'Purchased', dataIndex: 'quantity_purchased', align: 'right', render: value => Number(value || 0).toFixed(2) },
  { title: 'Remaining', dataIndex: 'quantity_remaining', align: 'right', render: value => Number(value || 0).toFixed(2) },
  { title: 'Expires on', dataIndex: 'expiry_date', render: date },
  { title: 'Status', dataIndex: 'status' },
];

/* Purchase batches of one stock item, loaded when its row is opened. */
export default function StockBatches({ item }) {
  const [batches, setBatches] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    messAPI.getItemBatches(item.item_id).then(response => setBatches(response.data.data || [])).catch(() => setFailed(true));
  }, [item.item_id]);
  useEffect(load, [load]);
  return (
    <ExpandDetail title={item.item_name} meta={[{ label: 'Category', value: item.category || 'General' }, { label: 'Unit', value: item.unit || '—' }]}>
      <ExpandSection title="Purchase batches" count={batches?.length}>
        {failed ? <Alert persistent type="error" showIcon title="Could not load the purchase batches." action={<Button onClick={load}>Retry</Button>} />
          : <Table size="small" rowKey="id" loading={!batches} dataSource={batches || []} columns={columns} pagination={false} scroll={{ x: 640 }}
            locale={{ emptyText: 'No purchase batches recorded for this item.' }} />}
      </ExpandSection>
    </ExpandDetail>
  );
}
