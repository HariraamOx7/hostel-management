import React, { useState } from 'react';
import { Button, InputNumber } from 'antd';
import { Check } from 'lucide-react';
import StatusBadge from '../ui/StatusBadge';
import { currency } from './procurementFormat';

const hundredths=value=>Math.round(Number(value||0)*100)/100;
export const leftToAllocate=(line,selection)=>hundredths(Number(line.quantity)-selection.filter(row=>row.round_line_id===line.id).reduce((sum,row)=>sum+Number(row.quantity||0),0));

// Items down, suppliers across: the admin compares and chooses in the same grid.
// On a phone the same table stacks, so each cell carries its supplier's name.
export default function QuoteComparisonGrid({data,selection,setSelection,open,onReject}){
  const [splitting,setSplitting]=useState(()=>new Set());
  const offerFor=(q,line)=>{const offer=q.lines.find(row=>row.round_line_id===line.id);return offer?.unit_rate!=null&&Number(offer.quantity)>0?offer:null;};
  const lowest=line=>Math.min(...data.offers.filter(q=>q.eligible).map(q=>offerFor(q,line)).filter(Boolean).map(offer=>Number(offer.unit_rate)));

  function pick(line,q,offer,split){
    const same=row=>row.round_line_id===line.id&&row.quote_id===q.id;
    if(selection.some(same)){setSelection(rows=>rows.filter(row=>!same(row)));return;}
    const left=leftToAllocate(line,selection);
    const quantity=Math.min(Number(offer.quantity),split?Math.max(0,left):Number(line.quantity));
    setSelection(rows=>[...(split?rows:rows.filter(row=>row.round_line_id!==line.id)),{round_line_id:line.id,quote_id:q.id,quantity:quantity||null}]);
  }
  const toggleSplit=(line,split)=>{
    setSplitting(old=>{const next=new Set(old);if(split)next.delete(line.id);else next.add(line.id);return next;});
    // Going back to one supplier keeps the first choice for the whole quantity.
    if(split)setSelection(rows=>{const first=rows.find(row=>row.round_line_id===line.id);
      return [...rows.filter(row=>row.round_line_id!==line.id),...(first?[{...first,quantity:Number(line.quantity)}]:[])];});
  };

  return <div className="proc-grid-scroll" tabIndex={0} role="region" aria-label="Quotation comparison">
    <table className="proc-grid">
      <thead><tr>
        <th scope="col" className="proc-grid-item">Requested items</th>
        {data.offers.map(q=><th scope="col" key={q.id}>
          <span className="proc-grid-supplier">{q.supplier_name}</span>
          <span>{q.lines.filter(line=>Number(line.quantity)>0).length} of {data.lines.length} items, {q.delivery_days} days</span>
          <span>{currency(q.freight)} freight {q.freight_basis==='per_delivery'?'per delivery':'per order'}</span>
          {q.terms&&<span className="proc-grid-terms">{q.terms}</span>}
          <span>Version {q.revision}</span>
          {q.rejection?<StatusBadge dot tone="danger">Rejected</StatusBadge>:!q.eligible&&<StatusBadge dot tone="neutral">Unavailable</StatusBadge>}
          {open&&q.eligible&&<Button danger type="text" size="small" aria-label={'Reject '+q.supplier_name} onClick={()=>onReject(q)}>Reject</Button>}
        </th>)}
      </tr></thead>
      <tbody>{data.lines.map(line=>{
        const picks=selection.filter(row=>row.round_line_id===line.id),left=leftToAllocate(line,selection),best=lowest(line);
        const split=splitting.has(line.id)||picks.length>1||(picks.length===1&&left>0);
        const canSplit=data.offers.filter(q=>q.eligible&&offerFor(q,line)).length>1;
        return <tr key={line.id}>
          <th scope="row" className="proc-grid-item">
            <strong>{line.item_name}</strong>
            <span>{Number(line.quantity)} {line.unit}</span>
            {split&&<span className={left===0?'is-done':'is-left'}>{left===0?'All allocated':left>0?`${left} ${line.unit} left`:`${-left} ${line.unit} too many`}</span>}
            {open&&canSplit&&<Button type="link" size="small" aria-label={(split?'Use one supplier for ':'Split ')+line.item_name} onClick={()=>toggleSplit(line,split)}>{split?'Use one supplier':'Split this item'}</Button>}
          </th>
          {data.offers.map(q=>{
            const offer=offerFor(q,line),row=picks.find(entry=>entry.quote_id===q.id),low=q.eligible&&offer&&Number(offer.unit_rate)===best;
            const short=offer&&Number(offer.quantity)<Number(line.quantity);
            return <td key={q.id}>
              <span className="proc-grid-name">{q.supplier_name}</span>
              {!offer?<span className="proc-grid-none">No offer</span>:<button type="button" className="proc-grid-cell" aria-pressed={!!row} disabled={!open||!q.eligible}
                aria-label={`${line.item_name} from ${q.supplier_name} at ${currency(offer.unit_rate)} per ${line.unit}${low?', lowest rate':''}`} onClick={()=>pick(line,q,offer,split)}>
                <strong>{currency(offer.unit_rate)} <small>/ {line.unit}</small></strong>
                <span>{currency(Number(offer.unit_rate)*Number(row?.quantity??Math.min(Number(offer.quantity),Number(line.quantity))))}</span>
                {short&&<span className="is-left">Only {Number(offer.quantity)} {line.unit}</span>}
                <span className="proc-grid-marks">{low&&<em>Lowest</em>}{row&&<b><Check size={14} aria-hidden="true"/>Selected</b>}</span>
              </button>}
              {split&&row&&<InputNumber aria-label={`Quantity of ${line.item_name} from ${q.supplier_name}`} disabled={!open} min={0.01} max={Number(offer?.quantity)} precision={2} suffix={line.unit} value={row.quantity}
                onChange={quantity=>setSelection(rows=>rows.map(entry=>entry===row?{...entry,quantity}:entry))}/>}
            </td>;})}
        </tr>;})}</tbody>
      <tfoot><tr>
        <th scope="row" className="proc-grid-item">Whole order<span>Freight included</span></th>
        {data.offers.map(q=>{const option=data.full.find(entry=>entry.selection[0]?.quote_id===q.id);
          const chosen=option&&selection.length===option.selection.length&&selection.every(row=>row.quote_id===q.id);
          return <td key={q.id}>
            <span className="proc-grid-name">{q.supplier_name}</span>
            {!option?<span className="proc-grid-none">Incomplete</span>:<>
              <strong>{currency(option.total)}</strong>
              {option.fingerprint===data.recommended?.fingerprint&&<StatusBadge tone="success">Recommended</StatusBadge>}
              <Button disabled={!open||chosen} aria-label={'Select everything from '+q.supplier_name} onClick={()=>setSelection(option.selection)}>{chosen?'Selected':'Select all'}</Button>
            </>}
          </td>;})}
      </tr></tfoot>
    </table>
  </div>;
}
