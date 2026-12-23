import test from 'node:test';
import assert from 'node:assert/strict';
import { prepare, state, decide, eligible } from '../services/exitApprovals.js';
import { canCallApi } from '../../shared/permissionRoutes.js';
import { defaultPermissions } from '../../shared/permissions.js';
import { ParentStudent, sequelize } from '../models/index.js';
import { ExitRequest } from '../models/exitRequest.js';
import router, { quickApprovalItems } from '../routes/exitApprovals.js';
import { studentMovementCodes } from '../services/exitMovement.js';
import { applyStandIn, standInChain } from '../services/exitOverride.js';

function request(mode='Sequential'){
  const matrix=Array.from({length:6},()=>Array(4).fill('Hidden'));
  matrix[2][0]=matrix[3][0]=matrix[3][3]='Approve';
  matrix[3][1]='View';
  const snapshot={policy:{mode,matrix}};
  const items=prepare(snapshot,['Checkout','Leave letter','Mess reduction'].map(name=>({name,status:'Pending'})));
  return {snapshot,items,status:state(items),history:[]};
}
const warden={role:'Warden',id:12,name:'Warden A'};
const associate={role:'Associate Warden',id:11,name:'Associate A'};
const approval={selected:['Checkout'],revision:0,action:'Approved'};

test('quick approval requires parent approval, a current warden stage and no movement risk', () => {
  const now = Date.parse('2026-12-18T02:00:00Z');
  const matrix = Array.from({length:6},()=>Array(4).fill('Hidden'));
  matrix[3][2] = 'Approve';
  const row = {id: 9, student_id: 42, status:'Pending', snapshot:{policy:{matrix, grace:0}},
    trip:{depart:'2026-12-18T09:00',returnAt:'2026-12-18T17:00'},
    items:[{name:'Gate pass',status:'Pending',current:['Warden'],tasks:[{role:'Parent',done:true},{role:'Warden',done:false}]}],
    history:[{item:'Gate pass',actorRole:'Parent',action:'Approved'}]};
  const actor = {...warden, approve:true};
  assert.deepEqual(quickApprovalItems(row, actor, [], [], now), ['Gate pass']);
  assert.deepEqual(quickApprovalItems({...row,history:[]}, actor, [], [], now), []);
  assert.deepEqual(quickApprovalItems(row, {...actor,approve:false}, [], [], now), []);
  assert.deepEqual(quickApprovalItems(row, actor, [{...row,id:10,status:'Overdue'}], [], now), []);
  assert.deepEqual(quickApprovalItems(row, actor, [], [{student_id:42,status:'outside'}], now), []);
  assert.deepEqual(quickApprovalItems(row, actor, [{...row,id:11,status:'Completed',history:[{checkpoint:'checkin',at:'2026-12-17T14:00:00Z'}],trip:{returnAt:'2026-12-17T17:00'}}], [], now), []);
  assert.deepEqual(quickApprovalItems({...row,items:[{...row.items[0],documentVersion:1}]}, actor, [], [], now), []);
  assert.deepEqual(quickApprovalItems({...row,items:[...row.items,{ name:'Mess reduction',status:'Pending' }]}, actor, [], [], now), []);
});

test('parent decisions are restricted to linked children and recheck a revoked link',async t=>{
  const grants=defaultPermissions();
  assert(canCallApi(grants,'parent','/api/exit-approvals/1/decision','POST'));
  assert(canCallApi(grants,'tutor','/api/exit-approvals/1/decision','POST'));
  grants.tutor['tutor-portal']=['view'];
  assert(!canCallApi(grants,'tutor','/api/exit-approvals/1/decision','POST'));
  t.mock.method(ParentStudent,'findAll',async()=>[{student_id:42}]);
  t.mock.method(ParentStudent,'findOne',async()=>null);
  t.mock.method(sequelize,'transaction',async fn=>fn({LOCK:{UPDATE:'UPDATE'}}));
  t.mock.method(ExitRequest,'findOne',async({where})=>{
    assert.deepEqual(where.student_id,[42]);
    assert.equal(where.id,7);
    const row=request();
    row.student_id=42;
    row.snapshot.policy.matrix[0][0]='View';
    return row;
  });
  const handler=router.stack.find(layer=>layer.route?.path==='/:id/decision').route.stack[0].handle;
  const req={user:{role:'parent',userId:5},params:{id:'7'},screenPermissions:{grants},body:approval};
  const res={code:200,status(code){this.code=code;return this;},json(){return this;},sendStatus(code){this.code=code;}};
  await handler(req,res);
  assert.equal(res.code,404);
  await handler({...req,body:{...approval,action:'Correction'}},res);
  assert.equal(res.code,403);
});

test('principal queue scopes to assigned colleges and denies decisions with view access', async t=>{
  const grants=defaultPermissions();
  assert(canCallApi(grants,'principal','/api/exit-approvals','GET'));
  assert(!canCallApi(grants,'principal','/api/exit-approvals/7/decision','POST'));
  t.mock.method(ExitRequest,'findOne',async ({where})=>{
    assert.deepEqual(where.college,['nec']);
    assert.equal(where.id,7);
    return null;
  });
  const handlerFor=path=>router.stack.find(layer=>layer.route?.path===path).route.stack[0].handle;
  const req={user:{role:'principal',userId:5,oversight_scope:{colleges:['nec','unassigned']}},
    params:{id:'7'},query:{item:'Checkout'},screenPermissions:{grants},body:approval};
  const res={code:200,status(code){this.code=code;return this;},json(){return this;},sendStatus(code){this.code=code;}};
  await handlerFor('/:id/document')(req,res);
  assert.equal(res.code,404);
  await handlerFor('/:id/decision')(req,res);
  assert.equal(res.code,403);
});

test('Admin can act only on matrix-assigned stages',()=>{
  const row=request();
  const admin={role:'Admin',id:1,name:'Admin'};
  assert.throws(()=>decide(row,admin,approval));
  row.snapshot.policy.matrix[4][3]='Approve';
  row.items=prepare(row.snapshot,row.items.map(({tasks,...item})=>({...item,status:'Pending'})));
  // Admin goes first even though the policy lists Warden earlier.
  assert(!eligible(row,row.items[2],warden.role));
  assert(eligible(row,row.items[2],admin.role));
  Object.assign(row,decide(row,admin,{...approval,selected:['Mess reduction']}));
  const updated=decide(row,warden,{...approval,selected:['Mess reduction'],revision:1});
  assert.equal(updated.items[2].status,'Approved');
  assert.equal(updated.status,'Pending');
});
test('ordered stages, view only, stale and duplicate decisions',()=>{
  const row=request();
  assert.equal(row.items[1].status,'Approved');
  assert.throws(()=>decide(row,warden,approval));
  assert.throws(()=>decide(row,associate,{...approval,selected:['Checkout','Leave letter']}));
  Object.assign(row,decide(row,associate,approval));
  assert.throws(()=>decide(row,associate,approval));
  assert.throws(()=>decide(row,warden,approval));
  Object.assign(row,decide(row,warden,{...approval,revision:1}));
  assert.equal(row.status,'Ready for checkout');
  assert(eligible(row,row.items[2],'Warden'));
  assert.equal(row.history[1].actorId,12);
});
test('parallel decisions, required rejection and reason enforcement',()=>{
  const row=request('Parallel');
  // Warden stays last even in a parallel policy.
  assert.throws(()=>decide(row,warden,approval));
  assert.throws(()=>decide(row,associate,{...approval,action:'Rejected'}));
  const result=decide(row,associate,{...approval,action:'Rejected',note:'Invalid dates'});
  assert.equal(result.status,'Rejected');
});
test('correction pauses only selected task and access uses dedicated capability',()=>{
  const row=request();
  Object.assign(row,decide(row,associate,{...approval,action:'Correction',note:'Please attach a letter.'}));
  assert.equal(row.status,'Correction required');
  assert(!eligible(row,row.items[0],associate.role));
  assert(eligible(row,row.items[2],warden.role));
  const grants=defaultPermissions();
  assert(canCallApi(grants,'warden','/api/exit-approvals/1/decision','POST'));
  grants.warden['exit-approvals']=['view'];
  assert(!canCallApi(grants,'warden','/api/exit-approvals/1/decision','POST'));
});

test('warden waits for every other approver, and the QR appears only then',()=>{
  process.env.JWT_SECRET='test-fixture';
  const matrix=Array.from({length:6},()=>Array(4).fill('Hidden'));
  matrix[0][2]=matrix[3][0]=matrix[3][2]='Approve';
  const snapshot={policy:{mode:'Parallel',matrix}};
  const items=prepare(snapshot,['Checkout','Gate pass'].map(name=>({name,status:'Pending'})));
  const row={id:1,student_id:2,hostel_id:3,createdAt:new Date(),trip:{requestType:'checkout_and_gate_pass'},
    snapshot,items,status:state(items),history:[]};
  // Checkout has only the warden, but the parent still owes the gate pass.
  assert(!eligible(row,row.items[0],'Warden'));
  assert.deepEqual(studentMovementCodes(row,row.status),{});
  Object.assign(row,decide(row,{role:'Parent',id:5},{selected:['Gate pass'],revision:0,action:'Approved'}));
  assert(eligible(row,row.items[0],'Warden'));
  assert.deepEqual(Object.keys(studentMovementCodes(row,row.status)),['tripCode']);
  Object.assign(row,decide(row,warden,{selected:['Checkout','Gate pass'],revision:1,action:'Approved'}));
  assert.equal(row.status,'Ready for checkout');
  assert.deepEqual(Object.keys(studentMovementCodes(row,row.status)),['tripCode','gatePassCode']);
});

test('warden covers a missing parent with a reason, then takes the last step',()=>{
  const matrix=Array.from({length:6},()=>Array(4).fill('Hidden'));
  matrix[0][0]=matrix[3][0]='Approve';
  const snapshot={policy:{mode:'Sequential',matrix}};
  const items=prepare(snapshot,[{name:'Checkout',status:'Pending'}]);
  const row={status:state(items),snapshot,items,history:[],student_id:2};
  assert.deepEqual(standInChain(row,['Parent']).map(step=>step.role+':'+step.state),['Parent:missing','Warden:waiting']);
  const body={role:'Parent',note:'Spoke to the father by phone.',revision:0};
  assert.throws(()=>applyStandIn(row,warden,{...body,note:' '}),/reason/);
  assert.throws(()=>applyStandIn(row,warden,{...body,role:'Admin'}),/parent or tutor/);
  assert.throws(()=>applyStandIn(row,warden,{...body,revision:1}),/changed/);
  const result=applyStandIn(row,warden,body);
  assert.deepEqual(result.items[0].current,['Warden']);
  assert.equal(result.status,'Pending');
  assert.equal(result.history[0].onBehalfOf,'Parent');
});
