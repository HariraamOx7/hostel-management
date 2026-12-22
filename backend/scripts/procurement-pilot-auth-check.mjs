import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {once} from 'node:events';
import express from 'express';
import sequelize from '../config/database.js';
import {initAssociations} from '../models/index.js';
import {login,supplierLogin} from '../controllers/authController.js';
import permissions from '../routes/permissions.js';
import procurement from '../routes/procurement.js';
import {enabledInventoryIds} from '../services/procurementAccess.js';
initAssociations();
let server;
try{
  const [[target]]=await sequelize.query('SELECT DATABASE() AS database_name');
  assert.equal(target.database_name,'hostel_management');
  assert.deepEqual(await enabledInventoryIds(),[82]);
  const credentials=JSON.parse(await readFile(new URL('../private/procurement-pilot-credentials.json',import.meta.url),'utf8'));
  const app=express();app.use(express.json());
  app.post('/api/auth/login',login);app.post('/api/auth/supplier-login',supplierLogin);
  app.use('/api/permissions',permissions);app.use('/api/procurement',procurement);
  server=app.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port+'/api';
  async function call(method,path,token,body,expected){
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})});
    const data=await response.json();
    assert.equal(response.status,expected,method+' '+path+': '+(data.message||response.status));return data;
  }
  for(const role of ['mess','supplier']){
    const account=credentials[role];
    const token=(await call('POST',role==='mess'?'/auth/login':'/auth/supplier-login',null,{username:account.email,email:account.email,password:account.password},200)).token;
    assert.ok(token);
    const policy=(await call('GET','/permissions/mine',token,null,200)).data;
    assert.equal(policy.role,role);assert.deepEqual(policy.procurement.map(row=>row.id),[82]);
    const overview=(await call('GET','/procurement/inventories/82/overview',token,null,200)).data;
    assert.ok(overview.queues.every(queue=>queue.count===queue.rows.length));
    await call('GET','/procurement/inventories/10/overview',token,null,403);
    if(role==='mess'){
      await call('GET','/procurement/inventories/82/requests',token,null,200);
      await call('GET','/procurement/inventories/82/orders',token,null,200);
      await call('GET','/procurement/reports/stock?inventory_id=82',token,null,200);
    }else{
      await call('GET','/procurement/supplier/orders',token,null,200);
      await call('GET','/procurement/supplier/opportunities',token,null,200);
      await call('GET','/procurement/invoices',token,null,200);
      await call('GET','/procurement/reports/finance',token,null,403);
    }
    console.log('PASS: '+role+' login, inventory 82 scope, overview and cross-inventory denial.');
  }
}finally{if(server)await new Promise(resolve=>server.close(resolve));await sequelize.close();}
