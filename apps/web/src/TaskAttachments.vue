<script setup lang="ts">
import {ref,onMounted,onUnmounted} from 'vue';
import {attachment} from './api';
const props=defineProps<{files:{id:string;name:string;mime:string}[]}>();
const emit=defineEmits<{open:[id:string]}>();
const pictures=ref<Record<string,string>>({}),failed=ref(false);let disposed=false;
onMounted(async()=>{await Promise.all(props.files.filter(f=>f.mime.startsWith('image/')).map(async file=>{try{const url=await attachment(file.id);if(disposed)URL.revokeObjectURL(url);else pictures.value[file.id]=url;}catch{if(!disposed)failed.value=true;}}));});
onUnmounted(()=>{disposed=true;Object.values(pictures.value).forEach(url=>URL.revokeObjectURL(url));});
</script>
<template>
 <p v-if="!files.length" class="muted">无附件</p>
 <div class="task-attachments"><button v-for="file in files" :key="file.id" class="outline" @click="emit('open',file.id)"><img v-if="pictures[file.id]" :src="pictures[file.id]" :alt="file.name" loading="lazy"><span>{{file.name}}</span><small v-if="pictures[file.id]">点击查看原图</small></button></div>
 <p v-if="failed" class="muted">部分预览加载失败，可点击附件重新查看。</p>
</template>
<style scoped>
.task-attachments{display:flex;flex-wrap:wrap;gap:12px}.task-attachments button{width:160px;max-width:100%;padding:8px;display:flex;flex-direction:column;gap:5px;text-align:left;overflow-wrap:anywhere}.task-attachments img{width:100%;height:140px;object-fit:contain;background:#f3f6f4}.task-attachments span{max-width:100%;font-size:14px}.task-attachments small{font-weight:400;font-size:12px}
</style>
