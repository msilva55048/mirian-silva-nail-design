import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {validatePublicEnvironment} from './build/publicEnvironment.ts'

// https://vite.dev/config/
export default defineConfig(({command, mode}) => {
  if (command === 'build') validatePublicEnvironment(loadEnv(mode, process.cwd(), ''));
  const root = dirname(fileURLToPath(import.meta.url));
  return {plugins: [react()], build: {rollupOptions: {input: {main: resolve(root, 'index.html'), readonly: resolve(root, 'mirian-ai-readonly.html')}}}};
})
