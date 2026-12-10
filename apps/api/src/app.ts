import {username,verifyPassword} from './accounts.js';
import Fastify from 'fastify';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import {randomBytes,randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {mkdir,writeFile,readFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {z,ZodError} from 'zod';
import {pool,rows,run,transaction} from './db.js';
import {day,item,resultSchema,HttpError,extractText,today} from './domain.js';
import {billingSummary} from './billing.js';
import {MAX_ATTEMPTS,BUDGET_MICROS} from './budget.js';
import {manualTasks} from './manual.js';
import {registerHouseholdTasks} from './household.js';
type Session={family_id:string;role:'parent'|'child';child_id:string|null;family_link_id?:string};
declare module 'fastify' {interface FastifyRequest {session:Session}}
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const id=z.string().uuid();
const decoded=(v:any)=>typeof v==='string'?JSON.parse(v):v;
const importView=(v:any)=>({...v,child_ids:decoded(v.child_ids),result:v.result?{...resultSchema.parse(decoded(v.result)),items:resultSchema.parse(decoded(v.result)).items.map(i=>({...i,dueDate:i.dueDate??(['review','failed'].includes(v.status)?today():null)}))}:null});
const childId=(s:string)=>id.parse(s);
const dataDir=resolve(process.env.DATA_DIR??'./data');
export function buildApp(){
 const app=Fastify({logger:{redact:['req.headers.authorization','req.headers.cookie']},bodyLimit:1024*1024,trustProxy:false});
 app.register(multipart,{limits:{files:5,fileSize:8*1024*1024,fields:4,fieldSize:200000,parts:9}});
 app.register(rateLimit,{max:180,timeWindow:'1 minute'});
 app.decorateRequest('session',{getter(){return (this as any)._session;},setter(value:Session){(this as any)._session=value;}});
 async function activeFamily(family:string){const [account]=await rows('SELECT enabled FROM parent_accounts WHERE family_id=?',[family]);if(account&&!account.enabled)throw new HttpError(401,'家庭账号已停用，请联系管理员');}
 const parent=(req:any)=>{if(req.session.role!=='parent')throw new HttpError(403,'仅家长可操作');};
 async function ownChildren(ids:string[],family:string,db:any=pool){const found=await rows(`SELECT id FROM children WHERE family_id=? AND id IN (${ids.map(()=>'?').join(',')})`,[family,...ids],db);if(found.length!==ids.length)throw new HttpError(400,'孩子归属无效或重复');}
 async function session(family:string,role:'parent'|'child',child:string|null){const token=randomBytes(32).toString('base64url');await run('INSERT INTO sessions(token_hash,family_id,role,child_id,expires_at) VALUES(?,?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 DAY))',[hash(token),family,role,child]);return {token,role,childId:child};}
 app.setErrorHandler((error,req,reply)=>{if(error instanceof ZodError)return reply.code(400).send({message:'输入不符合要求',details:error.issues.map(i=>({path:i.path,message:i.message}))});if(error instanceof SyntaxError)return reply.code(400).send({message:'JSON 格式无效'});const code=error instanceof Error&&'statusCode' in error?Number(error.statusCode):500;if(code>=500)req.log.error({err:error},'Request failed');return reply.code(code).send({message:code>=500?'服务暂时不可用，请稍后重试':error instanceof Error?error.message:'请求失败'});});
 app.addHook('preHandler',async req=>{
  if(['/api/health','/api/auth/login','/api/auth/pair'].includes(req.url.split('?')[0]))return;
  const token=req.headers.authorization?.replace(/^Bearer /,'');if(!token)throw new HttpError(401,'请先登录或绑定设备');
  const [session]=await rows<Session>('SELECT family_id,role,child_id FROM sessions WHERE token_hash=? AND expires_at>UTC_TIMESTAMP()',[hash(token)]);
  if(session){await activeFamily(session.family_id);req.session=session;return;}
  if(token.startsWith('family_')){const [link]=await rows('SELECT family_id,id FROM family_links WHERE token_hash=?',[hash(token)]);if(link){await activeFamily(link.family_id);req.session={family_id:link.family_id,role:'child',child_id:null,family_link_id:link.id};return;}}
  throw new HttpError(401,token.startsWith('family_')?'家庭共享链接无效或已撤销':'登录已过期，请重新登录');
 });
 app.addHook('onSend',async(req,reply,payload)=>{reply.header('Cache-Control','private, no-store');return payload;});
 app.get('/api/health',async()=>{await rows('SELECT 1');return {ok:true};});
 app.post('/api/auth/login',{config:{rateLimit:{max:8,timeWindow:'1 minute'}}},async req=>{const value=z.object({username,password:z.string().min(1).max(256)}).parse(req.body);return transaction(async db=>{const [account]=await rows('SELECT * FROM parent_accounts WHERE username=? FOR UPDATE',[value.username],db);const valid=await verifyPassword(value.password,account?.password_hash??'scrypt:00000000000000000000000000000000:'+ '00'.repeat(64));if(!account||!account.enabled||!valid)throw new HttpError(401,'账号或密码不正确，或账号已停用');const token=randomBytes(32).toString('base64url');await run("INSERT INTO sessions(token_hash,family_id,role,child_id,expires_at) VALUES(?,?,'parent',NULL,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 90 DAY))",[hash(token),account.family_id],db);return {token,role:'parent',childId:null};});});
 app.post('/api/auth/logout',async req=>{await run('DELETE FROM sessions WHERE token_hash=?',[hash(req.headers.authorization!.replace(/^Bearer /,''))]);return {ok:true};});
 app.get('/api/me',async req=>({...req.session,aiConfigured:!!process.env.MOONSHOT_API_KEY}));
 app.get('/api/children',async req=>rows(`SELECT id,name,grade FROM children WHERE family_id=?${req.session.child_id?' AND id=?':''} ORDER BY created_at`,[req.session.family_id,...(req.session.child_id?[req.session.child_id]:[])]));
 app.post('/api/children',async req=>{parent(req);const v=z.object({name:z.string().trim().min(1).max(40),grade:z.string().max(40).default('')}).parse(req.body);const cid=randomUUID();await run('INSERT INTO children(id,family_id,name,grade) VALUES(?,?,?,?)',[cid,req.session.family_id,v.name,v.grade]);return {id:cid,...v};});
 app.post('/api/pairing',async req=>{parent(req);const {childId:cid}=z.object({childId:id.nullable().default(null)}).parse(req.body);if(cid)await ownChildren([cid],req.session.family_id);const code=randomBytes(6).toString('hex').toUpperCase();await run('DELETE FROM pairing_codes WHERE expires_at<UTC_TIMESTAMP()');await run('INSERT INTO pairing_codes(code_hash,family_id,child_id,expires_at) VALUES(?,?,?,DATE_ADD(UTC_TIMESTAMP(),INTERVAL 10 MINUTE))',[hash(code),req.session.family_id,cid]);return {code,expiresIn:600};});
 app.post('/api/auth/pair',{config:{rateLimit:{max:10,timeWindow:'1 minute'}}},async req=>{const {code}=z.object({code:z.string().trim().length(12).transform(v=>v.toUpperCase())}).parse(req.body);const record=await transaction(async db=>{const [p]=await rows('SELECT * FROM pairing_codes WHERE code_hash=? AND expires_at>UTC_TIMESTAMP() FOR UPDATE',[hash(code)],db);if(!p)throw new HttpError(400,'配对码无效或已过期');await run('DELETE FROM pairing_codes WHERE code_hash=?',[hash(code)],db);return p;});await activeFamily(record.family_id);return session(record.family_id,'child',record.child_id);});
 app.get('/api/family-link',async req=>{parent(req);const [link]=await rows('SELECT id,created_at FROM family_links WHERE family_id=?',[req.session.family_id]);return link?{enabled:true,id:link.id,createdAt:link.created_at}:{enabled:false};});
 app.post('/api/family-link',async req=>{parent(req);const {reset}=z.object({reset:z.boolean().default(false)}).parse(req.body??{});return transaction(async db=>{
  await rows('SELECT id FROM families WHERE id=? FOR UPDATE',[req.session.family_id],db);
  const [old]=await rows('SELECT id FROM family_links WHERE family_id=?',[req.session.family_id],db);if(old&&!reset)throw new HttpError(409,'共享链接已存在；重新生成会撤销旧链接');
  const token='family_'+randomBytes(32).toString('base64url'),linkId=randomUUID();
  if(old)await run('UPDATE family_links SET id=?,token_hash=?,created_at=CURRENT_TIMESTAMP WHERE family_id=?',[linkId,hash(token),req.session.family_id],db);
  else await run('INSERT INTO family_links(family_id,id,token_hash) VALUES(?,?,?)',[req.session.family_id,linkId,hash(token)],db);
  return {id:linkId,token};
 });});
 app.delete('/api/family-link',async req=>{parent(req);await transaction(async db=>{await rows('SELECT id FROM families WHERE id=? FOR UPDATE',[req.session.family_id],db);await run('DELETE FROM family_links WHERE family_id=?',[req.session.family_id],db);});return {ok:true};});
 app.get('/api/devices',async req=>{parent(req);return rows('SELECT token_hash AS id,child_id,created_at,expires_at FROM sessions WHERE family_id=? AND role=\'child\' AND expires_at>UTC_TIMESTAMP()',[req.session.family_id]);});
 app.delete('/api/devices/:id',async req=>{parent(req);const tokenHash=z.string().regex(/^[a-f0-9]{64}$/).parse((req.params as any).id);await run('DELETE FROM sessions WHERE token_hash=? AND family_id=? AND role=\'child\'',[tokenHash,req.session.family_id]);return {ok:true};});
 app.get('/api/imports',async req=>{parent(req);return (await rows("SELECT * FROM imports WHERE family_id=? AND import_kind<>'household' ORDER BY created_at DESC LIMIT 100",[req.session.family_id])).map(importView);});
 app.get('/api/imports/:id',async req=>{parent(req);const [v]=await rows('SELECT * FROM imports WHERE id=? AND family_id=?',[childId((req.params as any).id),req.session.family_id]);if(!v)throw new HttpError(404,'导入记录不存在');const attachments=await rows('SELECT id,name,mime FROM attachments WHERE import_id=?',[v.id]);return {...importView(v),attachments,billing:await billingSummary(v.id)};});
 app.post('/api/imports/manual',async req=>{
  parent(req);const input=z.object({text:z.string().min(1).max(50000),workDate:day,childIds:z.array(id).min(1).max(20)}).parse(req.body);
  await ownChildren(input.childIds,req.session.family_id);const result=manualTasks(input.text,input.workDate),iid=randomUUID();
  await run("INSERT INTO imports(id,family_id,child_ids,work_date,source_text,status,result,import_kind) VALUES(?,?,?,?,?,'review',?,'manual')",[iid,req.session.family_id,JSON.stringify(input.childIds),input.workDate,input.text,JSON.stringify(result)]);
  return {id:iid};
 });
 app.post('/api/imports',async req=>{
  parent(req);const fields:Record<string,string>={};const files:{id:string;name:string;mime:string;path:string}[]=[];await mkdir(dataDir,{recursive:true});let source='';const importId=randomUUID();let committed=false;
  try {
   for await(const part of req.parts()){
    if(part.type==='field'){if(typeof part.value==='string')fields[part.fieldname]=part.value;continue;}
    const bytes=await part.toBuffer();if(part.file.truncated)throw new HttpError(413,'单个文件不能超过 8MB');
    let mime='';if(bytes.subarray(0,3).equals(Buffer.from([255,216,255])))mime='image/jpeg';else if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))mime='image/png';else if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP')mime='image/webp';
    if(!mime){source+='\n'+extractText(part.filename,bytes);mime='text/plain';}
    const aid=randomUUID();const path=resolve(dataDir,aid);await writeFile(path,bytes,{flag:'wx'});files.push({id:aid,name:part.filename.slice(0,255),mime,path});
   }
   const workDate=day.parse(fields.workDate);const ids=z.array(id).min(1).max(20).parse(JSON.parse(fields.childIds??'[]'));await ownChildren(ids,req.session.family_id);
   source=z.string().max(50000).parse((fields.text??'')+source);if(!source.trim()&&!files.some(f=>f.mime.startsWith('image/')))throw new HttpError(400,'请粘贴消息或上传截图 / 文件');
   const mode=z.enum(['ai','manual']).parse(fields.mode??'ai');
   if(mode==='manual'){
    if(files.some(file=>!file.mime.startsWith('image/')))throw new HttpError(400,'直接录入仅支持文字和图片附件');
    const result=manualTasks(fields.text??'',workDate);
    await transaction(async db=>{await run("INSERT INTO imports(id,family_id,child_ids,work_date,source_text,status,result,import_kind) VALUES(?,?,?,?,?,'review',?,'manual')",[importId,req.session.family_id,JSON.stringify(ids),workDate,fields.text,JSON.stringify(result)],db);for(const file of files)await run('INSERT INTO attachments(id,import_id,family_id,name,mime,path) VALUES(?,?,?,?,?,?)',[file.id,importId,req.session.family_id,file.name,file.mime,file.path],db);});committed=true;return {id:importId};
   }
   await transaction(async db=>{await run('INSERT INTO imports(id,family_id,child_ids,work_date,source_text) VALUES(?,?,?,?,?)',[importId,req.session.family_id,JSON.stringify(ids),workDate,source],db);for(const f of files)await run('INSERT INTO attachments(id,import_id,family_id,name,mime,path) VALUES(?,?,?,?,?,?)',[f.id,importId,req.session.family_id,f.name,f.mime,f.path],db);});committed=true;return {id:importId};
  }finally {if(!committed)await Promise.all(files.map(f=>unlink(f.path).catch(()=>{})));}
 });
 app.put('/api/imports/:id',async req=>{parent(req);const iid=childId((req.params as any).id);const v=z.object({version:z.number().int().nonnegative(),result:resultSchema,childIds:z.array(id).min(1).max(20),workDate:day}).parse(req.body);await ownChildren(v.childIds,req.session.family_id);const r=await run("UPDATE imports SET result=?,child_ids=?,work_date=?,status='review',version=version+1,error=NULL WHERE id=? AND family_id=? AND version=? AND status IN ('review','failed')",[JSON.stringify(v.result),JSON.stringify(v.childIds),v.workDate,iid,req.session.family_id,v.version]);if(!r.affectedRows)throw new HttpError(409,'记录状态已变化，请刷新后重试');return {ok:true};});
 app.post('/api/imports/:id/retry',async req=>{parent(req);const iid=childId((req.params as any).id);return transaction(async db=>{
  const [job]=await rows('SELECT status,ai_legacy_unknown FROM imports WHERE id=? AND family_id=? FOR UPDATE',[iid,req.session.family_id],db);
  if(!job||job.status!=='failed')throw new HttpError(409,'仅失败记录可重试');
  if(job.ai_legacy_unknown)throw new HttpError(409,'旧版记录的历史用量未知，请手动整理或重新导入并明确作为新批次计费');
  const attempts=await rows('SELECT reserved_micros,charged_micros,state FROM ai_attempts WHERE import_id=?',[iid],db);
  if(attempts.length>=MAX_ATTEMPTS||attempts.reduce((sum,a)=>sum+Number(a.charged_micros??a.reserved_micros),0)>=BUDGET_MICROS)throw new HttpError(409,'该批生成次数或预算已达上限，请手动整理');
  await run("UPDATE imports SET status='queued',error=NULL,version=version+1 WHERE id=?",[iid],db);return {ok:true};
 });});
 app.post('/api/imports/:id/publish',async req=>{parent(req);const iid=childId((req.params as any).id);const {version}=z.object({version:z.number().int().nonnegative()}).parse(req.body);return transaction(async db=>{const [j]=await rows("SELECT * FROM imports WHERE id=? AND family_id=? FOR UPDATE",[iid,req.session.family_id],db);if(!j||j.status!=='review'||j.version!==version)throw new HttpError(409,'请保存并刷新草稿后再发布');const draft=resultSchema.parse(decoded(j.result));if(!draft.items.length)throw new HttpError(400,'没有可发布的作业');if(draft.items.some(i=>i.subject==='待确认'))throw new HttpError(400,'请先选择待确认任务的科目');const ids:string[]=decoded(j.child_ids);await ownChildren(ids,req.session.family_id,db);for(const cid of ids)for(const i of draft.items)await run('INSERT INTO assignments(id,family_id,child_id,import_id,work_date,subject,content,due_date,materials,priority,priority_reason) VALUES(?,?,?,?,?,?,?,?,?,?,?)',[randomUUID(),req.session.family_id,cid,iid,j.work_date,i.subject,i.content,i.dueDate??today(),i.materials,i.priority,i.priorityReason],db);await run("UPDATE imports SET status='published',version=version+1 WHERE id=?",[iid],db);return {ok:true,count:ids.length*draft.items.length};});});
 app.post('/api/imports/:id/withdraw',async req=>{parent(req);await transaction(async db=>{const iid=childId((req.params as any).id);const [j]=await rows('SELECT status FROM imports WHERE id=? AND family_id=? FOR UPDATE',[iid,req.session.family_id],db);if(!j||j.status!=='published')throw new HttpError(409,'当前记录未发布');await run('DELETE FROM assignments WHERE import_id=? AND family_id=?',[iid,req.session.family_id],db);await run("UPDATE imports SET status='review',version=version+1 WHERE id=?",[iid],db);});return {ok:true};});
 app.get('/api/assignments',async req=>{
  const q=z.object({childId:id,date:day.optional(),pending:z.enum(['true','false']).optional(),view:z.enum(['child','child-other']).optional(),offset:z.coerce.number().int().min(0).max(1000000).default(0)}).parse(req.query);
  if(req.session.child_id&&req.session.child_id!==q.childId)throw new HttpError(403,'只能查看绑定孩子');
  await ownChildren([q.childId],req.session.family_id);
  if(q.view){
   const current=today(),other=q.view==='child-other';
   return rows("SELECT * FROM assignments WHERE cancelled_at IS NULL AND family_id=? AND child_id=?"+(other?" AND completed=FALSE AND work_date<>?"+(q.date?" AND work_date=?":""):" AND work_date=?")+" ORDER BY completed,CASE WHEN priority='high' THEN 0 ELSE 1 END,due_date IS NULL,due_date,work_date,created_at,id LIMIT 500 OFFSET "+q.offset,[req.session.family_id,q.childId,current,...(other&&q.date?[q.date]:[])]);
  }
  return rows(`SELECT * FROM assignments WHERE cancelled_at IS NULL AND family_id=? AND child_id=?${q.pending==='true'?' AND completed=FALSE':q.date?' AND work_date=?':''} ORDER BY work_date,subject,created_at LIMIT 1000`,[req.session.family_id,q.childId,...(q.pending!=='true'&&q.date?[q.date]:[])]);
 });
 app.post('/api/assignments/:id/republish',async req=>{
  parent(req);const aid=childId((req.params as any).id);const {revision}=z.object({revision:z.number().int().positive()}).parse(req.body);
  return transaction(async db=>{
   const [a]=await rows('SELECT * FROM assignments WHERE id=? AND family_id=? AND cancelled_at IS NULL FOR UPDATE',[aid,req.session.family_id],db);
   if(!a||a.revision!==revision)throw new HttpError(409,'作业已变化，请刷新后重新发布');
   const iid=randomUUID(),workDate=today();const result={items:[{subject:a.subject,content:a.content,priority:a.priority,priorityReason:a.priority_reason??'',dueDate:null,materials:a.materials,warning:''}],notices:[]};
   await run("INSERT INTO imports(id,family_id,child_ids,work_date,source_text,status,result,import_kind) VALUES(?,?,?,?,?,'review',?,'manual')",[iid,req.session.family_id,JSON.stringify([a.child_id]),workDate,a.content,JSON.stringify(result)],db);
   const files=await rows('SELECT name,mime,path FROM attachments WHERE import_id=? AND family_id=?',[a.import_id,req.session.family_id],db);
   for(const file of files)await run('INSERT INTO attachments(id,import_id,family_id,name,mime,path) VALUES(?,?,?,?,?,?)',[randomUUID(),iid,req.session.family_id,file.name,file.mime,file.path],db);
   return {id:iid};
  });
 });
 app.put('/api/assignments/:id/complete',async req=>{const aid=childId((req.params as any).id);const v=z.object({completed:z.boolean(),revision:z.number().int().positive()}).parse(req.body);const r=await run(`UPDATE assignments SET completed=?,completed_at=CASE WHEN ? THEN COALESCE(completed_at,UTC_TIMESTAMP()) ELSE NULL END,updated=FALSE WHERE cancelled_at IS NULL AND id=? AND family_id=? AND revision=?${req.session.child_id?' AND child_id=?':''}`,[v.completed,v.completed,aid,req.session.family_id,v.revision,...(req.session.child_id?[req.session.child_id]:[])]);if(!r.affectedRows)throw new HttpError(409,'作业已变化，请刷新');return {ok:true};});
 app.put('/api/assignments/:id',async req=>{parent(req);const v=item.extend({revision:z.number().int().positive()}).parse(req.body);const r=await run('UPDATE assignments SET subject=?,content=?,due_date=?,materials=?,priority=?,priority_reason=?,completed=FALSE,completed_at=NULL,updated=TRUE,revision=revision+1 WHERE cancelled_at IS NULL AND id=? AND family_id=? AND revision=?',[v.subject,v.content,v.dueDate,v.materials,v.priority,v.priorityReason,childId((req.params as any).id),req.session.family_id,v.revision]);if(!r.affectedRows)throw new HttpError(409,'作业已变化，请刷新');return {ok:true};});
 app.delete('/api/assignments/:id',async req=>{parent(req);const {revision}=z.object({revision:z.number().int().positive()}).parse(req.body);const r=await run('DELETE FROM assignments WHERE id=? AND family_id=? AND revision=?',[childId((req.params as any).id),req.session.family_id,revision]);if(!r.affectedRows)throw new HttpError(409,'作业已变化或已删除，请刷新');return {ok:true};});
 app.get('/api/assignments/:id/attachments',async req=>{const aid=childId((req.params as any).id);const found=await rows(`SELECT import_id FROM assignments WHERE id=? AND family_id=?${req.session.child_id?' AND child_id=?':''}`,[aid,req.session.family_id,...(req.session.child_id?[req.session.child_id]:[])]);if(!found.length)throw new HttpError(404,'作业不存在');return rows('SELECT id,name,mime FROM attachments WHERE import_id=?',[found[0].import_id]);});
 app.get('/api/attachments/:id',async(req,reply)=>{const aid=childId((req.params as any).id);const [a]=await rows('SELECT * FROM attachments WHERE id=? AND family_id=?',[aid,req.session.family_id]);if(!a)throw new HttpError(404,'附件不存在');if(req.session.role==='child'){const allowed=await rows(`SELECT id FROM assignments WHERE import_id=? AND family_id=?${req.session.child_id?' AND child_id=?':''} LIMIT 1`,[a.import_id,req.session.family_id,...(req.session.child_id?[req.session.child_id]:[])]);if(!allowed.length)throw new HttpError(403,'尚无权查看此附件');}return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').type(a.mime).send(await readFile(a.path));});
 registerHouseholdTasks(app,parent,ownChildren);
 return app;
}
