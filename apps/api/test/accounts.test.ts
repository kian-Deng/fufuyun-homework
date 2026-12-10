import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createAccount,manageAccount,passwordHash,verifyPassword} from '../src/accounts.js';
import {migrate,pool,rows,run} from '../src/db.js';
import {buildApp} from '../src/app.js';
import {today} from '../src/domain.js';
test('password hashes are salted and reject incorrect passwords',async()=>{const a=await passwordHash('trial-password-long');assert.notEqual(a,await passwordHash('trial-password-long'));assert.ok(await verifyPassword('trial-password-long',a));assert.ok(!await verifyPassword('wrong',a));});
test('allocated accounts isolate families; reset and suspension cover all entry points',{skip:process.env.RUN_MYSQL_TESTS!=='1'},async()=>{
 if(!process.env.DB_NAME?.endsWith('_test'))throw new Error('Requires isolated test database');
 process.env.PARENT_PASSWORD='test-bootstrap-password';const app=buildApp(),families:string[]=[];const names=['a'+randomUUID().replaceAll('-',''),'b'+randomUUID().replaceAll('-','')];
 const req=(url:string,token='',method:any='GET',payload?:any)=>app.inject({url,method,payload,headers:{Authorization:'Bearer '+token}});
 const login=async(name:string,password='trial-password-long')=>{const r=await req('/api/auth/login','','POST',{username:name,password});assert.equal(r.statusCode,200,r.body);return r.json().token;};
 try{
  await migrate();for(const name of names)families.push(await createAccount(name,'trial-password-long'));
  const owner=await login('owner','test-bootstrap-password');assert.equal((await req('/api/me',owner)).statusCode,200);
  const tokens=await Promise.all(names.map(name=>login(name)));const children:string[]=[];
  for(const token of tokens){const r=await req('/api/children',token,'POST',{name:'试用孩子'});assert.equal(r.statusCode,200,r.body);children.push(r.json().id);}
  assert.equal((await req('/api/children',tokens[0])).json().length,1);
  assert.equal((await req('/api/assignments?childId='+children[0],tokens[1])).statusCode,400);
  const job=(await req('/api/imports/manual',tokens[0],'POST',{text:'语文复习',workDate:'2026-01-01',childIds:[children[0]]})).json();
  const detail=(await req('/api/imports/'+job.id,tokens[0])).json();assert.equal(detail.result.items[0].dueDate,today());assert.equal((await req('/api/imports/'+job.id,tokens[1])).statusCode,404);
  detail.result.items[0].subject='语文';detail.result.items[0].dueDate=null;
  assert.equal((await req('/api/imports/'+job.id,tokens[0],'PUT',{version:0,result:detail.result,workDate:'2026-01-01',childIds:[children[0]]})).statusCode,200);
  assert.equal((await req('/api/imports/'+job.id+'/publish',tokens[0],'POST',{version:1})).statusCode,200);
  const [task]=await rows('SELECT * FROM assignments WHERE import_id=?',[job.id]);assert.equal(task.due_date,today());
  assert.equal((await req('/api/assignments/'+task.id+'/republish',tokens[1],'POST',{revision:1})).statusCode,409);
  const attachment=randomUUID();await run('INSERT INTO attachments(id,family_id,import_id,name,mime,path) VALUES(?,?,?,?,?,?)',[attachment,families[0],job.id,'a.png','image/png','not-a-file']);assert.equal((await req('/api/attachments/'+attachment,tokens[1])).statusCode,404);
  const ht=(await req('/api/household-tasks',tokens[0],'POST',{content:'钢琴'})).json();assert.equal((await req('/api/household-tasks',tokens[1])).json().length,0);
  assert.equal((await req('/api/household-tasks/assign',tokens[1],'POST',{taskIds:[ht.id],childIds:[children[1]],mode:'range',startDate:today(),endDate:today()})).statusCode,400);
  const link=(await req('/api/family-link',tokens[0],'POST',{})).json().token;
  const code=(await req('/api/pairing',tokens[0],'POST',{})).json().code;const child=(await req('/api/auth/pair','','POST',{code})).json().token;
  await manageAccount(names[0],'reset','replacement-password');assert.equal((await req('/api/me',tokens[0])).statusCode,401);assert.equal((await req('/api/me',child)).statusCode,200);const fresh=await login(names[0],'replacement-password');
  await manageAccount(names[0],'disable');for(const token of [fresh,child,link])assert.equal((await req('/api/me',token)).statusCode,401);
  assert.equal((await req('/api/auth/login','','POST',{username:names[0],password:'replacement-password'})).statusCode,401);assert.equal((await req('/api/me',tokens[1])).statusCode,200);
  await manageAccount(names[0],'enable');for(const token of [fresh,child,link])assert.equal((await req('/api/me',token)).statusCode,200);assert.equal((await req('/api/children',fresh)).json()[0].id,children[0]);
 }finally{for(const family of families){for(const table of ['parent_accounts','sessions','family_links','pairing_codes','attachments','assignments','imports','household_tasks','children','families'])await run('DELETE FROM '+table+' WHERE '+(table==='families'?'id':'family_id')+'=?',[family]).catch(()=>{});}await app.close();await pool.end();}
});
