import React,{useEffect,useState} from 'react';
import { App, Button, Input, Modal, Pagination, Space, Table } from 'antd';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import api from '../../services/api';
import InfoNotice from '../common/InfoNotice';
import Alert from '../common/WorkspaceAlert';
import { errorText } from './procurementFormat';

export default function ProcurementPilotFeedback({role,overview}){
  const {user}=useAuth(),location=useLocation(),{message}=App.useApp();
  const key='procurement-pilot-note:'+String(user?.userId||user?.id||role);
  const [open,setOpen]=useState(false),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [logOpen,setLogOpen]=useState(false),[logs,setLogs]=useState(null),[page,setPage]=useState(1);
  const record=location.pathname.split('/').findLast(segment=>/^\d+$/.test(segment))||null;
  const pagePath=location.pathname;
  useEffect(()=>{
    if(!logOpen||role!=='admin')return;
    api.get('/procurement/pilot-feedback',{params:{page}}).then(response=>setLogs(response.data.data)).catch(error=>message.error(errorText(error)));
  },[logOpen,page,role]);
  async function send(){
    setBusy(true);setError('');
    try{const response=await api.post('/procurement/pilot-feedback',{page:pagePath,record_reference:record,message:text});message.success('Report saved #'+response.data.data.id);setText('');setOpen(false);}
    catch(error){setError(errorText(error));}finally{setBusy(false);}
  }
  return <div className="px-4 md:px-6 pt-2">
    {overview&&<InfoNotice storageKey={key} size="compact" className="mb-2" closeLabel="Dismiss pilot notice">Procurement pilot. Report any issues you encounter.</InfoNotice>}
    <Space><Button type="link" onClick={()=>{setError('');setOpen(true);}}>Report a problem</Button>{role==='admin'&&<Button type="link" onClick={()=>setLogOpen(true)}>Pilot reports</Button>}</Space>
    <Modal title="Report a problem" open={open} onCancel={()=>setOpen(false)} onOk={send} okText="Submit report" confirmLoading={busy} okButtonProps={{disabled:!text.trim()}}>
      <p className="text-sm text-slate-500">{pagePath}{record?' | Record '+record:''}</p>
      {error&&<Alert type="error" message={error}/>}
      <Input.TextArea aria-label="Describe the issue" placeholder="Describe the issue" value={text} maxLength={1000} rows={4} onChange={event=>setText(event.target.value)}/>
    </Modal>
    <Modal title="Pilot reports" open={logOpen} onCancel={()=>setLogOpen(false)} footer={null} width={850}>
      <Table rowKey="id" dataSource={logs?.rows||[]} pagination={false} scroll={{x:650}} columns={[{title:'ID',dataIndex:'id'},{title:'Role',dataIndex:'role'},{title:'Page',dataIndex:'page'},{title:'Message',dataIndex:'message'},{title:'Date',render:(_,row)=>new Date(row.createdAt).toLocaleString('en-IN')}]}/>
      <Pagination current={page} pageSize={25} total={logs?.total||0} showSizeChanger={false} onChange={setPage}/>
    </Modal>
  </div>;
}
