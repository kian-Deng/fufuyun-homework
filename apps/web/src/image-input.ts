export const IMAGE_TYPES=['image/png','image/jpeg','image/webp'];
export function validateImages(files:File[],existingCount:number){
 if(existingCount+files.length>5)throw new Error('最多添加5个附件，请先移除一些附件');
 if(files.some(file=>file.size>8*1024*1024))throw new Error('每张图片不能超过8MB');
 if(files.some(file=>!IMAGE_TYPES.includes(file.type)&&!(file.type===''&&/\.(png|jpe?g|webp)$/i.test(file.name))))throw new Error('图片仅支持 JPG、PNG、WEBP 格式');
 return files;
}
export function pastedImages(data:DataTransfer|null):File[]{
 if(!data)return [];
 const files=Array.from(data.files).filter(file=>file.type.startsWith('image/'));
 return files.length?files:Array.from(data.items).filter(item=>item.kind==='file'&&item.type.startsWith('image/')).map(item=>item.getAsFile()).filter((file):file is File=>file!==null);
}
export async function readClipboardImages(clipboard:Pick<Clipboard,'read'>|undefined):Promise<File[]>{
 if(!clipboard?.read)throw new Error('当前浏览器不支持读取图片，请在输入框长按粘贴，或点击“添加截图”');
 const items=await clipboard.read(),files:File[]=[];
 for(const item of items){const type=item.types.find(type=>IMAGE_TYPES.includes(type));if(!type)continue;const blob=await item.getType(type);files.push(new File([blob],'粘贴图片-'+(files.length+1)+'.'+(type==='image/jpeg'?'jpg':type.split('/')[1]),{type}));}
 if(!files.length)throw new Error('剪贴板没有可用图片，请先复制图片，或点击“添加截图”');
 return files;
}
