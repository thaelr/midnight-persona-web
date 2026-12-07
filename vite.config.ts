import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';

export default defineConfig({
 build:{
  target:'es2022',
  rollupOptions:{
   input:['index.html','about.html','about/ru.html','about/ar.html']
    .map(file=>fileURLToPath(new URL(file,import.meta.url))),
  },
 },
 server:{allowedHosts:['.trycloudflare.com'],host:'127.0.0.1',port:5173,strictPort:true},
});
