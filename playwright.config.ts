import {defineConfig} from '@playwright/test';
import {webOrigin} from './tests/e2e/fixtures';
const port=new URL(webOrigin).port;
export default defineConfig({testDir:'tests/e2e',timeout:30_000,workers:1,use:{baseURL:webOrigin,headless:true,serviceWorkers:'block'},reporter:[['list']],webServer:{command:`pnpm exec vite preview --host 127.0.0.1 --port ${port}`,url:webOrigin,reuseExistingServer:true}});
