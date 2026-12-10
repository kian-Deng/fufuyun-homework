import {randomBytes,randomUUID,scrypt as derive,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {z} from 'zod';
import {rows,run,transaction} from './db.js';
import {HttpError} from './domain.js';
const scrypt=promisify(derive);
export const username=z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{2,39}$/);
export async function passwordHash(password:string){z.string().min(12).max(256).parse(password);const salt=randomBytes(16).toString('hex');return `scrypt:${salt}:${(await scrypt(password,salt,64) as Buffer).toString('hex')}`;}
export async function verifyPassword(password:string,encoded:string){const [,salt,key]=encoded.split(':');const actual=await scrypt(password,salt,64) as Buffer;const expected=Buffer.from(key,'hex');return actual.length===expected.length&&timingSafeEqual(actual,expected);}
export async function createAccount(name:string,password:string){name=username.parse(name);const encoded=await passwordHash(password);return transaction(async db=>{const family=randomUUID();await run('INSERT INTO families(id,name) VALUES(?,?)',[family,name+'的家庭'],db);await run('INSERT INTO parent_accounts(username,family_id,password_hash) VALUES(?,?,?)',[name,family,encoded],db);return family;});}
export async function manageAccount(name:string,action:'reset'|'disable'|'enable',password?:string){name=username.parse(name);const encoded=action==='reset'?await passwordHash(password??''):null;await transaction(async db=>{const [account]=await rows('SELECT family_id FROM parent_accounts WHERE username=? FOR UPDATE',[name],db);if(!account)throw new HttpError(404,'账号不存在');if(action==='reset'){await run('UPDATE parent_accounts SET password_hash=? WHERE username=?',[encoded,name],db);await run("DELETE FROM sessions WHERE family_id=? AND role='parent'",[account.family_id],db);}else await run('UPDATE parent_accounts SET enabled=? WHERE username=?',[action==='enable',name],db);});}
