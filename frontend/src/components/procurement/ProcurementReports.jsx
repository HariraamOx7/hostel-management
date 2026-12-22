import React, { useEffect, useState } from 'react';
import { Button, Input, Pagination, Select, Tabs } from 'antd';
import Alert from '../common/WorkspaceAlert';
import api from '../../services/api';
import { usePermissions } from '../../context/PermissionContext';
import ReportPreview from '../common/ReportPreview';
import EmptyState from '../ui/EmptyState';
import Panel from '../ui/Panel';
import { LedgerSummary, LoadingPanel } from './ProcurementPage';
import { saveBlob } from '../../utils/reportExport';
import { currency, errorText } from './procurementFormat';

const kinds=[['requirements','Requirements'],['quotes','Quotations'],['purchases','Purchases'],['stock','Stock'],['suppliers','Suppliers'],['finance','Finance']];
const label=key=>key.replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
const isMoney=key=>['committed','invoiced','paid','credits','refunds','advances','outstanding','tax','stock_value','estimated_value','awarded_value','goods_value'].includes(key);

function Chart({title,rows=[]}) {
  const max=Math.max(1,...rows.map(row=>Number(row.value)));
  return <Panel title={title} empty={rows.length?undefined:{title:'No expenditure recorded'}}>
    <ul className="proc-bars">{rows.map(row=><li key={row.name}>
      <span>{row.name}</span><strong>{currency(row.value)}</strong>
      <div aria-hidden="true"><i style={{width:Math.max(0,Number(row.value)/max*100)+'%'}}/></div>
    </li>)}</ul>
  </Panel>;
}
export default function ProcurementReports({inventories=[]}) {
  const {can}=usePermissions();
  const [kind,setKind]=useState('requirements'),[inventory,setInventory]=useState(undefined),[from,setFrom]=useState(''),[to,setTo]=useState(''),[search,setSearch]=useState('');
  const [sort,setSort]=useState(undefined),[direction,setDirection]=useState('asc'),[page,setPage]=useState(1),[pageSize,setPageSize]=useState(25);
  const [report,setReport]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[downloading,setDownloading]=useState(false);
  const available=kinds.filter(([id])=>!['finance','suppliers'].includes(id)||can('procurement-finance'));
  const dated=!['stock','suppliers'].includes(kind);
  const params={inventory_id:inventory,from:dated?from:undefined,to:dated?to:undefined,search,sort,direction,page,page_size:pageSize};
  useEffect(()=>{
    const controller=new AbortController();
    setLoading(true);setError('');
    api.get('/procurement/reports/'+kind,{params,signal:controller.signal}).then(response=>{if(!controller.signal.aborted)setReport(response.data.data);})
      .catch(failure=>{if(!controller.signal.aborted){setReport(null);setError(errorText(failure));}})
      .finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return()=>controller.abort();
  },[kind,inventory,from,to,search,sort,direction,page,pageSize]);
  async function download(format) {
    setDownloading(true);
    try{const response=await api.get('/procurement/reports/'+kind+'/download',{params:{...params,format},responseType:'blob'});saveBlob(response.data,'procurement-'+kind+'.'+format);}
    catch(failure){setError(errorText(failure));}finally{setDownloading(false);}
  }
  const title=available.find(([key])=>key===kind)?.[1];
  const columns=Object.keys(report?.rows?.[0]||{}).map(value=>({value,label:label(value)}));
  return <>
    <Tabs className="proc-report-tabs" activeKey={kind} onChange={id=>{setKind(id);setPage(1);setSort(undefined);setReport(null);}} items={available.map(([key,text])=>({key,label:text}))}/>
    <div className="proc-toolbar">
      <label>Inventory<Select aria-label="Inventory" placeholder="All assigned" allowClear value={inventory} onChange={value=>{setInventory(value);setPage(1);}} options={inventories.map(row=>({value:row.id,label:row.name}))}/></label>
      {dated&&<><label>From<Input type="date" value={from} onChange={event=>{setFrom(event.target.value);setPage(1);}}/></label><label>To<Input type="date" value={to} onChange={event=>{setTo(event.target.value);setPage(1);}}/></label></>}
      <label>Search<Input.Search aria-label="Search report" placeholder="Search this report" onSearch={value=>{setSearch(value);setPage(1);}} allowClear/></label>
      <label>Sort by<Select aria-label="Sort column" placeholder="Default order" allowClear value={sort} onChange={value=>{setSort(value);setPage(1);}} options={columns}/></label>
      <label>Order<Select aria-label="Sort direction" disabled={!sort} value={direction} onChange={value=>{setDirection(value);setPage(1);}} options={[{value:'asc',label:'Ascending'},{value:'desc',label:'Descending'}]}/></label>
    </div>
    {error&&<Alert persistent type="error" title={error}/>}
    {report?.summary?.length>0&&<LedgerSummary label={title+' totals'} items={report.summary.map(([key,value])=>({label:label(key),value:isMoney(key)?currency(value):value,lead:key==='outstanding'}))}/>}
    {kind==='finance'&&report?.charts&&<div className="proc-charts"><Chart title="Spending by supplier" rows={report.charts.suppliers}/><Chart title="Spending by category" rows={report.charts.categories}/></div>}
    {loading&&!report?<LoadingPanel label={title}/>:report&&<Panel title={title} count={report.total} extra={can('procurement-reports','export')&&report.total>0&&<div className="proc-actions">{['xlsx','csv','pdf'].map(format=><Button key={format} aria-label={'Export '+format.toUpperCase()} loading={downloading} onClick={()=>download(format)}>{format.toUpperCase()}</Button>)}</div>}>
      <div aria-busy={loading}>{report.total?<ReportPreview serverPage rows={report.rows} title={kind} label={label} formatValue={(value,key)=>value==null?'—':isMoney(key)?currency(value):String(value)}/>
        :<EmptyState title="No records match" reason={search||from||to||inventory?'Widen the dates, or clear the search and inventory.':'Records appear here as procurement work happens.'}/>}</div>
      {report.total>0&&<Pagination className="proc-pagination" current={page} pageSize={pageSize} total={report.total} showSizeChanger onChange={(next,size)=>{setPage(size===pageSize?next:1);setPageSize(size);}} showTotal={total=>total+(total===1?' record':' records')}/>}
    </Panel>}
  </>;
}
