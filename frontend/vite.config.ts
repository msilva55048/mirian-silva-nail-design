import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {validatePublicEnvironment} from './build/publicEnvironment.ts'

// https://vite.dev/config/
export default defineConfig(({command, mode}) => {
  if (command === 'build') validatePublicEnvironment(loadEnv(mode, process.cwd(), ''));
  const root = dirname(fileURLToPath(import.meta.url));
  // Porta de teste: aberta à rede de casa, com a função da IA atrás do mesmo endereço.
  const door = command === 'serve' && mode === 'porta';
  return {...(door ? {server: {host: true, port: 5173, strictPort: true, proxy: {'/mirian-ai-local': {target: 'http://127.0.0.1:8000', changeOrigin: true, rewrite: () => '/'}}}} : {}), plugins: [react()], build: {rollupOptions: {input: {main: resolve(root, 'index.html'), readonly: resolve(root, 'mirian-ai-readonly.html')}}}};
})
