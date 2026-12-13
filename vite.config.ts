import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vite';
import {appEntries, publicHomePages} from './scripts/home-pages';

const pages = new URL('./pages/',import.meta.url);

export default defineConfig({
 root:fileURLToPath(pages),
 publicDir:'../public',
 envDir:'..',
 resolve:{alias:{'/src':fileURLToPath(new URL('./src',import.meta.url))}},
 plugins:[publicHomePages(fileURLToPath(pages))],
 build:{
  outDir:'../dist',
  emptyOutDir:true,
  target:'es2022',
  rollupOptions:{
   input:[...appEntries,'about.html','about/ru.html','about/ar.html']
    .map(file=>fileURLToPath(new URL(file,pages))),
  },
 },
 server:{allowedHosts:['.trycloudflare.com'],host:'127.0.0.1',port:5173,strictPort:true},
});
