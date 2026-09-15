/// <reference types="vitest" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Configuración de las pruebas, deliberadamente SEPARADA de
 * `vite.config.js`.
 *
 * Por qué no va ahí: ese archivo es el que construye lo que se
 * despliega. Meterle la sección `test` obligaría a cargar el plugin de
 * PWA y el de Tailwind en cada ejecución de pruebas —lentas y con
 * efectos secundarios— y, sobre todo, cualquier error al tocarlo dejaría
 * sin build a producción. Aquí solo está lo que las pruebas necesitan.
 */
export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    // `css: true` hace que Vite procese los `import './x.css'` en lugar
    // de ignorarlos. Es imprescindible aquí: buena parte de lo que estas
    // pruebas comprueban —contraste, tamaños, tokens— vive en CSS, y sin
    // esto `getComputedStyle` devolvería valores vacíos.
    css: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'html'],
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/test/**', 'src/main.jsx'],
    },
  },
})
