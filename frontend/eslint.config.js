import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import prettier from 'eslint-plugin-prettier'
import prettierConfig from 'eslint-config-prettier'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // Lo generado no se linta: lo escriben sus herramientas desde el contrato de la API
  // (`npm run api:tipos`; cambio `contratos-en-las-fronteras`, D9).
  globalIgnores(['dist', 'src/api/generado']),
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
      // Hasta el 2026-11-03 el patrón era `'^[A-Z_]'`: callaba todo import sin
      // uso cuyo nombre empezara por mayúscula —o sea, todo componente— y
      // escondía ocho en TypeScript. Hoy solo se perdona lo marcado con guion
      // bajo («esto espera, no sobra»).
      'no-unused-vars': ['error', { varsIgnorePattern: '^_' }],
      'prettier/prettier': 'warn',
    },
  },
  // La única excepción que sí tiene motivo: ESLint 9 no sigue el JSX de
  // `src/main.jsx` (`<StrictMode>`, `<App />`) y daría por sin uso los dos
  // únicos imports que el archivo existe para hacer. No hay un plugin de
  // React que lo resuelva en este proyecto. Se queda en ese archivo y no en
  // todo el bloque JS, para que ningún otro lo herede.
  {
    files: ['src/main.jsx'],
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]' }],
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
  // `prettier/prettier` NO se activa aquí a propósito: el formato lo exige el
  // CI con `prettier --check` (desde el 2026-11-03, sobre todo el cliente),
  // y repetirlo como aviso de ESLint solo duplicaría la salida.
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
      // Mismo `varsIgnorePattern` que el bloque JS. El proyecto marca con
      // guion bajo lo latente —lo que espera a una función futura y no se
      // borra para contentar al linter—; todo lo demás sin uso, incluido un
      // componente importado, es un error. Sin la excepción de las
      // mayúsculas desde el 2026-11-03.
      '@typescript-eslint/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_', argsIgnorePattern: '^_' },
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
  // Las llamadas a la API viven en `src/api/` (cambio `contratos-en-las-fronteras`, D10).
  // Una página, un componente, un almacén o un hook llaman a una función de su módulo de
  // dominio (`sesiones.ts`, `admin/usuarios.ts`…), que usa el cliente y devuelve datos con los
  // tipos del contrato; no escriben rutas ni importan el `apiClient`. De `api/client` solo se
  // importan las dos funciones de sesión: `atenderErrorDeSesion` (el `fetch` del stream del
  // chat no pasa por axios y necesita el mismo trato de un 401 o de un 403 de consentimiento)
  // y `setOnSessionExpired` (la pone `App`). Las pruebas quedan fuera: importan el cliente
  // para simularlo.
  //
  // `src/api/__pruebas__/capa-de-api.test.ts` vigila lo mismo sin depender de este archivo.
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/api/**',
      'src/**/__pruebas__/**',
      'src/**/*.{test,spec}.{ts,tsx}',
      'src/test/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/api/client'],
              allowImportNames: ['atenderErrorDeSesion', 'setOnSessionExpired'],
              message:
                'Las llamadas a la API van por los módulos de `src/api/` (sesiones, cuenta, admin/usuarios…): importa la función de tu dominio, no el `apiClient`.',
            },
          ],
        },
      ],
    },
  },
])

// ─────────────────────────────────────────────────────────────────────
// Accesibilidad: medido el 2026-09-17, NO activado. Y el porqué.
//
// `eslint-plugin-jsx-a11y` se instaló, se midió sobre `src/**/*.tsx` con
// las 39 reglas en `warn`, y se desinstaló. El criterio de activarlo o no
// —por encima de 60 avisos, no entra— se fijó ANTES de ver el número,
// justo para no racionalizarlo después. Salieron 194:
//
//     63  label-has-for                  (regla obsoleta en el propio plugin)
//     45  prefer-tag-over-role           (estilo: <button> en vez de role)
//     43  control-has-associated-label
//     14  no-onchange                    (regla obsoleta)
//      6  click-events-have-key-events
//      6  no-noninteractive-element-interactions
//      5  no-static-element-interactions
//      4  label-has-associated-control
//      1  interactive-supports-focus
//      1  no-noninteractive-tabindex
//      1  no-noninteractive-element-to-interactive-role
//      1  alt-text
//
// Dos lecturas que el total esconde: 104 de los 194 son del panel de
// administración, que no es pantalla de estudiante; y las dos reglas más
// ruidosas suman 108 entre las dos, una obsoleta y otra de estilo.
//
// Lo que de verdad importaba ya se arregló a mano en esta misma tanda
// —etiquetas atadas a sus campos, diálogos con foco, regiones con nombre,
// anillo de foco global— y se comprueba con `axe-core` sobre las siete
// pantallas del estudiante más las ocho públicas, que es una medida de lo
// que ocurre en el navegador y no de cómo está escrito el código.
//
// Para activarlo haría falta: desactivar las dos reglas obsoletas, decidir
// si `prefer-tag-over-role` se adopta como estilo de la casa, y bajar los
// ~50 restantes por zonas. Es trabajo propio, no un arreglo de paso.
// ─────────────────────────────────────────────────────────────────────
