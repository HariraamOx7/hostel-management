import { randomBytes } from 'node:crypto';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import bcrypt from 'bcryptjs';
import sequelize from '../config/database.js';
import { User,Role,Inventory,InventoryHostel,Hostel,initAssociations } from '../models/index.js';
import { ProcurementSupplierProfile } from '../models/procurement.js';
import { normalizeRole } from '../../shared/roles.js';
import { procurementInventories,enabledInventoryIds } from '../services/procurementAccess.js';
import { readPermissionPolicy,savePermissionPolicy } from '../services/permissions.js';
import { supplierLogin,completeSupplierSetup } from '../controllers/authController.js';
import { createSupplier,createAccount,updateOwnProfile,submitOwnProfile,linkSeller,setInventories,activate,setInviteSender } from '../services/procurementSuppliers.js';
import assert from 'node:assert/strict';

const pilotId=82;
const credentialsPath=new URL('../private/procurement-pilot-credentials.json',import.meta.url);
const strongPassword=()=> 'Demo-9a!'+randomBytes(18).toString('base64url');
const temporaryPassword=()=> 'Setup-9a!'+randomBytes(18).toString('base64url');
const call=async(handler,body)=>{
  const response={statusCode:200,set(){return this;},status(code){this.statusCode=code;return this;},json(data){this.data=data;return this;}};
  await handler({body},response);
  return response;
};
initAssociations();
try{
  const [[target]]=await sequelize.query('SELECT DATABASE() AS database_name');
  assert.equal(target.database_name,'hostel_management');
  assert.deepEqual(await enabledInventoryIds(),[pilotId]);
  const inventory=await Inventory.findByPk(pilotId);
  assert.equal(inventory?.name,'Sample Inventory (Demo)');
  const assignment=await InventoryHostel.findAll({where:{inventory_id:pilotId}});
  assert.equal(assignment.length,1);
  const hostel=await Hostel.findByPk(assignment[0].hostel_id);
  assert.ok(hostel?.is_active);
  const roles=await Role.findAll();
  const role=name=>roles.find(row=>normalizeRole(row.roleName)===name);
  const admin=await User.findOne({where:{roleId:role('admin').roleId,status:true}});
  assert.ok(admin);
  let credentials;
  try{credentials=JSON.parse(await readFile(credentialsPath,'utf8'));}
  catch(error){
    if(error.code!=='ENOENT')throw error;
    credentials={inventory_id:pilotId,mess:{email:'procurement-pilot-mess@example.invalid',username:'Procurement Pilot Mess',password:strongPassword()},
      supplier:{email:'procurement-pilot-supplier@example.invalid',username:'Procurement Pilot Supplier',password:strongPassword(),temporary_password:temporaryPassword()}};
    await mkdir(new URL('../private/',import.meta.url),{recursive:true});
    await writeFile(credentialsPath,JSON.stringify(credentials,null,2),{flag:'wx',mode:0o600});
  }
  assert.equal(credentials.inventory_id,pilotId);
  assert.equal(credentials.mess.email,'procurement-pilot-mess@example.invalid');
  assert.equal(credentials.supplier.email,'procurement-pilot-supplier@example.invalid');

  const messRole=role('mess');
  let mess=await User.findOne({where:{userMail:credentials.mess.email}});
  if(!mess)mess=await User.create({userName:credentials.mess.username,userMail:credentials.mess.email,
    password:await bcrypt.hash(credentials.mess.password,10),roleId:messRole.roleId,hostel_id:hostel.id,status:true});
  assert.equal(mess.hostel_id,hostel.id);assert.equal(mess.roleId,messRole.roleId);

  const supplierName=credentials.supplier.username;
  let profile=await ProcurementSupplierProfile.findOne({where:{legal_name:supplierName}});
  if(!profile){
    const created=await createSupplier(admin.userId,{legal_name:supplierName,owner_name:'Demo Contact',contact_email:credentials.supplier.email});
    profile=await ProcurementSupplierProfile.findByPk(created.id);
  }
  setInviteSender(async()=>({success:true}));
  if(!profile.owner_user_id){
    assert.ok(credentials.supplier.temporary_password);
    await createAccount(profile.supplier_id,admin.userId,{email:credentials.supplier.email,password:credentials.supplier.temporary_password});
    await profile.reload();
  }
  const supplier=await User.findByPk(profile.owner_user_id);
  assert.equal(supplier.userMail,credentials.supplier.email);
  if(supplier.must_change_password){
    const activation=await call(supplierLogin,{email:credentials.supplier.email,password:credentials.supplier.temporary_password});
    assert.equal(activation.statusCode,200);assert.ok(activation.data.activationToken);
    const setup=await call(completeSupplierSetup,{activationToken:activation.data.activationToken,newPassword:credentials.supplier.password,confirmPassword:credentials.supplier.password});
    assert.equal(setup.statusCode,200);
  }
  if(profile.onboarding_status==='pending_profile'){
    await updateOwnProfile(supplier.userId,{fields:{contact_phone:'6000000000',gst:'33ZZZZZ0000Z1Z0',address_line1:'Demo only',city:'Demo',state:'Tamil Nadu',pin:'626001',country:'India',delivery_area:'Sample Inventory (Demo)'},bank:{bank_name:'Demo bank',holder:supplierName,account_number:'000000000000',ifsc:'DEMO0000000'}});
    await submitOwnProfile(supplier.userId);await profile.reload();
  }
  const [seller]=await sequelize.query('SELECT store_id FROM tbl_procurement_seller WHERE supplier_id=:id',{replacements:{id:profile.supplier_id}});
  if(!seller.length)await linkSeller(profile.supplier_id,admin.userId,{create:true});
  await setInventories(profile.supplier_id,admin.userId,{inventory_ids:[pilotId]});
  if(profile.onboarding_status!=='active')await activate(profile.supplier_id,admin.userId);
  const policy=await readPermissionPolicy();
  const pilotGrants={'procurement':['view'],'procurement-requests':['view','create','edit'],'procurement-orders':['view','export'],
    'procurement-receipts':['view','create','export'],'procurement-reports':['view','export']};
  for(const [screen,actions] of Object.entries(pilotGrants))policy.grants.mess[screen]=[...new Set([...(policy.grants.mess[screen]||[]),...actions])];
  await savePermissionPolicy({revision:policy.revision,grants:policy.grants,reason:'Authorized local procurement demo pilot access'},admin);
  assert.deepEqual((await procurementInventories({userId:mess.userId,role:'mess',hostel_id:mess.hostel_id})).map(row=>row.id),[pilotId]);
  assert.deepEqual((await procurementInventories({userId:supplier.userId,role:'supplier'})).map(row=>row.id),[pilotId]);
  delete credentials.supplier.temporary_password;
  await writeFile(credentialsPath,JSON.stringify(credentials,null,2),{mode:0o600});
  console.log(JSON.stringify({inventory:pilotId,mess:credentials.mess.email,supplier:credentials.supplier.email,credentials_file:'backend/private/procurement-pilot-credentials.json',scope_verified:true},null,2));
}finally{await sequelize.close();}
