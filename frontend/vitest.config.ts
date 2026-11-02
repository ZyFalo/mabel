/// <reference types="vitest" />
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// La misma versión que pone `vite.config.js` al compilar, de `package.json`:
// las pruebas leen `__APP_VERSION__` como el build.
const { version: VERSION_DE_LA_APP } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as { version: string }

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
  define: {
    __APP_VERSION__: JSON.stringify(VERSION_DE_LA_APP),
  },
  test: {
    environment: 'jsdom',
    globals: true,
    // 20 s, contra los 5 s por defecto. Lo que fallaba el 2026-09-19 no
    // era ninguna afirmación: era el reloj. Las nueve pruebas de
    // accesibilidad tardan de 1,6 a 2,7 s cada una en condiciones
    // normales —axe recorre el árbol entero de la pantalla— y la suite
    // levanta dieciséis entornos jsdom en paralelo, así que ES SU PROPIA
    // FUENTE DE CARGA: medido, el entorno pasa de 1,8 s con una prueba
    // suelta a 106 s con la suite completa. Con el límite en 5 s, todas
    // estaban a un factor de dos de caer en cuanto la máquina se cargara.
    //
    // Subirlo no tapa nada: estas pruebas afirman accesibilidad, no
    // velocidad, y un fallo por tiempo no dice nada sobre accesibilidad.
    // Lo único que hacía era gastar confianza en la suite. Si alguna vez
    // una prueba tarda de verdad 20 s, eso sí merecerá mirarse.
    testTimeout: 20000,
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
