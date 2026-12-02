import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateImages,pastedImages,readClipboardImages} from '../../web/src/image-input.ts';
test('image inputs enforce shared attachment limits and supported formats',()=>{
 const png=new File(['image'],'test.png',{type:'image/png'});
 assert.deepEqual(validateImages([png],4),[png]);assert.throws(()=>validateImages([png],5),/5个/);
 assert.throws(()=>validateImages([new File([new Uint8Array(8*1024*1024+1)],'large.png',{type:'image/png'})],0),/8MB/);
 assert.throws(()=>validateImages([new File(['svg'],'a.svg',{type:'image/svg+xml'})],0),/格式/);
 assert.deepEqual(pastedImages({files:[png],items:[]} as any),[png]);assert.deepEqual(pastedImages({files:[],items:[{kind:'string',type:'text/plain'}]} as any),[]);
 assert.deepEqual(pastedImages({files:[],items:[{kind:'file',type:'image/png',getAsFile:()=>png}]} as any),[png]);
});
test('explicit clipboard reading chooses one image representation and handles unavailable images',async()=>{
 await assert.rejects(()=>readClipboardImages(undefined),/不支持/);
 await assert.rejects(()=>readClipboardImages({read:async()=>[]} as any),/没有可用图片/);
 let reads=0;const result=await readClipboardImages({read:async()=>[{types:['text/html','image/png','image/webp'],getType:async(type:string)=>{reads++;return new Blob(['image'],{type});}}]} as any);
 assert.equal(reads,1);assert.equal(result.length,1);assert.equal(result[0].type,'image/png');assert.match(result[0].name,/\.png$/);
});
