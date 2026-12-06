<script setup lang="ts">
import {ref,watch,onMounted,onUnmounted} from 'vue';
import {imageDoubleTap,imageSwipe,galleryIndex} from './image-gestures';
import {attachmentBlob} from './api';
const props=defineProps<{src:string;mime:string;files:{id:string;name:string;mime:string}[];initialId:string}>();
const index=ref(Math.max(0,props.files.findIndex(file=>file.id===props.initialId))),currentSrc=ref(props.src),loading=ref(false);
const zoomed=ref(false);function viewportChanged(){zoomed.value=(window.visualViewport?.scale??1)>1.05;}
const cache=new Map<number,string>([[index.value,props.src]]),owned=new Set<string>();let disposed=false,request=0;
async function load(){const version=++request;failed.value=false;if(cache.has(index.value)){currentSrc.value=cache.get(index.value)!;loading.value=false;return;}currentSrc.value='';loading.value=true;const target=index.value;try{const blob=await attachmentBlob(props.files[target].id);const url=URL.createObjectURL(blob);if(disposed){URL.revokeObjectURL(url);return;}owned.add(url);cache.set(target,url);if(version===request)currentSrc.value=url;}catch{if(!disposed&&version===request)failed.value=true;}finally{if(!disposed&&version===request)loading.value=false;}}
function move(step:number){const target=galleryIndex(index.value,step,props.files.length);if(target!==index.value){taps.cancel();swipe.cancel();index.value=target;}}
watch(index,()=>{void load();});
const emit=defineEmits<{close:[]}>(),failed=ref(false),viewer=ref<HTMLElement>();
const taps=imageDoubleTap(),swipe=imageSwipe();let previous:HTMLElement|null=null;
function keydown(event:KeyboardEvent){if(props.mime.startsWith('image/')&&['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();move(event.key==='ArrowLeft'?-1:1);return;}if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();emit('close');}}
function touchstart(event:TouchEvent){taps.start(event.touches,Date.now());swipe.start(event.touches,Date.now());}
function touchend(event:TouchEvent){const step=swipe.end(event.changedTouches,Date.now());if(step){taps.cancel();if((window.visualViewport?.scale??1)<=1.05){event.preventDefault();move(step);}return;}if(taps.end(event.changedTouches,Date.now())){event.preventDefault();emit('close');}}
onMounted(()=>{viewportChanged();window.visualViewport?.addEventListener('resize',viewportChanged);previous=document.activeElement as HTMLElement|null;viewer.value?.focus({preventScroll:true});window.addEventListener('keydown',keydown,true);});
onUnmounted(()=>{window.visualViewport?.removeEventListener('resize',viewportChanged);disposed=true;request++;owned.forEach(url=>URL.revokeObjectURL(url));window.removeEventListener('keydown',keydown,true);previous?.focus({preventScroll:true});});
</script>
<template>
 <div ref="viewer" class="attachment-viewer no-print" role="dialog" aria-modal="true" aria-label="附件预览" tabindex="-1">
  <button class="image-close" aria-label="关闭图片预览" title="关闭" @click="emit('close')">×</button>
  <template v-if="mime.startsWith('image/')"><img v-if="!failed&&!loading" :src="currentSrc" alt="任务附件原图，双击关闭" draggable="false" :style="{touchAction:zoomed?'manipulation':'pan-y pinch-zoom'}" @error="failed=true" @dblclick.prevent="emit('close')" @touchstart="touchstart" @touchcancel="taps.cancel();swipe.cancel()" @touchend="touchend"><p v-else-if="loading" role="status">图片加载中…</p><p v-else role="alert">图片加载失败<button class="retry-image" @click="load">重试</button></p><template v-if="files.length>1"><button class="image-nav previous" aria-label="上一张图片" :disabled="index===0" @click="move(-1)">‹</button><button class="image-nav next" aria-label="下一张图片" :disabled="index===files.length-1" @click="move(1)">›</button><span class="image-counter" aria-live="polite">{{index+1}} / {{files.length}}</span></template></template>
  <iframe v-else :src="src" title="附件内容"></iframe>
 </div>
</template>
<style scoped>
.attachment-viewer{position:fixed;inset:0;z-index:50;background:#080b0f;display:flex;align-items:center;justify-content:center;overflow:hidden;outline:none}.attachment-viewer>img{display:block;width:100%;height:100%;object-fit:contain;touch-action:pan-y pinch-zoom;user-select:none;-webkit-user-select:none}.image-close{position:absolute;top:calc(8px + env(safe-area-inset-top));right:calc(8px + env(safe-area-inset-right));z-index:2;background:transparent!important;color:#fff;width:48px;height:48px;padding:0;border:0;border-radius:0;font-size:40px;font-weight:300;line-height:48px;text-shadow:0 1px 5px #000;box-shadow:none}.attachment-viewer>iframe{width:100%;height:100%;border:0;background:white}.attachment-viewer>p{color:white;padding:24px;text-align:center}
.image-nav{position:absolute;top:50%;transform:translateY(-50%);width:44px;height:56px;padding:0;background:transparent;color:white;font-size:44px;font-weight:300;line-height:56px;text-shadow:0 1px 5px black;z-index:1}.image-nav:active:not(:disabled){transform:translateY(-50%) scale(.98)}.image-nav:disabled{opacity:.2;cursor:default}.image-nav.previous{left:0}.image-nav.next{right:0}.image-counter{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);color:white;background:#0008;border-radius:16px;padding:4px 12px;font-size:14px;pointer-events:none}.retry-image{display:block;margin:12px auto;color:white;background:#ffffff20}
</style>
