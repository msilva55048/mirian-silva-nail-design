import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import {validatePublicEnvironment} from './build/publicEnvironment.ts'

// https://vite.dev/config/
export default defineConfig(({command, mode}) => {
  if (command === 'build') validatePublicEnvironment(loadEnv(mode, process.cwd(), ''));
  return {plugins: [react()]};
})
