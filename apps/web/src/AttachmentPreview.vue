<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue';
import {imageDoubleTap} from './image-gestures';
defineProps<{src:string;mime:string}>();
const emit=defineEmits<{close:[]}>(),failed=ref(false),viewer=ref<HTMLElement>();
const taps=imageDoubleTap();let previous:HTMLElement|null=null;
function keydown(event:KeyboardEvent){if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();emit('close');}}
function touchend(event:TouchEvent){if(taps.end(event.changedTouches,Date.now())){event.preventDefault();emit('close');}}
onMounted(()=>{previous=document.activeElement as HTMLElement|null;viewer.value?.focus({preventScroll:true});window.addEventListener('keydown',keydown,true);});
onUnmounted(()=>{window.removeEventListener('keydown',keydown,true);previous?.focus({preventScroll:true});});
</script>
<template>
 <div ref="viewer" class="attachment-viewer no-print" role="dialog" aria-modal="true" aria-label="附件预览" tabindex="-1">
  <button class="image-close" aria-label="关闭图片预览" title="关闭" @click="emit('close')">×</button>
  <template v-if="mime.startsWith('image/')"><img v-if="!failed" :src="src" alt="任务附件原图，双击关闭" draggable="false" @error="failed=true" @dblclick.prevent="emit('close')" @touchstart="taps.start($event.touches,Date.now())" @touchcancel="taps.cancel()" @touchend="touchend"><p v-else role="alert">图片加载失败，请关闭后重新打开。</p></template>
  <iframe v-else :src="src" title="附件内容"></iframe>
 </div>
</template>
<style scoped>
.attachment-viewer{position:fixed;inset:0;z-index:50;background:#080b0f;display:flex;align-items:center;justify-content:center;overflow:hidden;outline:none}.attachment-viewer>img{display:block;width:100%;height:100%;object-fit:contain;touch-action:manipulation;user-select:none;-webkit-user-select:none}.image-close{position:absolute;top:calc(8px + env(safe-area-inset-top));right:calc(8px + env(safe-area-inset-right));z-index:2;background:transparent!important;color:#fff;width:48px;height:48px;padding:0;border:0;border-radius:0;font-size:40px;font-weight:300;line-height:48px;text-shadow:0 1px 5px #000;box-shadow:none}.attachment-viewer>iframe{width:100%;height:100%;border:0;background:white}.attachment-viewer>p{color:white;padding:24px;text-align:center}
</style>
