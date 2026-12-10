import {emitKeypressEvents} from 'node:readline';
import {migrate,pool,rows} from './db.js';
import {createAccount,manageAccount,username} from './accounts.js';
async function secret(label:string):Promise<string>{
 if(!process.stdin.isTTY)throw new Error('请使用 docker compose exec api（保留交互终端）');
 process.stdout.write(label);emitKeypressEvents(process.stdin);process.stdin.setRawMode(true);process.stdin.resume();
 return new Promise((resolve,reject)=>{let value='';const done=(error?:Error)=>{process.stdin.off('keypress',handler);process.stdin.setRawMode(false);process.stdin.pause();process.stdout.write('\n');if(error)reject(error);else resolve(value);};const handler=(text:string,key:any)=>{if(key?.ctrl&&key.name==='c')return done(new Error('已取消'));if(key?.name==='return')return done();if(key?.name==='backspace'){value=Array.from(value).slice(0,-1).join('');return;}if(text&&!key?.ctrl&&!key?.meta)value+=text;};process.stdin.on('keypress',handler);});
}
try{
 const [action,name]=process.argv.slice(2);if(!['create','list','reset','disable','enable'].includes(action))throw new Error('用法：account-cli.js create|list|reset|disable|enable [账号]');
 if(action!=='list')username.parse(name);await migrate();
 if(action==='list')console.table(await rows('SELECT username,enabled,created_at FROM parent_accounts ORDER BY created_at,username'));
 else if(action==='create'||action==='reset'){const password=await secret('密码（至少12位，不显示）：');if(password!==await secret('再次输入：'))throw new Error('两次密码不一致');if(action==='create')await createAccount(name,password);else await manageAccount(name,'reset',password);console.log('账号已'+(action==='create'?'创建':'重置密码'));}
 else {await manageAccount(name,action as 'disable'|'enable');console.log('账号已'+(action==='disable'?'停用':'恢复'));}
}catch(e){console.error(e instanceof Error&&'code' in e&&e.code==='ER_DUP_ENTRY'?'账号已存在':e instanceof Error&&e.name==='ZodError'?'账号须为3–40位字母、数字、下划线或短横线；密码须12–256位':e instanceof Error?e.message:'操作失败');process.exitCode=1;}finally{await pool.end();}
