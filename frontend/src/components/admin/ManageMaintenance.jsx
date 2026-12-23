import SidePanel from '../common/SidePanel';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import WorkspaceTableSummary from '../common/WorkspaceTableSummary';
import InfoNotice from '../common/InfoNotice';
import { Typography, Row, Col, Button, Space, Select, ConfigProvider, Tag, Input, Form } from 'antd';
import { message } from '../common/workspaceFeedback';
import { Wrench, Plus, CheckCircle2, AlertCircle, XCircle, User, RefreshCw, Search, ShieldAlert, Info, Clock, Activity } from 'lucide-react';
import { adminAPI } from '../../services/api';
import moment from 'moment';
import RegisterTable from '../common/table/RegisterTable';

const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;


const ManageMaintenance = () => {
  const [form] = Form.useForm();
  const [maintenance, setMaintenance] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createLoading, setCreateLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [maintRes, hostelRes] = await Promise.all([
        adminAPI.getMaintenance(),
        adminAPI.getHostels()
      ]);
      setMaintenance(maintRes.data.data || []);
      setHostels(hostelRes.data.data || []);
    } catch (error) {
      message.error('Could not load maintenance records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleCreateMaintenance = async (values) => {
    setCreateLoading(true);
    try {
      await adminAPI.createMaintenance({
        ...values,
        hostel_id: parseInt(values.hostel_id),
        room_id: values.room_id ? parseInt(values.room_id) : null,
      });
      
      message.success('Maintenance issue reported.');
      setShowCreateModal(false);
      form.resetFields();
      fetchData();
    } catch (error) {
      message.error(error.response?.data?.message || 'Could not report maintenance issue.');
    } finally {
      setCreateLoading(false);
    }
  };

  const priorityConfig = {
    urgent: { color: 'error', label: 'Urgent', bg: 'bg-rose-50', text: 'text-rose-600' },
    high: { color: 'warning', label: 'High', bg: 'bg-orange-50', text: 'text-orange-600' },
    medium: { color: 'processing', label: 'Medium', bg: 'bg-blue-50', text: 'text-blue-600' },
    low: { color: 'default', label: 'Low', bg: 'bg-slate-50', text: 'text-slate-600' }
  };

  const statusConfig = {
    reported: { color: 'warning', label: 'Reported', icon: <AlertCircle size={12} aria-hidden="true" /> },
    in_progress: { color: 'processing', label: 'In Repair', icon: <Clock size={12} aria-hidden="true" /> },
    completed: { color: 'success', label: 'Resolved', icon: <CheckCircle2 size={12} aria-hidden="true" /> },
    cancelled: { color: 'default', label: 'Cancelled', icon: <XCircle size={12} aria-hidden="true" /> }
  };

  const filteredData = useMemo(() => {
    const q = searchTerm.toLowerCase();
    return maintenance.filter(item =>
      (item.issue_type || '').toLowerCase().includes(q) ||
      (item.Hostel?.name || '').toLowerCase().includes(q)
    );
  }, [maintenance, searchTerm]);

  const columns = [
    {
      title: 'Issue',
      key: 'issue',
      render: (_, r) => {
        const prio = priorityConfig[r.priority] || priorityConfig.medium;
        return (
          <Space gap={3}>
            <div className={`p-2 rounded-control ${prio.bg} ${prio.text}`}>
              <Wrench size={18} aria-hidden="true" />
            </div>
            <Space direction="vertical" size={0}>
              <Text strong className="text-slate-700" style={{ fontWeight: 500 }}>{r.issue_type}</Text>
              <Text className="text-xs text-slate-600 font-medium">Ref: #MNT-{r.id}</Text>
            </Space>
          </Space>
        );
      }
    },
    {
      title: 'Hostel',
      dataIndex: ['Hostel', 'name'],
      render: (name) => <Text className="text-xs text-slate-600">{name || 'General'}</Text>
    },
    {
      title: 'Status',
      dataIndex: 'status',
      render: (s) => (
        <Tag icon={statusConfig[s]?.icon} color={statusConfig[s]?.color} className="rounded-full border-none px-3 font-semibold text-xs">
          {statusConfig[s]?.label || s || 'Unknown'}
        </Tag>
      )
    },
    {
      title: 'Reported By',
      key: 'reporter',
      render: (_, r) => (
        <div className="flex flex-col">
          <Space size={4} className="text-xs text-slate-600"><User size={12} strokeWidth={1.5} aria-hidden="true" /> {r.ReportedBy?.userName || 'System'}</Space>
          <Text className="text-xs text-slate-600">{r.createdAt ? moment(r.createdAt).fromNow() : 'Not recorded'}</Text>
        </div>
      )
    },
    {
      title: 'Action',
      key: 'action',
      align: 'right',
      render: (_, r) => <Button type="text" aria-label={`Refresh maintenance record ${r.id}`} icon={<RefreshCw size={14} aria-hidden="true" />} onClick={fetchData} className="text-slate-600 hover:text-blue-600" />
    }
  ];

  return (
    <ConfigProvider>
      <div className="module-page p-8 bg-slate-50 min-h-screen">
        
        {/* Institutional Header */}
        <div className="module-page-header flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-8">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-blue-600 rounded-control shadow-lg shadow-blue-100">
              <Activity className="text-white" size={24} />
            </div>
            <div>
              <Title level={2} style={{ margin: 0, fontWeight: 400 }}>Facility Maintenance</Title>
            </div>
          </div>
          <Button 
            type="primary" 
            icon={<Plus size={18}/>} 
            onClick={() => setShowCreateModal(true)}
            className="h-10 rounded-control px-6 font-medium shadow-sm border-none bg-blue-600"
          >
            Report Incident
          </Button>
        </div>

        <section className="workspace-data-panel" aria-label="Maintenance records">
          <div className="workspace-toolbar workspace-data-toolbar justify-between">
            <Input className="workspace-search" aria-label="Search maintenance records" placeholder="Search by issue or unit"
              prefix={<Search size={16} aria-hidden="true" />} value={searchTerm} onChange={event => setSearchTerm(event.target.value)} allowClear />
            <Button icon={<RefreshCw size={16} />} onClick={fetchData} loading={loading}>Refresh</Button>
          </div>
          {!loading && <WorkspaceTableSummary entries={[
            ['Total incidents', maintenance.length],
            ['Active repairs', maintenance.filter(row => row.status === 'in_progress').length],
            ['Resolved', maintenance.filter(row => row.status === 'completed').length],
            ['Urgent', maintenance.filter(row => row.priority === 'urgent').length],
          ]} />}
          <RegisterTable rowKey="id" columns={columns} dataSource={filteredData} loading={loading} scroll={{ x: 760 }}
            pagination={{ pageSize: 8, showSizeChanger: false }} locale={{ emptyText: 'No maintenance records found.' }} />
        </section>

        {/* Incident Reporting Modal */}
        <SidePanel
          title={<div className="flex items-center gap-2 text-blue-600" style={{ fontWeight: 500 }}><ShieldAlert size={18} aria-hidden="true" /> Report Maintenance Issue</div>}
          open={showCreateModal}
          onCancel={() => setShowCreateModal(false)}
          footer={null}
          className="rounded-surface"
          width={500}
        >
          <Form form={form} layout="vertical" onFinish={handleCreateMaintenance} className="mt-6" initialValues={{ priority: 'medium' }}>
            <Form.Item name="hostel_id" label={<Text style={{ fontWeight: 500 }} className="text-xs text-slate-600 uppercase tracking-wider">Hostel</Text>} rules={[{ required: true }]}>
              <Select placeholder="Select hostel" className="h-11 w-full" allowClear showSearch optionFilterProp="label"
                notFoundContent="No matching hostels"
                options={hostels.map(h => ({ value: h.id, label: h.name }))} />
            </Form.Item>

            <Row gutter={16}>
              <Col span={12}>
                <Form.Item name="issue_type" label={<Text style={{ fontWeight: 500 }} className="text-xs text-slate-600 uppercase tracking-wider">Issue Type</Text>} rules={[{ required: true }]}>
                  <Input placeholder="e.g. Plumbing" className="h-11 rounded-control" />
                </Form.Item>
              </Col>
              <Col span={12}>
                <Form.Item name="priority" label={<Text style={{ fontWeight: 500 }} className="text-xs text-slate-600 uppercase tracking-wider">Priority</Text>} rules={[{ required: true }]}>
                  <Select className="h-11" options={[
                    { value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' },
                    { value: 'high', label: 'High' }, { value: 'urgent', label: 'Urgent' },
                  ]} />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item name="description" label={<Text style={{ fontWeight: 500 }} className="text-xs text-slate-600 uppercase tracking-wider">Details</Text>} rules={[{ required: true }]}>
              <TextArea rows={4} placeholder="Describe the issue" className="rounded-control p-3 border-slate-200" />
            </Form.Item>

            <InfoNotice size="compact" className="mb-6" closeLabel="Dismiss info">
              Recording this issue notifies the relevant facility staff and records it in the maintenance log.
            </InfoNotice>

            <Space className="w-full justify-end">
              <Button onClick={() => setShowCreateModal(false)} className="rounded-control h-11 px-6">Cancel</Button>
              <Button type="primary" htmlType="submit" loading={createLoading} className="h-11 rounded-control px-8 font-medium shadow-sm bg-blue-600 border-none">Save Issue</Button>
            </Space>
          </Form>
        </SidePanel>
      </div>
    </ConfigProvider>
  );
};

export default ManageMaintenance;
