import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import prettier from 'eslint-plugin-prettier'
import prettierConfig from 'eslint-config-prettier'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      prettierConfig,
    ],
    plugins: { prettier },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
      'prettier/prettier': 'warn',
    },
  },
  // TypeScript. Hasta el 2026-09-14 este archivo solo declaraba
  // `**/*.{js,jsx}`, así que `npx eslint .` revisaba TRES archivos —los dos
  // de configuración y `src/main.jsx`— y dejaba fuera los 128 `.ts`/`.tsx`
  // de la SPA, que son el proyecto entero. Lo que validaba el tipado todo
  // este tiempo era `tsc --noEmit`; las reglas de hooks no las miraba nadie,
  // y ahí viven defectos que `tsc` no puede ver: dependencias mal declaradas,
  // `setState` dentro de efectos, refs leídas durante el render.
  //
  // `prettier/prettier` NO se activa aquí a propósito: ocho archivos del
  // panel están formateados a 80 columnas cuando `.prettierrc` dice 100, y
  // encenderlo llenaría la salida de ruido preexistente que taparía los
  // avisos reales. El formato se sigue comprobando con `prettier --check`.
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      ...tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
      prettierConfig,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // Mismo `varsIgnorePattern` que el bloque JS, por coherencia y porque
      // el proyecto ya lo usa a propósito: `Settings.tsx` conserva latentes
      // `_ttsVoice`, `_chatMode` y `AccesibilidadSection` a la espera del
      // avatar 2D con voz. Borrarlos para contentar al linter perdería
      // trabajo hecho; el guion bajo es la marca de «esto espera, no sobra».
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' },
      ],
      // DEUDA CONOCIDA, no exención. Al activar el linter sobre TypeScript
      // (2026-09-14) quedaron 13 casos, de dos familias:
      //
      //   · Siete modales que restablecen su estado al abrirse
      //     (`useEffect(() => { if (open) setX('') }, [open, id])`). El
      //     arreglo idiomático es remontarlos con `key` o renderizarlos
      //     condicionalmente desde quien los llama, lo que obliga a tocar
      //     modales que deshabilitan y eliminan cuentas.
      //   · Seis sincronizaciones con algo externo —un reloj, el tamaño
      //     medido de un contenedor de Recharts, una petición en curso—
      //     donde el `setState` es el mecanismo de sincronización.
      //
      // Se deja en `warn` para que el linter sea utilizable hoy (`eslint`
      // sale con 0) SIN esconder la deuda: los 13 siguen apareciendo en
      // cada ejecución. Bajarlos de uno en uno, verificando en el
      // navegador, es trabajo propio y no un arreglo de paso.
      'react-hooks/set-state-in-effect': 'warn',
    },
  },
])
