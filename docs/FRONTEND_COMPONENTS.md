# Catálogo de Componentes Frontend — Mabel IA

> **Estado**: la última revisión de conjunto es del 2026-05-24 (commit `899bd44`). Desde entonces cada cambio ha actualizado sus secciones, la última el 2026-09-27 (`limpieza-previa`, grupo 7: código muerto retirado). Si una sección no dice su fecha, contrástala con el código.
> **Fuente de verdad**: este archivo + `frontend/src/components/*` + `frontend/src/hooks/*`
> **Para qué interfaz usa qué componente**: ver `docs/INTERFACES_MVP.md`.

Este documento describe **todos** los componentes React del frontend de Mabel IA — qué hacen, qué props aceptan, qué stores/hooks consumen y, cuando aplica, qué decisiones no-evidentes se preservan. Está dirigido a una IA externa que solo consume documentación: no se asume acceso al código.

## Convenciones

- **Stack**: TSX + TypeScript estricto, React 19, Vite 7, React Router 7, Zustand 5, TailwindCSS v4, Axios, lucide-react para iconografía, Recharts para charts admin.
- **Estilo**: una mezcla de Tailwind atómicas + estilos inline con design tokens `var(--mabel-600)`, `var(--ink-900)`, `var(--success-600)`, etc. La paleta vive en CSS globals (no hay un archivo `tokens.ts`).
- **Contraste del texto del estudiante (Q-5, 2026-09-26)**: ningún `color` del código del estudiante usa un token por debajo de 4,5:1 sobre blanco o sobre papel. El texto secundario va en `--ink-500` y los estados en `--warn-700` / `--success-700`; `--ink-400`, `--warn-600` y `--success-600` quedan para iconos (que piden 3:1), separadores y controles deshabilitados. Se corrigieron 27 usos (el check-in, la fuerza de la contraseña, el contacto tras rechazar el consentimiento, el contexto del check-in, la búsqueda de sesiones, Ajustes, la exportación de datos, la despedida…), los focos «Familiar» y «Salud» de `constants/checkin.ts` —el contexto del check-in los pinta como texto— y el aviso sin conexión, texto blanco que pasa de `--warn-600` (3,2:1) a `--warn-700` (5,0:1). `src/test/tokens-de-color.test.ts` mide los **usos**, no solo los valores: recorre el código del estudiante y falla ante un `color` bajo el umbral fuera de su lista de excepciones, cada una con tipo, motivo y número de apariciones; `e2e/contraste-del-estudiante.spec.ts` lo mide con axe en Chromium. Desde la validación del 2026-09-26 (D2) el detector lee la **expresión** y no la línea: ve un color partido en varias líneas —como prettier parte un ternario largo, con el operador al principio de la línea siguiente, o una condición larga o un color de respaldo, con `&&`, `||` o `??` al final de la que acaba (segunda validación, C2/P2)—, con el valor en la línea siguiente a `color:`, o guardado en la clave `text` de los tonos de `utils/mabelStatus.ts`; un comentario dentro de la expresión no la corta, y ya no toma por color el atributo que va detrás en la misma línea (`fill=`).
- **Estado local**: `useState` / `useRef`. **Estado global**: 5 Zustand stores (sin persistencia salvo `mabel_token` / `mabel_user` / `mabel_sidebar_open` / `mabel_voice_muted` / `mabel_barge_in` / `mabel_draft` en `localStorage`; este último guarda `{cuenta, texto}` y solo vuelve a su cuenta, ver `utils/sesionEnElDispositivo.ts`).
- **Side effects**: hooks personalizados encapsulan polling, recording, TTS y atajos; no llamar `useEffect` directo en páginas si existe un hook que ya lo hace.
- **Accesibilidad**: ARIA `role`, `aria-label`, `aria-expanded`, navegación por teclado (Esc, ↑↓ Enter, Tab) y `aria-live="polite"` para regiones que cambian en tiempo real son obligatorios — varios componentes documentan el fix de a11y del audit 2026-05-24.
- **Idioma**: todo string visible está en español (es-CO). Los identificadores mezclan los dos idiomas, y esa es la convención (decisión del PO del 2026-09-22; `CLAUDE.md`, «Language»). Los módulos antiguos y los nombres que mira el framework van en inglés (`useChatStore`, `formatRole`), y el código de dominio escrito desde mediados de 2026, en español (`useDialogoModal`, `atenderErrorDeSesion`, `conRecargaSiFaltaElTrozo`). Se sigue el idioma del módulo, no se mezclan dentro de una función y no se renombra lo existente solo por cambiar de idioma.
- **Iconografía**: `lucide-react`. Tamaño habitual 14–18 px, `strokeWidth` por defecto.

## Inventario por categoría

### Layout (`components/layout/`)

#### `StudentSidebarV3.tsx` y `barraLateral/` (2026-11-03, cambio `archivos-grandes`, A-7)
La barra lateral del estudiante tenía 1 138 líneas; hoy `StudentSidebarV3.tsx` (unas 480) lleva el estado —la lista de conversaciones, el renombrado en la propia fila, el borrado, la búsqueda— y compone lo que se sacó a `components/layout/barraLateral/`, con el código movido tal cual: `ListaDeSesiones.tsx` (la lista agrupada por fecha, con el aviso de historial desactivado, el esqueleto y el vacío), `SessionRow.tsx` (una fila y su menú), `PieDeLaBarra.tsx` (la píldora del perfil), `SidebarItem.tsx`, `Label.tsx`, `Avatar.tsx`, `ayudas.ts` (agrupar por fecha, nombres por defecto, iniciales) y `constantes.ts` (los anchos y la duración del pliegue). Los repintados que vigila `layout/__pruebas__/barra-lateral-sin-repintados.test.tsx` no cambian: cada pieza recibe las mismas props que antes tenía a su alcance.

#### `StudentLayout.tsx`
Layout maestro del estudiante: sidebar fija/colapsable a la izquierda (220 px expand / 60 px collapse, drawer 272 px en mobile), `<Outlet />` en el centro y dos modales globales (`SosPanel`, `Settings`) anclados al layout.

Provee vía `<Outlet context={{ openCrisis, openSettings }} />` el tipo `StudentOutletContext`:

```ts
interface StudentOutletContext {
  openCrisis: () => void
  openSettings: (tab?: TabId) => void
}
```

Comportamiento no-evidente:
- **Vocabulario** (P05, 2026-10-17): el estudiante tiene **conversaciones**, no sesiones. Todo lo que ve dice «conversación» («Nueva conversación», «Buscar conversaciones», «Finalizar conversación», «Resumen de la conversación», «Conversación de las 07:44 p. m.»…); «sesión» queda para la cuenta («Iniciar sesión», «Cerrar sesión», «Sesión expirada») y para el código, donde `session` sigue siendo el nombre del dato. El panel no cambia. Lo vigila `src/test/vocabulario-del-estudiante.test.ts`, que lee con el compilador de TypeScript los textos del código del estudiante (no los comentarios); su única excepción es el nombre accesible del chip de estado en el Resumen del panel, que lee el personal (`LlmStatusChip` sin `paraElEstudiante`).
- **Lazy session**: el botón «Nueva conversación» del sidebar **no crea sesión en backend** — solo navega a `/home`. La sesión nace al primer submit (Chat) o al check-in.
- **Sidebar state** persistido en `localStorage` (`mabel_sidebar_open`) — el render inicial lee sync para no flickear collapse→open al recargar.
- **Mobile drawer**: backdrop oscuro, drawer translateX, atajo `Cmd+B` toggle vía `useKeyboardShortcuts`. Cerrado es `inert` (2026-09-15): no desaparece, se desplaza fuera de pantalla, y con solo `aria-hidden` el foco del teclado seguía entrando — medido en Home a 375 px, 39 de 40 pulsaciones de Tab caían en el cajón cerrado, entre más de 500 elementos enfocables. Prueba: `e2e/foco-cajon.spec.ts`.
- **Hamburger flotante** solo aparece en mobile (`< 768 px`) cuando el drawer está cerrado.
- `SosPanel` y `Settings` viven aquí (no en cada page) para que la página debajo no se desmonte cuando el modal se abre.

#### `StudentSidebarV3.tsx`
Sidebar real. Soporta variante desktop (toggle expand/collapse animado 280 ms) y `mobileDrawer={true}` (siempre 268 px, sin toggle, `translateX`).

```ts
interface StudentSidebarV3Props {
  open: boolean
  onToggle: () => void
  onNewChat?: () => void
  onOpenSettings?: (tab?: TabId) => void
  onOpenCrisis?: () => void
  mobileDrawer?: boolean
}
```

Estructura: brand row (`EscudoDeLaInstitucion` 32 + «Mabel» y «<sigla> · Bienestar», que sale de `INSTITUCION`), CTA "Nueva sesion", `SidebarItem` (Buscar, Conversaciones), lista de sesiones agrupada por `groupByDate` (Hoy, Ayer, Esta semana, Hace 30 dias, Anteriores), profile pill con `UserMenu` flotante hacia arriba, y un toggle flotante circular `right: -12px`.

`SessionRow` (componente local): renderiza cada sesión con título derivado de `topic_hint || \`Sesión {hora}\`` — desde 2026-09-14 `topic_hint` lo escribe Mabel tras el primer intercambio (`chat_service._maybe_title_session`), así que la mayoría de conversaciones nuevas muestran su tema en lugar de la hora; las anteriores a esa fecha y las de quien tiene `save_history=false` siguen con la hora, que es el comportamiento correcto, menú 3-puntos con dos acciones aprobadas por el agente ético — **"Quitar de mi barra lateral"** (`PATCH /sessions/:id/hide`, soft hide) y **"Eliminar definitivamente"** (lanza `ConfirmDeleteSessionModal`). Desde el 2026-10-17 (DEF-21) el menú se abre **en el flujo**, bajo su fila, y las de debajo bajan: flotaba encima de las vecinas y las dejaba tapadas a medias (axe `target-size`, serio). Prueba: `components/layout/__pruebas__/menu-de-conversacion.test.tsx`.

Consume `useChatStore` (`sessions`, `loadSessions`, `isLoadingSessions`, `saveHistoryEnabled`, `renameSession`) con `useShallow` y no el almacén entero (E-5, cambio `rendimiento`, 2026-11-02): la barra está montada durante toda la conversación, y con el almacén entero cada token de la respuesta (`streamingText`) la repintaba, 300 veces por 300 tokens; ahora, ninguna. Un campo nuevo que la barra pinte tiene que entrar en ese selector. Pruebas: `components/layout/__pruebas__/barra-lateral-sin-repintados.test.tsx` (cuenta los commits con `React.Profiler`, y comprueba que cada campo que sí toma sigue repintándola). También consume `usePreferencesStore`, `useAuthStore`, `useToastStore`. Carga sesiones al mount.

Cuando `historyEnabled === false` muestra estado "Historial desactivado" con CTA hacia `openSettings`.

#### `UserMenu.tsx`
Popover anclado encima del profile pill del sidebar. Cierra con Esc, click fuera o selección.

```ts
interface UserMenuProps {
  open: boolean
  onClose: () => void
  anchorRef: React.RefObject<HTMLElement | null>
  onOpenSettings?: (tab?: TabId) => void
}
```

Lista hardcoded `ENTRIES`: Configuración (default tab, atajo `⌘,`), Perfil (`account`), Privacidad (`privacy`), Ayuda y soporte (disabled), divider, Cerrar sesión (color `mabel-700`). Consume `useAuthStore`. **Prop drilling intencional** de `onOpenSettings` porque el sidebar es hermano del `<Outlet />` y `useOutletContext` no llega aquí.

### Chat (`components/chat/`)

#### Las piezas de `pages/Chat.tsx` (2026-11-03, cambio `archivos-grandes`, A-7)
`Chat.tsx` bajó de 1 541 a unas 960 líneas sacando lo que tenía frontera clara, con el código movido tal cual: `HiloDelChat.tsx` (el hilo: esqueleto, espera de la primera respuesta, saludo vacío, turnos con sus acciones, respuesta en curso, aviso de turno sin respuesta e «Ir al final»), `PieDelChat.tsx` (aviso de sin historial, cuadro de escribir o tarjeta de conversación terminada, aviso legal), `PanelDeMabel.tsx` (la figura y el estado, solo en escritorio) y `AssistantAvatar.tsx`. El estado y los manejadores siguen en la página, que se los pasa por props; `utils/mensajesDelHilo.ts` guarda `formatTime`, `estaGuardado` y `loadReportedIds`. Tres hooks de `hooks/` salen también: `useSeguimientoDelHilo` (el hilo sigue a Mabel sin secuestrar al estudiante), `useCopiarMensaje` y `useFinalizarYRenombrar`, que comparte con el modo voz. Lo que queda en la página es la orquestación del turno: abrir la conversación (saludo, mensaje pendiente, borrador), enviar, reintentar y la voz.

#### `Composer.tsx`

> **Rediseño D-25 (2026-09-07)**: la fila inferior usa clases de `Composer.css` (`.composer-row/-group/-pill/-send`, `flex-wrap`, `:focus-visible` con `--ring-mabel`, solo iconos bajo 640 px). Props nuevas: `liveTranscript` (texto interino del dictado Web Speech, se muestra encima de la fila mientras `isRecording`) y `micUnsupported` (mic deshabilitado con `title` explicativo si el navegador no soporta `SpeechRecognition`). El toggle «Ocultar Mabel» solo se ofrece si `onAvatarToggle` llega (Chat lo pasa solo en escritorio). Grabando: `--danger-700` + borde `--danger-600` pulsante.

Caja de input principal del chat. Card blanca, border-ink-200 (focused mabel-300 + ring-mabel), radius 20.

```ts
interface ComposerProps {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  disabled?: boolean
  isRecording?: boolean
  onMicToggle?: () => Promise<void> | void
  isProcessingAudio?: boolean
  ttsEnabled?: boolean
  isMuted?: boolean
  onMuteToggle?: () => void
  placeholder?: string
  maxLength?: number      // default 2000
  showHint?: boolean
  autoFocus?: boolean
}
```

Detalles preservados verbatim:
- **Mic ASR pulsante** con `2px solid #DC2626` + `animate-pulse` mientras `isRecording`.
- **Mute TTS** solo si `ttsEnabled && onMuteToggle`.
- **Enter envía, Shift+Enter nueva línea**.
- Auto-grow del textarea hasta `MAX_TEXTAREA_HEIGHT = 200`.
- Char-counter inline solo cuando `value.length > maxLength - 100`.
- El modo compacto (`compact`: una sola fila con el textarea y el botón de enviar) **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-03): ningún llamador lo pasaba, ni el chat ni el inicio.

#### `AvisoDeTurno.tsx` (+ `AvisoDeTurno.css`, 2026-10-18)

El aviso de un turno que se quedó sin respuesta, **dentro de la conversación** (P01 de `pulido-del-estudiante`). Si «Reintentar» falla por otra cosa —un 429, un 409—, el aviso vuelve con su «Reintentar» y su recordatorio del SOS, y un toast en español dice qué pasó (2026-11-01; antes se quedaba sin aviso ni salida). El botón se va con el aviso: quien lo monta lleva el foco antes a un sitio estable, el final de la conversación en el chat y sus turnos en el modo voz, porque el cuadro y «Hablar» están deshabilitados mientras se espera. Sin la pantalla montada, avisa un toast global (`useConversacionEnPantalla`). Antes era un aviso rojo que se iba solo en cuatro segundos, arriba, donde está el SOS. Ahora el chat y el modo voz lo pintan debajo del mensaje del estudiante (fuera de la lista de turnos: no es un turno), con el texto común de B4 —el del servidor, o `AVISO_DE_CONEXION_CORTADA` si se corta la conexión—, que ya termina recordando el botón SOS, y dos salidas: «Reintentar» (`sendMessage(..., { reintento: true })`: el mensaje ya está en el hilo y no se repite) y «Escribir otra cosa» en el chat (lleva el foco al cuadro) o «Decir otra cosa» en el modo voz (abre el micrófono). El texto va en `role="alert"`; el foco no se mueve. Un `MensajeNoEnviado` (el servidor lo rechazó antes de recibirlo, un 429) sigue siendo un aviso flotante y devuelve el texto al cuadro. Estilos junto al componente porque el modo voz no carga `Chat.css`. Pruebas: `chat/__pruebas__/aviso-de-turno.test.tsx`, `pages/__pruebas__/aviso-sin-respuesta-en-voz.test.tsx` y `e2e/turno-sin-respuesta.spec.ts`.

```ts
interface AvisoDeTurnoProps {
  aviso: string
  onReintentar: () => void
  onOtraCosa: () => void
  textoOtraCosa?: string // «Escribir otra cosa» por defecto
  ocupado?: boolean
}
```

#### `AvisoSinHistorial.tsx` (2026-09-26)

El aviso permanente de una conversación sin historial (2.ter del diseño de `flujo-del-estudiante`, flujo aprobado por el PO): «Tu historial está apagado: esta conversación no se guarda y empezará de cero si recargas o sales». Con `save_history` apagado lo hablado solo vive en la pantalla, y quien volvía a una conversación vacía tras recargar no sabía por qué; el aviso pone la expectativa antes de perder nada. Nota al margen del cuaderno: sin caja ni rojo —el rojo es de lo que hace el estudiante y del SOS—, línea discontinua `--ink-300` a la izquierda, icono de goma de borrar (`Eraser`, decorativo) y texto `--ink-600` en `--text-sm` (7,8:1 sobre papel). `role="note"` y **no** una región viva: es permanente, se encuentra al recorrer la pantalla y no interrumpe al lector de pantalla.

```ts
function AvisoSinHistorial({ style }: { style?: CSSProperties })
```

- **Chat**: encima del compositor, dentro del mismo contenedor de 760 px, con `preferences.save_history === false` y la conversación abierta (terminada, el compositor ya no está y el modal de finalizar ya lo dijo).
- **Voz**: al pie de la franja de la conversación (`.voice-area-transcript`, dentro de `.voice-aviso`), entre los turnos y la barra, alineado con ellos; en escritorio, al pie de la columna de la conversación. Vive dentro de la altura reservada de la conversación, así que no se la quita a Mabel. Primero fue bajo la barra de controles, y en un móvil corriente su altura se la comía la zona de Mabel: la cara pasaba bajo la cabecera y la conversación tapaba su nombre y su píldora (validación del 2026-09-26, I1). Con el mismo arreglo, la figura se encoge si falta alto (`flex: 0 1 auto` en su envoltorio y `max-height: 100%` en `.voice-avatar-frame`) y la franja se limita a `min(240px, 32vh)`.
- Tests: `pages/__pruebas__/aviso-sin-historial.test.tsx` (chat y voz, encendido y apagado, y que no es región viva) y, en un navegador, `e2e/saludo-sin-historial.spec.ts`: tras recargar se ve; en el chat, a 320 × 568, cabe sobre la caja de texto; y en Voz, con dos turnos de verdad (entrando desde el chat, sin recargar) a 320 × 568, 360 × 640, 375 × 667, 390 × 844 y 1280 × 800, la cara de Mabel no pasa bajo la cabecera, su nombre, su píldora y el aviso se ven (`elementFromPoint`) y nada se pisa ni se sale.

#### `HeartRating.tsx`
Banner sobre el chat de una sesión cerrada con 1–5 corazones. Idempotente: `PUT /sessions/:id/rating` UPSERT vía UNIQUE(session_id, user_id). El estudiante puede cambiar la calificación cuantas veces quiera. Optimistic update con rollback si falla.

```ts
function HeartRating({ sessionId }: { sessionId: string })
```

Carga inicial cancellation-safe (flag `cancelled` para descartar respuestas tardías). Consume `useToastStore` (success/error).

#### `LlmStatusChip.tsx`

> **Rediseño D-25**: es la ÚNICA píldora de estado del header. Props nuevas `sessionEnded` (píldora gris «Finalizada», sin popover) y `compact` (móvil: desde 2026-09-15, solo un punto de 10 px con aro blanco sobre un área táctil de 24 px sin fondo, pensado para ir sobre la esquina del escudo en `SessionHeader`; mismo nombre accesible y mismo popover). Etiquetas «Mabel lista / despertando / no disponible», las del Manual de Usuario (hasta el 2026-12-02 llevaban delante «Activa ·»). El desplegable de `cold` no lleva cifra: dice que la primera respuesta tarda más y que las siguientes serán rápidas, sin dar la espera por fallida (el «hasta 90 segundos» se retiró el 2026-09-21). La única cifra que se dice en voz alta es la del estado listo, interpolada de `TYPICAL_WAIT_SECONDS` (`constants/llmWait.ts`). Tokens (`--text-xs`, `--r-full`, `--r-md`, `--white`).

Píldora que muestra `LlmStatus` ('warm' | 'cold' | 'down' | 'unknown'). **Es un `<button>` toggle con popover-on-click** (fix a11y audit 2026-05-24 — antes era `<span title>` invisible en móvil/AT). El popover tiene `role="dialog"` y se cierra con Esc o click fuera.

```ts
interface LlmStatusChipProps {
  status: LlmStatus
  sessionEnded?: boolean
  compact?: boolean
  provider?: LlmProvider  // solo desde el panel de administración
}
```

El nombre del motor (`provider`) solo lo pasa `admin/Dashboard.tsx`; chat y check-in no, y el backend tampoco lo devuelve a quien no sea `admin` (2026-09-15). Desde el 2026-10-17 (cambio `motores-declarados`) es el nombre que declara la ficha del motor en el servidor (`provider_label` de `/llm/health`, que `useLlmPrewarm` expone como `provider`): el chip ya no tiene su tabla de nombres, y un motor nuevo se pinta sin tocar el cliente.

#### `admin/SeccionDelModelo.tsx` (2026-10-17, cambio `motores-declarados`)

El contenido de la sección «Modelo de lenguaje» de Configuración; `Config.tsx` lo monta dentro de su `SectionCard` (04). Pinta lo que manda `GET /admin/llm-info`: una tarjeta por ficha de motor declarada (la que responde, con el filo rojo y «Responde ahora»; las demás, con «Activar «…»»), la ficha entera del motor activo como una lista de definiciones (cada valor con la variable de entorno de la que sale), el prompt plegado en un `<details>`, los nombres vetados y la prueba de conexión (`POST /admin/config/llm/test`). Activar un motor manda su id a `PATCH /admin/config/llm_provider_active`; si su ficha declara aviso, antes pregunta con `ConfirmModal`. **No conoce ningún motor**: `backend/tests/test_motores_declarados.py` falla si un nombre de motor aparece en `frontend/src`. Pruebas: `components/admin/__pruebas__/seccion-del-modelo.test.tsx`. Detalle: `docs/ADMIN_PANEL.md` §9.4.

Animación `blink 1.6s` del dot solo en estados `cold` y `unknown`. Detail copy fija para cada estado en `PRESETS` (verde/amber/rojo/gris).

#### `StreamingIndicator.tsx`
Indicador "Mabel está pensando" con texto progresivo por etapa de la espera. Variants:
- `card` — burbuja completa con dots animados + texto (saludo y primera respuesta).
- `inline` — solo dots + texto, para usar dentro de otra burbuja.

```ts
interface StreamingIndicatorProps {
  elapsedSeconds: number   // segundos de la espera (useEsperaDelModelo)
  hasFirstToken?: boolean
  variant?: 'card' | 'inline'
  stage?: WaitStage        // etapa que se muestra; sin ella, la del perfil caliente
}
```

El texto viene de `streamingStatusText(elapsedSeconds, hasFirstToken, stage)` y la indicación de tiempo de `waitCountdownLabel(elapsedSeconds, hasFirstToken, stage)` (`utils/streamingStatus.ts`). El `<span>` del texto lleva `aria-live="polite" aria-atomic="true"` para anunciar el cambio de etapa sin double-speak.

**Dos perfiles de espera (2026-09-26, cambio `espera-en-frio`).** Chat pasa `stage` y `elapsedSeconds` desde `useEsperaDelModelo`:
- **Perfil caliente**: la escalera de siempre y una cuenta atrás por segundos (`.streaming-countdown`) hacia `TYPICAL_WAIT_SECONDS`, con «ya casi» al agotarse y silencio pasada la anomalía.
- **Perfil de arranque en frío** (`/llm/health` = `cold`): «Mabel está despertando…», que dice una sola vez, en palabras, cuánto suele tardar un arranque (`COLD_WAIT_IN_WORDS`, hoy «entre dos y tres minutos»), y pasado el minuto «Mabel sigue despertando…»; ninguna invitación a reintentar antes del tope (`COLD_WAIT_SECONDS.cap`). En lugar de cuenta atrás, en el mismo hueco, **cuánto suele durar** un arranque, rotulado como tal (`COLD_WAIT_HINT`, hoy «suele tardar 2–3 min»): no cuenta, no llega a cero y no dice «ya casi». Solo se ve mientras es cierto: no durante «despertando», cuyo texto ya lo dice; no pasado `COLD_WAIT_SECONDS.usualMax`, lo más lento medido; y no con el modelo ya listo (`profile` caliente). Los tres puntos respiran a la mitad de ritmo mientras Mabel despierta, la señal sin números de que sigue ahí.

La indicación de tiempo, en los dos perfiles, va **fuera** de la región viva y con `aria-hidden` (nunca se anuncia una cifra), en `--ink-500` para que se lea (`--ink-400` es solo para marcadores de posición). Desde el 2026-10-17 (DEF-06) no se parte: lleva `white-space: nowrap` y no encoge, y las dos variantes envuelven su fila (`flex-wrap`), así que baja entera a la línea siguiente. En el móvil la cifra salía «6» arriba y «s» abajo, y «suele tardar 2–3 min» en cuatro líneas. Prueba: `pages/__pruebas__/maquetacion-del-movil.test.tsx`. Pruebas: `utils/__pruebas__/espera-en-frio.test.tsx` y `cuenta-atras-de-espera.test.tsx`.

#### `ReportModal.tsx`
Modal full-screen para reportar un mensaje. Motivos: `hallucination | harmful | privacy | low_empathy | other`. Severidad opcional 1–5 con etiquetas/descripciones de `utils/severity.ts`. Details opcional 1000 chars. POST `/messages/:id/reports` — 409 = ya reportado, `onReported(messageId)` igualmente. El chat solo ofrece el botón en respuestas que el servidor guardó (id UUID, `estaGuardado` en `Chat.tsx`): sin historial no se guarda ninguna y el reporte no tendría a qué apuntar (2026-10-18; prueba `pages/__pruebas__/reportar-sin-historial.test.tsx`).

```ts
interface ReportModalProps {
  messageId: string
  onClose: () => void
  onReported: (messageId: string) => void
}
```

#### `SessionHeader.tsx`

La cabecera de una conversación, **la misma en el chat y en el modo voz** (2026-09-15). Hasta esa fecha eran dos: la del modo voz se había adelgazado a un título en otra tipografía y un botón «Chat», sin escudo, sin SOS, sin contexto inicial y sin «Finalizar sesión». El PO pidió que fueran iguales, «solo variando el modo Voz o modo Chat». Vive en un solo componente porque dos copias vuelven a separarse en cuanto alguien toca una.

```ts
interface SessionHeaderProps {
  modo: 'chat' | 'voz'          // solo decide el botón que lleva a la otra pantalla
  titulo: string
  sesionTerminada: boolean
  mostrarEstado: boolean        // chip del modelo (D-28: solo si Mabel no está en pantalla)
  estadoLlm: LlmStatus
  compacto: boolean             // móvil
  vozDisponible: boolean        // chat: preferencias permiten el modo voz
  onCambiarModo: () => void
  checkin: ComponentProps<typeof CheckinContextPopover>
  onFinalizar: () => void       // abre la confirmación; el modal lo pone la pantalla
}
```

**En móvil, una fila** (P04, aprobada por el PO el 2026-10-17; del 2026-09-15 hasta entonces eran dos filas, 105 px, con el lado izquierdo vacío, y de ese apilamiento salió DEF-01): escudo con el punto de estado, título con puntos suspensivos (entero en `title` y en el campo de renombrar), SOS y ⋮. El ⋮ reúne en el móvil el cambio de modo («Modo voz», con la misma condición que el botón de escritorio, o «Volver al chat»), «Cómo llegaste» (abre el panel de `CheckinContextPopover`, que en el móvil no tiene disparador propio: prop `desdeFuera`), «Cambiar el nombre» (el campo va en su propia fila, debajo, con el SOS a la vista) y, tras un filete, «Finalizar conversación». Al cerrar el panel con Escape o su aspa, o al terminar de renombrar con Enter o Escape, el foco vuelve al ⋮; si se cierra pulsando en otro sitio, se queda donde se pulsó. En escritorio, igual que antes: una fila con escudo UMB + título en `--font-display` + chip de estado opcional a la izquierda —en escritorio, píldora con texto tras el título; en móvil, un punto sobre la esquina **de arriba** del escudo (DEF-16: en la de abajo tapaba la «B» de «UMB»)—; `SosButton` (abre el `SosPanel` del layout vía `openCrisis`), botón de modo, `CheckinContextPopover` y menú «···» con «Finalizar conversación» a la derecha. Prueba `components/chat/__pruebas__/cabecera-en-una-fila.test.tsx`. El botón de modo (solo en escritorio) lleva `min-width` (96 px) porque «Modo voz» mide 94 px y «Chat» 69: sin él, el grupo alineado a la derecha se corría y el botón SOS saltaba 24,7 px en cada cambio de modo. `<header>` con `position: relative; z-index: 20`: su `backdrop-filter` crea un contexto de apilamiento y sin elevar la barra la conversación se pintaba sobre sus popovers. Estilos en `SessionHeader.css`, junto al componente, porque el modo voz no carga `Chat.css`.

**Única diferencia legítima entre pantallas además del botón de modo**: el chip de estado sigue a D-28 («Un solo estado de Mabel, junto a ella»). En voz Mabel está siempre visible y el chip no aparece; en el chat aparece cuando su panel no está (móvil, o panel oculto), como red de seguridad del arranque en frío. En móvil va sobre el escudo y no ocupa ancho: medido, a 320 px le faltaban 35 px a la cabecera del chat y la píldora —incluso reducida a un punto de 24 px junto al título— pisaba el botón SOS. Con el punto sobre el escudo, la barra del chat mide lo mismo que la del modo voz a cualquier ancho.

**Publica su borde inferior** (desde el 2026-10-17, DEF-01) en `--borde-cabecera-de-pagina`, con `ResizeObserver` y `resize`, y lo retira al desmontarse: los avisos (`ui/Toast`) empiezan debajo y no tapan el SOS, mida lo que mida la cabecera (un nombre largo, la muesca, el móvil girado).

Pruebas: `e2e/cabecera-comun.spec.ts` (mismos controles, tipografía, escudo y altura en 1280 y 375 px; SOS y «Finalizar conversación» operativos desde voz) y `components/ui/__pruebas__/aviso-bajo-la-cabecera.test.tsx` (publica y retira el borde).

#### `CheckinContextPopover.tsx`
Botón "i" de la cabecera `SessionHeader` (chat y modo voz; en el móvil sin botón propio, lo abre «Cómo llegaste» del ⋮ con la prop `desdeFuera = { abierto, alCerrar(motivo) }`, y al abrirse el foco entra en su aspa) que abre un popover de 320 px —nunca más ancho que la pantalla menos 32— con el snapshot del check-in inicial: mood (1–10), energy (1–4), stress (1–4), sleep (calidad + horas opcional), loneliness (1–4), focus (chips multi-select), focus_other libre, nota libre. Calcula "hace N min/h/día" desde `completedAt || startedAt`.

```ts
interface CheckinContextPopoverProps {
  payload?: Record<string, unknown> | null
  completedAt?: string | null
  startedAt?: string | null
}
```

Vacío (sin check-in) → invita a "Activar check-in en Ajustes" vía `openSettings('privacy')` del Outlet context. Cierra con Esc o click fuera. Catálogos compartidos con `CheckIn.tsx` / `SessionDetail.tsx` vía `constants/checkin.ts`.

#### `ConfirmDeleteSessionModal.tsx`
Modal de hard-delete (pattern del agente ético: input obligatorio "CONFIRMAR"). Auto-focus al input. Click backdrop cierra (a menos que esté submitting). Esc cierra. Botón rojo solo activo si el texto match exacto case-insensitive.

```ts
function ConfirmDeleteSessionModal({
  open, sessionTitle, onCancel, onConfirm, submitting
}: {
  open: boolean
  sessionTitle: string
  onCancel: () => void
  onConfirm: () => void
  submitting: boolean
})
```

#### `SessionSearchModal.tsx`
Spotlight estilo Claude. Teclado: ↑/↓ navegar, Enter abrir, Esc cerrar; desde el 2026-09-15 la leyenda de estas teclas ya no se muestra en el pie del modal (los atajos no se anuncian en la interfaz), pero siguen funcionando. Filtra sesiones por `topic_hint` o fecha formateada, normaliza diacritics (`día` ≈ `dia`). `MAX_RESULTS = 24`. Cada fila muestra título + bucket relativo (`Hoy`, `Ayer`, `Esta semana`, `Este mes`, fecha completa). Scroll into view de la fila activa.

```ts
interface SessionSearchModalProps {
  open: boolean
  onClose: () => void
  sessions: Session[]
}
```

#### `SuggestionChip.tsx`
Pill button blanca con icono Lucide y label, hover mabel-50 bg + mabel-300 border + mabel-700 text. Usada en el Home para los prompts sugeridos.

```ts
interface SuggestionChipProps {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
}
```

### Check-in (`components/checkin/`)

#### Las piezas de `pages/CheckIn.tsx` (2026-11-03, cambio `archivos-grandes`, A-7)
`CheckIn.tsx` bajó de 991 a unas 590 líneas. Sigue siendo quien guarda: lleva el estado de las siete preguntas, el envío, el salto y el borrador. Salen con el código movido tal cual `Section.tsx` y `Segmented.tsx` (los átomos de pregunta que vivían al final del archivo), `PreguntaDeSueno.tsx` (la calidad y, plegadas, las horas), `PreguntaDeFocos.tsx` (las opciones de marcado múltiple y el campo de «Otro», con su tope en `focos.ts`) y `PieDelCheckIn.tsx` (el pie de acciones fijo al borde, P03).

### Voice (`components/voice/`)

#### Las piezas de `pages/Voice.tsx` (2026-11-03, cambio `archivos-grandes`, A-7)
`Voice.tsx` bajó de 1 503 a unas 1 010 líneas: `ZonaDeMabel.tsx` (la figura, el nombre y el estado), `ZonaDeLaConversacion.tsx` (los turnos recientes, el aviso de turno sin respuesta y el de sin historial, con scroll propio), `ZonaDeControles.tsx` (la barra de controles), y los dos componentes que vivían al final del archivo, `VoiceBubble.tsx` (con `ATENUADO`, que vigila `tokens-de-color.test.ts`) y `ControlButton.tsx`. `utils/stripMarkdown.ts` guarda la limpieza del markdown para los subtítulos. La orquestación del turno de voz (escucha continua, interrumpir a Mabel, subtítulos, SOS) sigue en la página.

#### `LayeredMabelAvatar.tsx` (+ `LayeredMabelAvatar.css`)
Avatar 2D por **capas SVG** exportadas de Figma (`/avatar/capasAvatar/`): `bata`, `cara`, `ojoIzq/Der`, `cejaIzq/Der`, `pelo`, `nariz` + una capa de **boca swappable**. Todas las capas comparten `aspect-ratio 912/1173` y se apilan con `position:absolute`. Integrado desde el trabajo del equipo el 2026-09-06; sustituyó a `MabelAvatar`.

```ts
export type AvatarState =
  | 'idle' | 'listening' | 'thinking' | 'speaking' | 'error'
  | 'calm' | 'worried'   // expresivos: los pone el chat

interface Props { state: AvatarState }
```

Mecanismos:
- **Respiración**: solo la capa `bata`, con un keyframe por estado (`mabel-idle` 4 s, `listening` 3 s, `thinking` 2.5 s, `speaking` 1.8 s) en `LayeredMabelAvatar.css`.
- **Parpadeo**: timer 2.5–5.5 s que baja `opacity` de los ojos 120 ms.
- **Lip-sync**: mientras `state==='speaking'` cicla `BocaA/E/I/O/U/boca` cada 130 ms. El estado lo mantiene `Voice.tsx`/`Chat.tsx` a partir de `isSpeaking` de `useTts` (`speechSynthesis`). Con `wordTick` (Chat y Voz) la boca arranca a ritmo fijo y **la primera palabra que la voz informa (`onboundary`) le cede el control para el resto de la locución**, como lo describe la tesis (3.7.11.7): ninguna voz deja la boca quieta mientras suena (2026-12-02; antes el ciclo solo corría sin `wordTick` y, con las voces de Google en Chrome para Windows y Android, la boca se quedaba quieta). Lo fija `voice/__pruebas__/boca-sin-palabras.test.tsx`.
- **Boca por estado**: `error`/`worried` → `triste.svg` (no existe `Preocupada.svg` en el export), `calm` → `SonrisaBase.svg`, `listening` → `sonrisa.svg`, resto `boca.svg`.
- **Cejas/ojos** por estado vía clases `layered-mabel--<state>` (transform en %, escala con el contenedor).
- **Espera por etapas**: con `state==='thinking'`, `thinkingStage` (0-3) sube la mirada, junta las cejas y alarga la respiración. La calcula `useEsperaDelModelo` con los dos perfiles de `constants/llmWait.ts`: en caliente sigue los cortes de `WAIT_STAGE_SECONDS`; en un arranque en frío Mabel despierta en la 2 y pasa a la 3 si tarda. Dentro de una espera la cara no se relaja aunque el modelo cambie de estado a mitad (2026-09-26), salvo en un caso: si el fallo del perfil caliente resulta ser un arranque en frío, la cara sigue a la etapa corregida.
- **Precarga de bocas, solo donde Mabel habla** (E-3b, 2026-10-17, cambio `rendimiento`): el componente precarga las nueve bocas (`new Image()`; eran diez hasta el 2026-10-18) solo si recibe `wordTick`, la señal que en Chat y Voz marca el ritmo del habla (`hasWordSignal`). Home no lo pasa y solo pinta `idle`, `listening` y `thinking`, así que pide exactamente las 11 capas que pinta (10 fijas y `boca.svg`) y no las 9 bocas que no usa; la de escuchar, `sonrisa.svg`, la pide el propio `<img>` al usarla, y mientras llega se sigue viendo la anterior. Riesgo aceptado, escrito en el comentario del efecto: una pantalla que hiciera hablar a Mabel sin `wordTick` (el ciclo fijo) descargaría cada boca la primera vez que la usa; esa pantalla tiene que pasar `wordTick`.
- **Accesibilidad**: `prefers-reduced-motion` (en `index.css`) apaga la respiración de la bata; parpadeo y lip-sync son timers JS y siguen activos.
- **Quién pone cada estado** (la tabla completa, con la boca de cada uno, va en el comentario de `AvatarState`): `listening` el micrófono; `thinking` la espera del modelo; `speaking` la voz; `error` el micrófono o el reconocimiento; `worried` el riesgo (en el chat, mientras el panel SOS está abierto y 12 s después de cerrarlo: `hooks/usePreocupacionTrasElPanel.ts`; hasta el 2026-10-18 cerrar el panel antes de 12 s cancelaba la vuelta y la cara se quedaba preocupada); `calm` un check-in de ánimo bajo o mucho estrés (`llegaConMalestar`, en el chat). Al saludar, Mabel se queda en su estado normal: hubo un estado `surprised` («sorprendida»), conectado al saludo por la decisión 60, que el PO retiró por completo el 2026-10-18, con su boca `Sorpresa.svg`.

**Peso de las capas** (E-3b, 2026-10-17). Las 22 capas de entonces (21 desde que se retiró `Sorpresa.svg` el 2026-10-18) de `frontend/public/avatar/capasAvatar/` pasan por SVGO 4.1.0 con precisión de 2 decimales (`frontend/svgo.config.mjs`, dependencia de desarrollo con versión exacta): de 2 747,9 a 886,6 KiB en bruto, y lo que pide Home (las 11 capas que pinta), de 810,5 KiB con gzip —20 archivos, con las 9 bocas precargadas— a **232,9 KiB** en 11 peticiones. Medido en una primera visita a `/home` con la caché vacía en Chromium (build de producción, sin compresión en el servidor; los KiB con gzip son los de `gzipSync` sobre cada cuerpo): 25 peticiones y 1 032,7 KiB con gzip pasan a 16 y 455,0 KiB. El dibujo compuesto difiere en como mucho el 0,0035 % de los píxeles (los que pasan de 16/255 en algún canal, a 190 px ×2 y a 327 px ×3, los ocho estados y las cinco bocas de `speaking`). Se conserva exacto el lienzo de cada capa (`viewBox`, `width` y `height`), con los dos desiguales de siempre (`bata.svg`, 922×1174, y `pelo.svg`, 912×1174): las capas se apilan con `aspect-ratio: 912/1173` y `object-fit: fill`, y arreglarlos movería el dibujo. Las capas se siguen cargando como `<img>` desde `public/`, con las mismas rutas: el service worker las guarda al pedirlas (`mabel-static-images`) y no hay nada que invalidar.
- **Cuando el equipo exporte capas nuevas**: `npm run optimizar-avatar` (desde `frontend/`) las deja como las demás; es idempotente. `src/components/voice/__pruebas__/peso-del-avatar.test.tsx` falla si una capa llega en crudo (ningún número con más de dos decimales), si pierde su lienzo (tabla copiada de las exportaciones originales, y una capa nueva obliga a añadirse), si lo que pide Home pasa de 250 KiB con gzip, o si Home vuelve a precargar bocas que no pinta.
- **Comparar el dibujo**: `node scripts/comparar-capas-del-avatar.mjs [--antes REF] [--umbral 0.01] [--salida DIR]` pinta en Chromium las capas originales (sacadas de git) y las de la copia de trabajo, apiladas como las apila el componente y sobre el papel de la aplicación, y cuenta los píxeles distintos de cada estado y de cada capa; con `--salida` guarda las capturas de antes, de después y de las diferencias, y un `index.html` para verlas juntas. Sale con 1 si alguna composición pasa del umbral (0,01 %). No incluye las animaciones ni Safari: eso lo mira quien aprueba el cambio en su teléfono. Si se ve alguna diferencia, subir `floatPrecision` a 3 en `svgo.config.mjs` (77 KiB más en Home); con 1 decimal los píxeles distintos se multiplican por diez, y con enteros se ve.

Montado en `Voice.tsx` (figura principal), `Chat.tsx` (panel lateral con toggle `PanelRightOpen/Close` en el Composer, persistido en `localStorage.mabel_avatar_visible`) y `Home.tsx` (junto al micrófono que lanza una sesión por voz).

#### `MabelPortrait.tsx` (+ `MabelPortrait.css`)
La cara de Mabel en 32 px (o `size`), circular. Desde el 2026-10-17 la usa la entrada en el móvil (`auth/RetratoDeEntrada.tsx`, P08b); sus capas llevan `loading="lazy"`, porque allí, en escritorio, el círculo no se pinta. Reutiliza las mismas capas SVG de `/avatar/capasAvatar` que `LayeredMabelAvatar` (solo cabeza: cara, ojos, cejas, pelo, nariz, boca) apiladas en un «stage» de `aspect-ratio 912/1173` escalado (`--portrait-scale: 1.9`) y desplazado (`--portrait-shift: 1%`) para que la cabeza llene el círculo — valores afinados en Chrome. Anillo `--mabel-200` en reposo; con `speaking` respira en rojo (`portrait-halo`, bajo `prefers-reduced-motion`). `aria-hidden`: decorativo. Montado en el header del chat (28 px), en cada grupo de mensajes de Mabel (32 px), en el landing vacío (64 px) y en el typing de primera respuesta.

```ts
interface Props { size?: number; speaking?: boolean; className?: string }
```

#### `ReactiveRings.tsx`
Indicador visual encima de `LayeredMabelAvatar`. Por estado:
- `listening` → badge flotante con `Ear` pulsando + halo verde.
- `thinking` → badge con `Loader2` rotando + halo amber.
- `speaking` → 3 anillos rojos concéntricos `ring-out 1.8s infinite` con delays 0/0.6/1.2 s (efecto "ondas de voz").
- `idle`/`error` → solo halo respirando.

```ts
interface ReactiveRingsProps { state: AvatarState }
```

`AudioLines` se importa pero se usa solo como referencia para posible regresión al patrón badge en speaking.

### SOS (`components/sos/`)

#### `SosPanel.tsx` (alias `CrisisOverlay`)
Modal overlay full-screen con líneas de crisis. Único modal SOS, montado en `StudentLayout` — lo abren el `SosButton` de la cabecera de cada página (`openCrisis`), y `Chat.tsx` y, desde el 2026-10-17, `Voice.tsx` cuando hay `riskDetected` (`openCrisisAuto`). Hasta esa fecha el modo voz no miraba la señal: quien le decía a Mabel algo con una clave de riesgo dejaba el evento en la bandeja, pero el panel solo se abría en el chat. La señal la pone ahora también la segunda capa de la detección (Mabel deriva a una línea de crisis, cambio `deteccion-en-dos-capas`). **En el modo voz, con el panel abierto, Mabel calla y el micrófono no escucha**: no empieza a leer la respuesta que llega, la escucha continua no reabre el micrófono al terminarla y la interrupción por voz se apaga. Al cerrar el panel, el estudiante sigue con «Hablar». **Desde el 2026-12-07 (MT-21), lo mismo si lo abre el estudiante con el botón SOS**: `StudentLayout` pone `chatStore.sosOpen` al abrir el panel, por el botón o por un turno, y lo quita al cerrarlo (y al desmontarse), y el chat y el modo voz callan con `riskDetected || sosOpen`; el dictado del chat y el de Inicio también se cortan (`abortListening`), sin enviar lo dicho: en el chat se descarta, y en Inicio se queda en la caja. Solo un turno con riesgo lo abre como automático (`openCrisisAuto`, en un efecto aparte que depende solo de `riskDetected`: una vez por turno), así que el evento que registra el panel no cambia. **Lo que el panel calló no se relee al cerrarlo**: si el modo voz venía leyendo en directo, o la respuesta llegó con el panel abierto, esa respuesta se queda escrita (`liveStreamRef.current.silenced`, que se borra al consumir la respuesta o al terminar el turno sin ella). La pantalla deja la cara de hablar (vuelve a «pensando» si la respuesta sigue llegando, y con ella se apaga la interrupción por voz), y al terminar la respuesta el micrófono no se reabre solo: el estudiante sigue con «Hablar». Antes, al cerrar el panel a mitad de la respuesta, Mabel la volvía a leer desde el principio. Borrar el historial no toca `sosOpen` (`vaciarHistorial`). Antes, abierto con el botón, Mabel seguía hablando encima y el modo voz seguía escuchando. Pruebas: `pages/__pruebas__/panel-sos-en-voz.test.tsx` y `e2e/sos-por-derivacion.spec.ts`. Se cierra con la X, con «Continuar con Mabel», tocando el fondo y, desde el 2026-09-15, con **Escape**: se declaraba `role="dialog"` con `aria-modal` y quien usaba teclado no tenía la salida que ese patrón promete. **Desde el 2026-09-17 el foco también entra en el panel** al abrirse, circula dentro mientras está abierto y vuelve al botón SOS al cerrarse. Antes se quedaba en el botón, detrás de la capa, y el tabulador recorría la página de fondo mientras el lector de pantalla anunciaba que lo demás estaba inerte —medido en producción—; es la pantalla de crisis, y «Llamar» tiene que estar a un tabulador. Pruebas: `e2e/sos-panel.spec.ts`.

```ts
interface SosPanelProps {
  open: boolean
  trigger: 'manual' | 'auto'
  sessionId?: string
  onClose: () => void
}
```

Al abrir: `GET /system-config/sos` para las líneas y, una vez resueltas, `POST /safety-events` con `event_type=redirect_shown`, `payload.trigger`, `payload.lines_shown` (las que el estudiante tiene delante) y `session_id`. Las líneas se pintan como tarjetas con botón «Llamar» → enlace `tel:`. «Continuar con Mabel» cierra sin finalizar la sesión.

**Qué líneas enseña (2026-09-26, cambio `seguridad-del-estudiante`)**: las de la configuración que pasan `lineasUsables` (abajo), la misma lectura que hace el chat con `_lineas_usables`; si no queda ninguna, o la petición falla, el respaldo `FALLBACK_NUMBERS`. El panel se monta una vez en el layout y conserva su estado entre aperturas: si una apertura no consigue la configuración, **pinta** el respaldo además de registrarlo. Hasta la validación de ⑦ (I1) seguía enseñando las líneas de la apertura anterior mientras `lines_shown` registraba las del respaldo, y la bandeja clínica recibía una lista que el estudiante no tenía delante. Y **solo cuenta la respuesta de la apertura en curso**: la limpieza del efecto da por vencida la petición al cerrar el panel o cambiar la apertura. El cliente no tiene tiempo de espera, y hasta la segunda validación de ⑦ (C5, P3) una respuesta vieja que llegaba tarde pintaba y registraba igual: dejaba en pantalla unas líneas y en `lines_shown` otras, o, si llegaba con el panel cerrado, se registraba por una apertura ya cerrada y la siguiente —la automática de una crisis, por ejemplo— no se registraba. Hasta el 2026-09-26 el panel descartaba todo número de menos de siete dígitos (`isCallable`), con un comentario que daba por hecho que el editor tampoco los dejaba guardar: con las líneas decididas por el PO (123, 106, 155 y Bienestar UMB), Mabel nombraba las cuatro y el panel enseñaba solo la de Bienestar. Pruebas: `components/sos/__pruebas__/panel-sos-lineas.test.tsx`.

#### `lineasDeRespaldo.ts`
`FALLBACK_NUMBERS`: **106, 123 y 155**, en ese orden. Desde el 2026-11-02 (cambio `institucion-en-un-sitio`, segunda fase) no las escribe este módulo: las lee de `INSTITUCION.lineasDeRespaldo` (`constants/institucion.ts`) y las entrega con la forma del panel (`name`, `number`), de modo que en el cliente hay un solo sitio donde cambiarlas. Es la misma lista, con el mismo nombre, que `_LINEAS_DE_CRISIS_POR_DEFECTO` del chat: el backend lee el archivo de la institución del cliente y compara las dos (`TestCoherenciaConElPanel`). La regla al tocarla: líneas cortas nacionales, y **toda línea que nombre el prompt fijo del fine-tune** («Línea 123, Línea 106, Línea 155 o Bienestar UMB»), que no se puede cambiar. La 155 entró el 2026-09-26 por eso. Es la línea nacional de orientación a mujeres víctimas de violencia de la Policía Nacional, no una de crisis de salud mental, y va rotulada «Línea 155 — Mujeres víctimas de violencia» (decisión del PO del mismo día); Bienestar confirma los rótulos. Cada línea del respaldo tiene que decir a qué servicio llama. Pruebas: `components/__pruebas__/respaldo-de-crisis.test.ts`.

#### `utils/lineasMarcables.ts`
Una sola regla de «línea marcable» para el panel SOS y el editor de Configuración, la misma del backend: **3 dígitos, o de 7 a 12, solo 0-9**.
- `esLineaMarcable(numero)` — la regla, sin recortar nada: «106 » no pasa. El editor la aplica a lo que se teclea.
- `lineasUsables(crudas)` — lo que hace el panel SOS con lo que llega de la configuración, igual que `_lineas_usables`: descarta lo que no es una entrada, lo que no tiene nombre y lo que no se puede marcar (el `POR_DEFINIR` de la migración semilla), y recorta los espacios del nombre y del número.
- `recortar(texto)` — el recorte de las dos anteriores y del editor al guardar. Un espacio es lo que recorta `\s` de JavaScript más lo que Python cuenta además como espacio (U+001C-U+001F y U+0085); el backend recorta lo suyo más U+FEFF. Hasta la validación de ⑦ (C6), `trim()` y `strip()` recortaban conjuntos distintos, y una línea cuyo nombre era solo U+FEFF la usaba el chat y la descartaba el panel.
- La tabla de casos es un JSON que recorren las dos suites: `utils/__pruebas__/lineas-marcables.casos.json` (vitest, `lineas-marcables.test.ts`) y `TestReglaMarcable` en `backend/tests/test_lineas_de_crisis_en_el_prompt.py`.

### Admin (`components/admin/`)

#### Layout

##### `AdminLayout.tsx`
Layout admin: `AdminSidebar` fija 220 px + `<main>` con `<Outlet />`. Al montarse pide los contadores del menú (`useAdminStore().fetchOnce()`, esté o no la pestaña a la vista) y los refresca cada 60 s con `useSondeoVisible`, solo con la pestaña visible (PER2-05, 2026-11-02); `startPolling` y `stopPolling` ya no existen. Cierra mobile drawer al cambiar `location.pathname` y con Esc.

Pinta también `ChangePasswordModal` (2026-10-13), que se pide desde el pie de `AdminSidebar` con `onChangePassword`. Vive aquí y no en el menú porque en móvil el menú es un cajón con `transform` (capa 60): dentro, el `position: fixed` del diálogo se mediría contra el cajón. Con el cajón abierto, `openChangePassword` lo cierra antes con `closeDrawer`, que es por donde se cierra siempre el cajón (Escape, cambio de ruta, fondo): si el foco estaba dentro, lo lleva al botón del menú (`menuButtonRef`, que engancha `AdminHeader`), porque el cajón cerrado es inerte y el navegador lo soltaría en el documento. Así `useDialogoModal` se lo devuelve a ese botón al cerrar. Tests: `admin/__pruebas__/cambiar-contrasena-desde-el-panel.test.tsx` y `e2e/panel-estados.spec.ts`.

Detalle crítico: tanto el contenedor flex como el `<main>` llevan `min-h-0` — sin esto, en columnas flex un item con `overflow-y-auto` no clipea y el body entero se hace scrollable, lo que hace que el sidebar "se deslice fuera de la pantalla".

##### `AdminHeader.tsx`
Barra superior 64 px con:
- Hamburger mobile (display:none en desktop, mostrado por CSS @media en `<768px`). Engancha `menuButtonRef`, la referencia con la que `AdminLayout` le lleva el foco.
- Breadcrumb: "Panel administrativo › {Sección} › {Detalle}" — `getBreadcrumb(pathname)` mapea cada ruta a su trail. Crumbs intermedios son botones clickables; el último es plain text con `aria-current="page"`. Bajo 640 px (2026-10-17) la raíz y su separador no se pintan (`.miga-del-panel__raiz`) y el tramo actual se parte en vez de cortarse (`.miga-del-panel__actual`, en `panel.css`).
- Pill de usuario con iniciales en chip `mabel-100`, display name, badge con el **rol real** (`ROLE_LABEL_COMPACT`) + botón logout. Antes era un literal «Admin»: le decía «ADMIN» a la psicóloga de bienestar en la única pantalla que usa, lo que además de ser falso sugiere permisos que no tiene.

##### `AdminSidebar.tsx`
Sidebar oscura `var(--ink-900)`, 220 px fija. 3 grupos:

```
Atención diaria: Resumen · Eventos de seguridad (contador) · Reportes (contador)
Datos:           Métricas · Usuarios
Sistema:         Configuración · Bitácora
```

«Cargar datos del estudio», el tercero de «Datos» desde la fase 5, se retiró el 2026-10-18 (decisión 63): los cuestionarios del estudio se pasan y se analizan fuera de la aplicación.

Badges leen `pendingReports` y `activeSafetyEvents` del `useAdminStore`. Active item: `bg mabel-600`, border-left `mabel-300` 3 px, padding-left 7. Footer: profile pill con email enmascarado (`enmascararCorreo` de `utils/enmascaradoDeCorreo.ts`, la regla del backend, desde el 2026-10-17; antes una `maskEmail` propia que reconstruía un correo de una letra), el rol real y dos acciones (`AccountAction`): «Cambiar contraseña» (2026-10-13, llama a `onChangePassword`; el diálogo lo pinta `AdminLayout`) y «Cerrar sesión». Las ven los dos roles de personal. Debajo, la versión para los dos roles: «Mabel IA 1.1.0 · d0beb8f» (`versionDeLaApp`). Los contadores llevan `role="img"` con su frase por nombre, y el de reportes va sobre `--warn-700` (4,5:1). Tests: `components/admin/__pruebas__/barra-lateral.test.tsx`.

**Inerte mientras es un cajón cerrado** (2026-10-13): `inert={isDrawer && !mobileNavOpen}`, con `useMediaQuery('(max-width: 768px)')`, la misma consulta de la hoja de estilos que lo vuelve cajón. Cerrado solo se desplazaba fuera de la pantalla y seguía recibiendo el foco del teclado. Tests: `e2e/panel-estados.spec.ts` («el menú cerrado no recibe el foco del teclado, y abierto sí»).

**Filtrado por rol (D-29)**: cada `NavItem` lleva `roles?: readonly UserRole[]`, con `ADMIN_ONLY` por defecto — si mañana se añade un módulo y nadie piensa en el revisor clínico, el fallo seguro es que **no** le aparezca, no que le aparezca una sección que el backend le va a negar con un 403. Al revisor solo le queda «Eventos de seguridad» (renombrado del `Safety events` inglés: para él esa es su navegación **entera**, y una etiqueta técnica le pediría traducir para encontrar lo único que puede hacer). Los grupos que se quedan sin elementos desaparecen enteros —un encabezado «Datos» vacío se lee como un panel roto— y los encabezados de grupo solo se pintan si queda más de un grupo: coronar una lista de uno con «Operación» es etiquetar por etiquetar. Además, al revisor se le muestra una píldora «Revisión clínica» bajo el título: sin ella, un psicólogo ve un «Panel administrativo» con un solo enlace y la lectura natural es que algo se rompió. Al administrador no se le pone — para él el panel completo ya es la norma.

#### Capa compartida (2026-09-21)

Hasta esta fecha el panel tenía el mismo código escrito una vez por página. Lo que sigue lo reúne; cada pieza dice en su cabecera **a cuántas copias sustituye y cuáles siguen vivas**, porque la adopción quedó a medias a propósito: se migraron los cuatro listados (Usuarios, Reportes, Eventos de seguridad, Bitácora) y no Dashboard, Métricas ni Configuración, que no son listados. **Se completó el 2026-10-17** (cambio `repaso-del-panel`, que absorbió ⑬ `coherencia-del-panel`): ver «Capa compartida, completa» más abajo.

##### `hooks/useListadoAdmin.ts`
La máquina de «listado paginado con filtros», que estaba cuatro veces. Expone `datos`, `cargando`, `error`, `recargar` y `fusionar`.

Tres cosas no son gusto, son requisitos que impusieron los consumidores:
- **`construirParametros` lo envuelve quien llama**, con dependencias campo a campo. Con el objeto `filters` entero, cada pulsación en un buscador le cambia la identidad y vuelve a disparar la consulta pese al retraso: se retrasaría el valor, no el disparo. La bitácora lo tenía medido —nueve teclas, diez consultas—.
- **El tamaño de página se calcula fuera**: Eventos pide 100 en vista por sesión para no partir la cronología de una sesión entre dos páginas.
- **`error` y «vacío» son estados DISTINTOS.** Quien consuma esto mira `error` ANTES que `datos`.

`recargar({ silencioso: true })` recarga sin encender el indicador de carga. Es obligatorio junto a `fusionar`: sin ello la recarga pone `cargando` en cierto en el mismo lote de React, la tabla sustituye todas las filas por «Cargando…» y la fusión optimista nunca llega a verse.

Lleva guarda de generación y de montaje: dos consultas en vuelo no se pisan según el orden en que respondan, y una respuesta tardía no escribe sobre un componente ya desmontado.

`useValorRetrasado(valor, ms)` acompaña al hook para los campos de texto libre. **Lo que hay que meter en las dependencias es el valor RETRASADO, no el inmediato**; poner el inmediato deja el retraso decorativo.

##### `components/admin/BannerDeError.tsx`
El aviso de que algo no cargó, que estaba copiado byte a byte en seis sitios. El botón dice **qué** reintenta vía `aria-label` sin cambiar lo que se ve, y el reintento es opcional: un 403 no se arregla repitiendo. `role="alert"` se conserva —el aviso aparece tras una acción y hay que interrumpir—.

##### `components/admin/Chip.tsx`
Los siete estilos base de la píldora de estado, repetidos en tres sitios, más cuatro **tonos semánticos**: `pendiente`, `enCurso`, `resuelto`, `neutro`.

**No unifica el vocabulario, y es deliberado.** Reportes habla de `open/triaged/resolved/dismissed`, Eventos de `active/reviewed/resolved` y Usuarios de `ok/no_consent/revoked/new_version_required`: son tres dominios distintos que coincidían en el nombre de la constante. Aquí solo vive qué aspecto tiene cada tono; qué estado es de qué tono lo decide cada página.

`descripcion` añade `role="img"` y nombre accesible — **y ese nombre SUSTITUYE al contenido visible**, así que hay que escribirla incluyendo lo que se lee.

##### `components/admin/RangoDeFechas.tsx`
El par Desde/Hasta, que estaba cinco veces con identificadores fijos. Ahora los genera `useId`, y detecta el rango invertido: antes devolvía cero resultados sin decir por qué. El navegador además los acota entre sí con `min`/`max`.

El formato que muestra el campo (`dd/mm/aaaa`) lo dibuja el navegador según SU idioma, no según el `lang` del documento ni nada que se pueda poner aquí.

##### `components/admin/Severidad.tsx`
`DistintivoDeSeveridad` y `LeyendaDeSeveridad`, salidos de `SafetyEvents`. Salen juntos porque la leyenda usa el distintivo.

**No son un `Chip`**: es un cuadrado con número tabular, `role="img"` con nombre accesible, y variante crítica con aviso. **El nivel 5 va en rojo SÓLIDO con texto blanco**, no en el rojo claro de los demás: la píldora «Activo» comparte familia de color y un 5 clarito se confunde con ella de un vistazo. Reportes usa el rojo claro para su 5 y eso está bien — allí la severidad la elige el estudiante, no la calcula el detector.

##### `components/admin/PanelVacio.tsx`
El hueco donde iría una gráfica sin datos. Diez usos en Métricas. `altura` no es opcional: el hueco ocupa lo mismo que la gráfica que sustituye, o la página da un salto cuando los datos aparecen.

##### `components/admin/AvisoDeDesplazamiento.tsx`
«Hay más columnas a la derecha», dentro de `DataTable`. A 768 px Usuarios esconde 349 px y Bitácora 113: se alcanzan desplazando, pero nada lo decía. **Sin `aria-live`**: quien usa un lector navega la tabla por celdas y el `<caption>` y los `scope` ya le dicen qué columnas hay.

##### `utils/formatoDeFechas.ts` · `utils/plural.ts`
Formateo de fechas (`fechaYHora`, `fechaYHoraConSegundos`, `fechaCorta`, `soloFecha`, desde el 2026-09-26 `fechaDelEstudiante`, y desde el 2026-10-13 `diaSinHora` y `fechaConLoQueHaya`), concordancia de número. Los tipos de las respuestas del panel ya no viven en `types/admin.ts` (se retiró el 2026-11-03): son los alias de `api/tipos.ts`. `diaSinHora` pinta un día que ya llega sin hora («2026-10-13» → «13/10/2026») **sin pasar por `Date`**: `new Date('2026-10-13')` es la medianoche de UTC, y en Bogotá eso es todavía el día 12. Lo usan la cola de eventos y el Resumen para el administrador, que recibe el día de un evento y no su hora. Los tres declaran en su cabecera qué copias siguen vivas. `fechaDelEstudiante` es la única que usa el lado del estudiante: día, mes abreviado, año y hora, el formato de siempre de la ficha de una conversación terminada (`SessionDetail`), que tenía su propia copia sin guarda y pintaba «Sesión del Invalid Date» ante una fecha que no se pudiera interpretar (C-3a). Ahora pinta «—», y la duración también, en vez de «NaN h NaN min». Test: `src/pages/__pruebas__/vistas-de-sesion.test.tsx`.

##### `utils/versionDeLaApp.ts`
La versión de la app como la enseña el panel —la fila «Versión de la app» de Configuración y el pie del menú—: «1.1.0 · d0beb8f». La versión sale de `package.json`, que `vite.config.js` (y `vitest.config.ts`, para las pruebas) inyecta como `__APP_VERSION__` (decisión 26, 2026-10-17); el hash corto, del commit que el `Dockerfile` pasa al build como `VITE_APP_VERSION` (`hashDeLaCompilacion`), o «compilación local» sin hash (tarea 7.4 de `limpieza-previa`, 2026-09-27; antes, siempre «0.1.0»). Pruebas: `utils/__pruebas__/version-de-la-app.test.ts` (también que `__APP_VERSION__` es la de `package.json`), `pages/admin/__pruebas__/version-en-configuracion.test.tsx` y `components/admin/__pruebas__/barra-lateral.test.tsx`; en el backend, `tests/test_version_de_la_app.py` ata `package.json` a `APP_VERSION`.

#### Capa compartida, completa (2026-10-17, cambio `repaso-del-panel`)

Las siete páginas pintan con las mismas piezas, y `src/test/capa-compartida-del-panel.test.ts` recorre el código del panel (sin comentarios) y falla, nombrando el archivo, si vuelve una copia: una página sin `PaginaDelPanel` y `CabeceraDePagina`, con su propio ancho centrado o su propio `h1`; una base de píldora propia; `EmptyChart`, «Sin datos suficientes» o `TabState`; un `role="alert"` propio (salvo el aviso de la detección apagada); un formato de fecha o de cifra escrito a mano; o una de las cuatro listas sin `DataTable`, `FilterBar`, `BannerDeError`, `Pagination` y `RangoDeFechas`. Las reglas que cambian con el ancho viven en `components/admin/panel.css`, que importa `AdminLayout`: solo las carga el panel.

##### `components/admin/PaginaDelPanel.tsx`
`PaginaDelPanel` (`.pagina-del-panel`: 1440 px como mucho, centrado, márgenes de 16, 24 o 32 px según el ancho) y `CabeceraDePagina` (`antetitulo`, `titulo` —el único `h1`—, `descripcion`, `acciones` y `junto`). Las acciones bajan bajo el título cuando no caben, sin solaparse. Cada página tenía su contenedor, de 1440, 1200 o 1180 px, y al pasar de una a otra el título saltaba 10 o 20 px (DEF-11): lo mide `e2e/panel-responsive.spec.ts`, «los títulos caen en el mismo sitio en las siete páginas».

##### `components/admin/TarjetaDeAtencion.tsx`
Las dos cifras que piden trabajo en el Resumen (P11): `titulo`, `valor` (nulo si el servidor no la mandó: «El servidor no envió esta cifra», nunca un cero), `detalle` y `enlace` a la sección donde se atiende. Es una región con nombre; la tarjeta no es un botón, el enlace sí.

##### `components/admin/FranjaDeCifras.tsx`
Una fila de cifras con su etiqueta (`cifras`, `nombre`), que en el móvil se vuelve una rejilla de celdas iguales. La usan Reportes y la pestaña Uso de Métricas.

##### `components/admin/MenuDeAcciones.tsx`
Un desplegable de acciones con el patrón de divulgación, **no** `role="menu"`: el botón lleva `aria-expanded` y `aria-controls`, las opciones son botones que se recorren con Tab, y Escape cierra y devuelve el foco al botón. Cada opción tiene su `tono` (`peligro` para «Deshabilitar…» y «Eliminar…») y puede ir `separadaAntes`; `nota` acompaña al pie. Lo usan la ficha de usuario («Acciones sobre la cuenta», P10) y la barra de la acción masiva. Pruebas: `menu-de-acciones.test.tsx` (D1P-M29, M30).

##### `components/admin/Pestanas.tsx`
`Pestanas` y `PanelDePestana`: tabulación itinerante (solo la activa en el orden del tabulador), flechas, Inicio y Fin, y `aria-controls` solo en la activa (el panel de las demás no existe). En el móvil, una rejilla de filas iguales: cuántas columnas lo dice el componente en `--pestanas-columnas` (con cuatro, dos y dos). Lo usan Métricas y el conmutador de vista de la cola. Pruebas: `pestanas.test.tsx` (D1P-M32, M44).

##### `components/admin/Chip.tsx` y `ChipDeRol.tsx`
Desde el 2026-10-17, `Chip` acepta un `color` de paleta además del `tono`, y `tamano: 'compacto'`; todos los colores pasan 4,5:1 (`chip.test.tsx`, D1P-M15). `ChipDeRol` pinta un rol igual en todo el panel: administración en la marca, estudiante en azul, revisión clínica en ámbar y sistema en gris. Antes el rol de administración era gris en una pantalla y rojo en la de al lado.

##### `components/admin/Severidad.tsx` (ampliado)
`DistintivoDeSeveridad` lleva `origen` (`detector` o `reporte`: el 5 de un reporte va en rojo claro, porque lo eligió el estudiante) y `conEtiqueta` («4 · Alta»). Sin nivel pinta «—» con `role="img"` y su motivo («Sin severidad: el estudiante no la indicó»), en vez de «null». Lo usan la cola, Reportes y el Resumen.

##### `components/admin/FilterBar.tsx`, `DataTable.tsx`, `Pagination.tsx`, `BannerDeError.tsx`, `PanelVacio.tsx` (ampliados)
- `FilterBar`: `titulo`, `resumen` y `aplicados`; bajo 768 px se pliega en un botón que dice cuántos filtros hay puestos, y `extra` acompaña a los campos (la leyenda de la severidad en la cola).
- `DataTable`: pasa a tarjetas según el **ancho de su contenedor** (`ResizeObserver`), no el de la ventana; cada columna dice qué es en la tarjeta (`enTarjeta`: `titulo`, `seleccion` u `oculta`), y la tabla declara el ancho en que se lee (`anchoMinimoDeTabla`). El botón de desplegar es un chevrón que gira.
- `Pagination`: `unidad` («eventos», «cuentas») y el selector de tamaño opcional.
- `BannerDeError`: `titulo` («No se pudo abrir la ficha») además del mensaje. `PanelVacio`: `titulo`; absorbe `EmptyChart` y los huecos propios de Métricas.

##### `components/admin/usuarios/` — el listado de cuentas (2026-11-03, cambio `archivos-grandes`, A-7)
`pages/admin/Users.tsx` tenía 1 017 líneas; la página (unas 540) conserva el estado —filtros, paginación, selección múltiple, grupos, la ficha del panel lateral y los diálogos de lote— y monta `FiltrosDeUsuarios.tsx` (búsqueda, estado, consentimiento, grupo y fecha de registro), `BarraDeAccionesEnLote.tsx` (la barra pegada arriba cuando hay filas seleccionadas) y las columnas de `columnas.tsx` (`columnasDeUsuarios`, que recibe la selección porque las casillas la capturan y la página recalcula las columnas cuando cambia). Al lado, `ConsentChip.tsx`, `StatusBadge.tsx`, `truncateId.ts` y `tipos.ts`. Código movido tal cual. `capa-compartida-del-panel.test.ts` mira la página junto con su carpeta para comprobar que la lista sigue usando `FilterBar`, `RangoDeFechas` y el resto de las piezas comunes.

##### `components/admin/metricas/` — las pestañas de Métricas (2026-11-03, cambio `archivos-grandes`, A-7)
`pages/admin/Metrics.tsx` tenía 1 205 líneas; la página (333) conserva el rango de fechas, el grupo, la pestaña activa y el CSV, y monta `TabUsage.tsx`, `TabWellbeing.tsx`, `TabTechnical.tsx` («Rendimiento») y `TabSafety.tsx`, cada una con su respuesta tipada y sus avisos propios. Las piezas que comparten están al lado: `ChartCard.tsx`, `EstadoDeLaPestana.tsx`, `SectionHeading.tsx`, `useTabFetch.ts` y `tipos.ts`. Código movido tal cual: no cambia lo que se pide a la API ni lo que se ve; el contrato de las respuestas es de T-2 (`contratos-en-las-fronteras`).

##### `components/admin/config/` — las secciones de Configuración (2026-11-03, cambio `archivos-grandes`, A-7)
`pages/admin/Config.tsx` tenía 2 564 líneas con cinco secciones que no comparten estado. Hoy la página (134 líneas) solo carga `/admin/config`, calcula los valores iniciales con los lectores de `lectores.ts` y compone las secciones, a las que pasa `onChanged={loadConfig}`. Cada sección guarda solo sus claves y avisa a la página al terminar. Archivos: `ConsentSection.tsx` (versiones del consentimiento, con su visor del texto), `GuardrailsSection.tsx` (la detección de riesgo: lleva el estado y los guardados, y compone `AvisoDeteccionApagada`, `BloqueoDeEstudio`, `InterruptorDeDeteccion`, `UmbralDeSeveridad` y `PalabrasClave`, que solo pintan y reciben sus manejadores por props), `HotlinesSection.tsx` (líneas de crisis), `SystemStatusSection.tsx` (estado del sistema), más `SectionCard.tsx` y `SaveButton.tsx` (las piezas comunes), `tipos.ts` y `lectores.ts`. El motor del modelo sigue siendo `SeccionDelModelo.tsx`. Prueba de caracterización: `pages/admin/__pruebas__/configuracion-por-secciones.test.tsx` (qué clave sale de cada sección, que la página relee, el bloqueo del estudio con su cabecera `X-Study-Lock-Override`, publicar una versión y el aviso del estado del sistema), escrita sobre el código sin partir.

##### `components/admin/FormularioDeEstado.tsx` (2026-11-03, cambio `archivos-grandes`, MUE2-06)
El cambio de estado de un evento de la cola de crisis y de un reporte, con su cuadro de notas. Estaba escrito dos veces (`ActionsForm` en `SafetyEvents.tsx` y en `Reports.tsx`) y las copias habían divergido. Lleva lo que es de los dos —elegir a qué estado pasar, escribir la nota con su tope (`NOTA_DE_REVISION_MAX`) y su recorte, confirmar y no enviar dos veces— y cada pantalla pone su vocabulario por props: `permitidos`, `etiquetaDeAccion`, `cerrado` (lo que dice cuando no queda nada por hacer), `rotuloDeLasNotas`, `marcaDeLaNota`, `ayuda` (la línea bajo el cuadro, con `describirConLaAyuda` si se ata al campo), `textoDeGuardando` y `guardar` (la petición, el aviso de éxito y el de fallo, que son de la pantalla). No fusiona los vocabularios («Sin revisar / Revisado / Resuelto» frente al de Reportes) ni cambia nada de lo que se ve: la cola sigue diciendo «Guardando...» y Reportes «Guardando…», porque unificarlos es una decisión de coherencia del panel, no de este cambio. Prueba: `pages/admin/__pruebas__/cambio-de-estado.test.tsx`.

##### `components/admin/eventos/` — la cola de crisis (2026-11-03, cambio `archivos-grandes`, A-7)
`pages/admin/SafetyEvents.tsx` tenía 1 879 líneas; hoy la página (unas 550) lleva los filtros, la carga y las dos vistas, y compone: `ActionsForm.tsx` (el vocabulario de la cola sobre `FormularioDeEstado`), `ExpandedDetail.tsx` (la ficha de un evento), `StudentIdentityBlock.tsx` (la identidad del estudiante, solo para revisión clínica), `SessionGroupCard.tsx` (la tarjeta de una sesión con su línea de tiempo), `ResumenDelEvento.tsx`, `EstadoDeLaCola.tsx` (el contador de pendientes), `EventTypeChip.tsx` y `columnas.tsx` (las columnas de la lista). Lo que no pinta vive en `.ts`: `tipos.ts`, `vocabulario.ts` (las etiquetas del detalle, las transiciones y la lista de claves que nunca se pintan), `ayudas.ts` (el momento de un evento, la nota retirada, `sanitizePayload`) y `agrupar.ts` (agrupar los eventos por sesión).

##### `components/admin/DisableGuardrailsModal.tsx` y `OverrideConfirmModal.tsx`
Los dos diálogos de la detección de riesgo, salidos de `Config.tsx` y con el contrato de `useDialogoModal` (C-4): el foco empieza en la opción segura, Escape no cierra mientras se aplica, y al cancelar el foco vuelve al interruptor. Pruebas: `dialogos-de-configuracion.test.tsx` y `modales-son-dialogos.test.tsx`; con el teclado, en `e2e/panel-estados.spec.ts`.

##### `utils/formatoDeNumeros.ts`, `utils/ejesDeGraficas.ts`, `utils/enmascaradoDeCorreo.ts`
- `conDecimales` y `porcentaje`: la coma de `es-CO` en todo el panel («4,50 / 5», «12,5 %»); con `toFixed` salía un punto.
- `ejeDeSegundos` y `formatoDeMiles`: los ejes de tiempo en segundos sin marcas repetidas, los que cuentan en enteros, y los miles con punto. `ejeDeLatencia` (2026-10-18) es el eje del tiempo de respuesta con la referencia de 20 s (`REFERENCIA_DE_LATENCIA_MS`) siempre dentro, para el Resumen y Rendimiento: Recharts descarta la línea que queda fuera del eje. La etiqueta de la línea (`LineChartWrapper`) va dentro del dibujo, arriba a la derecha (`insideTopRight`): a la derecha de la línea, el margen la cortaba.
- `enmascararCorreo`: la regla de `core/enmascarado.py`, contando por puntos de código como Python; la tabla `utils/__pruebas__/enmascarado-de-correo.casos.json` la recorren vitest y pytest.
- `formatoDeFechas.horaConSegundos`: el «Actualizado 10:32:12» del Resumen, que era otra copia. Desde el 2026-10-18 las fechas del panel se pintan en la hora de Bogotá (`ZONA_DEL_PANEL`), esté donde esté el navegador, como cortan los filtros del servidor; `diaEnBogota` da el día de Bogotá de un instante para comparar días. La excepción es `fechaDelEstudiante`, que sigue la zona de quien la lee.

##### `e2e/medidas-de-pantalla.ts`
Las seis mediciones de la matriz de 17 tamaños (`e2e/panel-responsive.spec.ts`): desplazamiento lateral, controles que se pisan, texto cortado, controles inalcanzables, zonas táctiles de 24 px y el ancho de la página en una pantalla grande. Cómo leen la página y por qué: `docs/ADMIN_PANEL.md` §13.6.bis.

#### Accesibilidad del panel (fase 5, 2026-09-22)

Lo que la fase 5 cambió en las piezas de arriba y en el marco del panel. El porqué completo, con las cifras de axe, está en `docs/ADMIN_PANEL.md` §13.

- **Colores de texto.** El texto secundario usa el token, no una opacidad: `text-ink-500`. Los estados llevan texto de nivel 700 —`text-danger-700`, `text-success-700`, `text-warn-700`—, que es la regla de píldoras del sistema de diseño. Las cuatro utilidades salen de un bloque `@theme inline` de `index.css` que apunta a las variables del sistema (`var(--ink-500)`…); el valor sigue viviendo en `:root`. Antes se escribían `text-(color:--ink-500)`, con 96 usos; la migración se verificó comparando el color computado de los 169 elementos afectados, sin una sola diferencia. Un fondo verde con texto blanco va en `--success-700`. `--ink-400` queda para placeholders, iconos y separadores.
- **`InfoHint`** tiene una caja real de 24×24 con el dibujo de 13 px centrado, y márgenes negativos para ocupar lo mismo que el dibujo. Los colores y su reacción al ratón **y al foco** viven en `.pista-info__circulo` (`index.css`).
- **`MetricCard`** con `onClick` ya no es un `<button>`. El botón es el título, y su `::after` cubre la tarjeta (`.tarjeta-metrica`, «botón estirado»): la ayuda deja de ser un control dentro de otro, el foco se dibuja en la tarjeta entera y la cifra y la explicación llegan como `aria-describedby`.
- **`DataTable`**: la cabecera de la columna de desplegar lleva texto solo para el lector (`sr-only`), no `aria-label`, porque axe exige texto propio en un `<th>`.
- **`AdminLayout`**: la primera parada del tabulador es `.saltar-al-contenido`, que lleva el foco a `<main id="contenido-principal" tabIndex={-1}>`.
- **`AdminHeader`** pone el título de la pestaña (`Página · Panel administrativo · Mabel IA`) a partir de la misma miga de pan, y la miga es `<nav><ol>` con enlaces. El efecto va antes del `return null` del componente, para no cambiar el orden de los hooks.
- **`UserDetailDrawer` y `StudentFilePanel`** son diálogos de verdad con `useDialogoModal`. La ficha de usuario se PAUSA mientras tiene un diálogo encima (cuarto parámetro, `pausado`): se apagan su Escape y su trampa, pero el foco no se toca, y al cerrar el de encima vuelve a su botón. Desactivarla, que era la forma anterior, devolvía el foco a la tabla de detrás. Las dos se nombran con su antetítulo (`aria-labelledby`), que no cambia; el título con el nombre de la persona se pinta «Cargando…» justo cuando entra el foco. Son `<div>`, no `<aside>`, porque ARIA no admite `role="dialog"` en un `<aside>`.
- **`Users`**: el correo de cada fila es un botón que abre la ficha, porque la fila no recibe el foco. «Asignar grupo» y «Acciones» son desplegables *disclosure*: sin `role="menu"`, que prometía navegación con flechas, y con Escape, que cierra y devuelve el foco al botón. Al elegir una opción, el foco pasa al botón del desplegable ANTES de cerrarlo: la opción pulsada desaparece, y el diálogo que se abre apuntaría si no al `<body>` como origen.
- **`index.css`** ya no tiene un reset de controles sin capa. Anulaba todas las utilidades de Tailwind puestas en botones y campos. No debe volver, y lo vigila `e2e/panel-accesibilidad.spec.ts`.

#### Primitivos de tabla / filtros / paginación

##### `DataTable.tsx`

> **Cambios del 2026-09-21.** Cuatro defectos que no se veían mirando la pantalla:
> - **Ordenar era imposible sin ratón.** El `<th>` llevaba `onClick` y `aria-sort` pero ni `tabIndex`, ni `role`, ni teclado. Ahora el encabezado ordenable es un `<button>` que hereda la tipografía de la celda, así que no cambia nada de lo que se ve.
> - **Ninguna tabla tenía `<caption>` ni `scope`.** La prop `titulo` pone un caption que se oye pero no se ve —el título ya está en el encabezado de la página—.
> - **Nueva prop `error`**: con ella la tabla CALLA en vez de pintar su mensaje de vacío. Las cuatro páginas hacen `rows={data?.items ?? []}`, así que tras un fallo se leía «Todavía no hay ninguna cuenta registrada» debajo del banner rojo.
> - **Aviso de desplazamiento horizontal**, medido con `ResizeObserver` sobre el contenedor y no con `window.resize`: el ancho de la tabla cambia sin que la ventana se entere al desplegar una fila, al cargar tarde las tipografías o con el cajón de navegación en móvil. (La barra lateral del panel es de 220 px **fijos** y no se pliega — la que sí lo hace, 268/60, es la del estudiante.)
Tabla genérica con sort por columna (click header) y filas expandibles.

```ts
interface DataTableColumn<T> {
  key: string
  header: string
  sortable?: boolean
  accessor: (row: T) => ReactNode
  className?: string
  sortValue?: (row: T) => string | number | null | undefined
}

interface DataTableProps<T> {
  columns: DataTableColumn<T>[]
  rows: T[]
  rowKey?: (row: T, index: number) => string
  onRowClick?: (row: T) => void
  renderExpanded?: (row: T) => ReactNode
  loading?: boolean
  emptyMessage?: string  // default "Sin resultados"
  toolbar?: ReactNode
}
```

Sort cíclico: none → asc → desc → none. Expanded rows con caret `▸/▾`. Maneja loading + empty internamente.

##### `FilterBar.tsx`
Wrapper card para grupos de filtros. Slot `children` para los controles + opcional botón «Quitar los filtros y ver todo» (hasta el 2026-12-02, «Limpiar filtros»; el texto es el del Manual de Usuario) en el lado derecho con icono X. Tag uppercase opcional `title` arriba.

```ts
interface FilterBarProps {
  children: ReactNode
  onReset?: () => void
  title?: string
}
```

##### `Pagination.tsx`
Paginación con selector de page size (default `[10, 20, 50]`) y "Mostrando N – M de T". Botones Anterior/Siguiente disabled al borde. Maneja `total === 0` correctamente.

```ts
interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  onPageSizeChange: (size: number) => void
  pageSizeOptions?: number[]
}
```

##### `MetricCard.tsx`
KPI card 16 px padding, label uppercase 10 px + value grande. Soporta `threshold` (green/yellow/red, dot + value color), `badge` y `hint`. `info` renderiza un `InfoHint` next to the label. Con `onClick`, el botón es el título y no la tarjeta: su capa `::after` la cubre entera, con hover border `mabel-300` + shadow brand, y así el `InfoHint` no queda dentro de otro control. La flecha de tendencia (`trend` y `TrendIcon`) **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-03): ningún llamador la pasaba.

```ts
interface MetricCardProps {
  label: string
  value: string | number
  threshold?: 'green' | 'yellow' | 'red'
  badge?: string
  hint?: string
  info?: string
  onClick?: () => void
}
```

##### `InfoHint.tsx`
Badge "i" circular 13/16 px con tooltip on hover/focus/click. Implementado como `<span role="button">` (NO `<button>`) para evitar nesting de `<button>` cuando se monta dentro de `<MetricCard>` que ya es button. Esc dismiss. Auto-flip al borde izquierdo si overflow del viewport.

```ts
interface InfoHintProps {
  text: string
  large?: boolean
  className?: string
}
```

#### Acciones de lifecycle de usuarios

##### `BulkActionModal.tsx`
Confirma acciones multi-usuario desde `/admin/users`: `disable | enable | delete`. Calcula preview client-side de eliminables vs skipped (admins, ya en estado, must-disable-first).

```ts
interface BulkActionUser {
  id: string
  email_masked: string
  display_name?: string | null
  role: string
  disabled_at: string | null
}

interface BulkActionModalProps {
  open: boolean
  action: AccionEnLote                       // 'disable' | 'enable' | 'delete', del contrato
  selected: BulkActionUser[]
  onClose: () => void
  onApplied: (response: ResultadoDeAccionEnLote) => void   // BulkUserActionResponse, del contrato
}
```

Reglas:
- `disable`: requiere `reason` ≥ 10 chars. Skip admins + ya disabled.
- `enable`: reverso. Skip admins + ya activos.
- `delete`: solo en disabled. Requiere tipear `CONFIRMAR` verbatim.

Tres paletas (`PALETTES`) — disable/delete usan danger, enable usa success.

##### `DisableUserModal.tsx`
Modal individual para deshabilitar 1 usuario. `reason` 10–500 chars. PATCH `/admin/users/:id/disable`. Maneja 403 (cuenta admin protegida), 409 (ya disabled). Toast success.

```ts
interface DisableUserModalProps {
  open: boolean
  userId: string
  onClose: () => void
  onDisabled: () => void
}
```

##### `EnableUserModal.tsx`
Mismo patrón con paleta success. Sin textarea (low-risk reversal). Muestra `previousReason` read-only si se pasa.

```ts
interface EnableUserModalProps {
  open: boolean
  userId: string
  userLabel?: string
  previousReason?: string | null
  onClose: () => void
  onEnabled: () => void
}
```

##### `UserDetailDrawer.tsx`
*Partido el 2026-11-03 (cambio `archivos-grandes`, A-7), de 1 005 a unas 590 líneas.* El cajón conserva la carga de la ficha, los cinco diálogos de acción, el menú del pie y la cabecera; el cuerpo de la ficha es `usuario/FichaDeLaCuenta.tsx`, y los átomos que vivían al final del archivo, `usuario/Section.tsx`, `Row.tsx`, `ActionButton.tsx`, `CohortField.tsx` y `siNo.tsx`. Código movido tal cual. (`RawUserDetail` se quedaba exportado desde el cajón; desde el 2026-11-03 la ficha es `FichaDeUsuario`, de `api/tipos.ts`, y el cajón no exporta ningún tipo.)

Ficha **única** del usuario (desde 2026-09-13; antes convivía con la página `/admin/users/:id`, retirada). Side panel deslizable que carga `GET /admin/users/:id` y no saca al admin de la tabla (preserva scroll/filtros/selección). Contiene:

- Lectura: identidad, estado, consentimiento (`consentLabels`), actividad y banderas de preferencias.
- Editor de **cohorte** (`PATCH /admin/users/:id/cohort`).
- Las tres acciones de **ciclo de vida** en el pie: `DisableUserModal`, `EnableUserModal` y `BulkActionModal` en modo `delete` con un solo usuario. Eliminar solo aparece si la cuenta ya está deshabilitada (verja de dos pasos, también exigida por el backend con 409); las **cuentas de personal** (`isStaffRole`: `admin` y `clinical_reviewer`) no exponen deshabilitar ni eliminar (anti lock-out).
- **Cambio de rol** (D-29): botón que abre `ChangeRoleModal` para conceder o retirar `clinical_reviewer`. Solo aparece si el rol actual es `student` o `clinical_reviewer` —nunca sobre una cuenta `admin`— y si la cuenta **no** está deshabilitada. El rol se muestra con `formatRole`, no en crudo.
- **Cambio de correo** (2026-09-19): botón que abre `ChangeEmailModal`, solo en cuentas de estudiante.

Tras deshabilitar el panel **no se cierra**: recarga y ofrece el siguiente paso. `onUserChanged` avisa al listado para refrescar tabla y cohortes.

Esc cierra, salvo cuando hay un modal encima (desmontarlo se llevaría la razón a medio escribir). Los modales se envuelven en un contenedor `z-index: 60` porque el panel vive en `z-index: 51` y su `z-50` propio los dejaría debajo. Patrón de cancelación: flag `cancelled` por petición, más comparación `data.id === userId`, para que los clicks rápidos entre filas no muestren el usuario equivocado.

```ts
interface UserDetailDrawerProps {
  userId: string | null       // null = panel cerrado; lo aporta `?user=` de la URL
  onClose: () => void
  onUserChanged?: () => void  // cohorte, estado o cuenta eliminada
}
```

##### `ChangeRoleModal.tsx`
Concede o retira `clinical_reviewer` (nuevo el 2026-09-14, D-29). **Hermano de `DisableUserModal`**: misma estructura, mismo mínimo de motivo y el mismo tratamiento de errores por código de estado, porque las dos son acciones administrativas sobre una persona que quedan escritas en la bitácora — que se comporten igual es deliberado.

Decide por sí mismo si concede o retira leyendo `currentRole` (`granting = currentRole !== 'clinical_reviewer'`), y el cuerpo dice en voz alta qué gana o qué pierde la persona: lo que reparte es el único privilegio del sistema que deja ver la identidad detrás de un evento de riesgo, así que el nombre del rol no basta. Motivo obligatorio de 10 a 500 caracteres (mismo contrato que el backend). El `PATCH /admin/users/:id/role` responde con la ficha completa ya actualizada, que se entrega por `onChanged` para que el panel se repinte **sin una segunda petición**. Mapea 404 / 403 / 409 a mensajes distintos, con el `detail` del backend cuando viene.

```ts
interface ChangeRoleModalProps {
  open: boolean
  userId: string
  userLabel: string        // nombre o email enmascarado
  currentRole: string      // decide si concede o retira
  onClose: () => void
  onChanged: (detail: FichaDeUsuario) => void
}
```

`FichaDeUsuario` es el alias de `api/tipos.ts` de la ficha del contrato (`UserAdminDetail`). Hasta el 2026-11-03 se llamaba `RawUserDetail`, se escribía a mano en `UserDetailDrawer` y el modal la importaba de allí con `import type` para no crear un ciclo; con el tipo en `api/`, ya no hay nada que esquivar, y la ficha de solo lectura de revisión clínica (`StudentFilePanel`) usa el mismo tipo en vez de su propia copia.

Al conceder, un recuadro avisa de que el rol solo se le da a una cuenta que ya existe, y remite a «Dar de alta a revisión clínica» para quien no la tiene (2026-10-17). Antes decía que había que pedir que se abriera el dominio del correo antes de que la persona se registrara. Desde ese día el servidor le avisa por correo a la cuenta de cada cambio.

##### `ChangeEmailModal.tsx`
Rectifica el correo de un estudiante (2026-09-19), hermano de `ChangeRoleModal`: motivo obligatorio de 10 a 500 caracteres y errores por código de estado. **Solo admite el dominio institucional** desde el 2026-10-17 (decisión 17b del PO, cambio `alcances-del-admin`). Lo comprueba con `useCorreoInstitucional` (2026-10-18, cambio `institucion-en-un-sitio`), contra los dominios que acepta el servidor (`GET /system-config/institution`, o los del archivo de la institución mientras no contesta), sobre lo escrito recortado y en minúsculas, como lo normaliza el servidor; los pide al abrir el diálogo, no al montarlo cerrado. En cuanto hay una arroba y no casa, el campo queda `aria-invalid`, describe el error («Tiene que ser un correo @academia.umb.edu.co.»; con dos dominios, «… @a o @b.»; en una región `aria-live="polite"` y no `role="alert"`, que sonaría en cada pulsación) y el botón no deja enviar. Hasta ese día un dominio de fuera solo mostraba un aviso amarillo. El servidor también lo rechaza (422). El cuerpo dice que se avisa a las dos direcciones. Pruebas: `components/admin/__pruebas__/cambio-de-correo-institucional.test.tsx` (un dominio) y `cambio-de-correo-con-varios-dominios.test.tsx` (dos: el segundo vale y el error nombra los dos; si la API falla, valen los del archivo).

##### `CreateReviewerModal.tsx`
«Dar de alta a revisión clínica» (2026-10-17, decisión 36 del PO). Lo abre el botón de la cabecera de `pages/admin/Users.tsx` y es hermano de `ChangeEmailModal` y `ChangeRoleModal`:
- pide correo (de cualquier dominio), nombre (2-100) y motivo (10-500), y repite la lista de lo que podrá hacer la persona con la misma redacción que `ChangeRoleModal` al conceder;
- `POST /admin/users/clinical-reviewers` responde `{id, invitation_sent}`; con `invitation_sent` el toast es de éxito, y sin él es un `warning` que dice que el correo no salió y que la persona puede usar «¿Olvidaste tu contraseña?»;
- después llama a `onCreated(id)`, con el que la página recarga el listado y abre la ficha (`?user=<id>`);
- errores por código: 409 con el `detail` del servidor (el correo ya tiene cuenta), 403, 422 por `formatApiError`, y el resto con un texto fijo;
- un solo `handleClose` con la guarda de `submitting` sirve para Escape, el fondo, la X y «Cancelar»;
- `maxHeight` con desplazamiento, porque con la lista es más alto que sus hermanos.

Prueba: `components/admin/__pruebas__/alta-de-revision-clinica.test.tsx`; está también en `components/__pruebas__/modales-son-dialogos.test.tsx`.

```ts
interface CreateReviewerModalProps {
  open: boolean
  onClose: () => void
  onCreated: (id: string) => void
}
```

##### `StudentFilePanel.tsx`
Ficha de consulta del estudiante detrás de un evento de seguridad (nuevo el 2026-09-14, D-29). Se abre desde el bloque de identidad de un evento y responde a la única pregunta que queda después de saber a quién contactar: qué conviene saber antes de escribirle. Carga `GET /admin/users/:id` y muestra identidad (correo real cuando el backend lo rellena, con caída a `email_masked`), cohorte, estado de la cuenta y actividad.

Es deliberadamente de **solo lectura**. `UserDetailDrawer` deshabilita, reactiva, elimina y cambia cohorte; nada de eso le corresponde a quien revisa por motivos clínicos, así que este panel **no comparte código** con aquel: replica su forma —ancho, fondo oscurecido, cierre con ESC— sin heredar sus acciones. Dos paneles que se parecen pero hacen cosas distintas es justo lo que se quiere aquí; fundirlos reabriría la puerta a que un rol ejecute lo que no le toca. Se monta **al nivel de la página**, nunca dentro de una fila desplegada de la tabla: el contenedor de `DataTable` recorta con `overflow: hidden` y el panel quedaría cortado por el borde de la fila.

```ts
interface StudentFilePanelProps {
  userId: string | null   // null = cerrado; un id abre y dispara la consulta
  onClose: () => void
}
```

#### Otros

##### `ExportCsvButton.tsx`
Botón "Exportar CSV". Hace `GET url` con `responseType: 'blob'`, descarga via anchor creado en DOM. `deriveFilename(url)` da `lastSegment-YYYY-MM-DD.csv` si no se pasa filename.

```ts
interface ExportCsvButtonProps {
  url: string
  params?: Record<string, string | number | boolean | undefined>
  filename?: string
  label?: string                 // default "Exportar CSV"
  variant?: 'primary' | 'secondary'
  disabled?: boolean
  onError?: (message: string) => void
}
```

`sanitizeParams` elimina `undefined | null | ''` antes de mandar.

##### `charts/BarChartWrapper.tsx`
Wrapper Recharts BarChart. Tema centralizado en `chartTheme.ts`. Soporta multiples bars con stackId.

```ts
interface BarSpec { key: string; label?: string; color?: string; stackId?: string }

interface BarChartWrapperProps {
  data: Array<Record<string, unknown>>
  bars: BarSpec[]
  xKey: string
  yLabel?: string
  height?: number             // default 260
  formatXAsDate?: boolean
  formatY?: (v: number) => string
}
```

##### `charts/LineChartWrapper.tsx`
Wrapper Recharts LineChart. Soporta `referenceLine` horizontal (e.g. 20 s SLA).

```ts
interface LineSpec { key: string; label?: string; color?: string }

interface LineChartWrapperProps {
  data: Array<{ date: string; value?: number; [k: string]: unknown }>
  lines: LineSpec[]
  yLabel?: string
  referenceLine?: number
  referenceLabel?: string
  height?: number             // default 260
  xKey?: string               // default 'date'
  formatY?: (v: number) => string
}
```

##### `charts/MetricLineWithReference.tsx`
Wrapper de `LineChartWrapper` que **siempre** dibuja la línea de referencia. Conveniencia para gráficas con umbral fijo (p.ej. latencia ≤ 20 s).

##### `charts/DonutChartWrapper.tsx`
Wrapper Recharts Pie/Donut. Gate `mounted` post-effect para evitar el warning `width(-1) height(-1)` de Recharts en el primer render dentro de flex/grid. Acepta `centerLabel` y `centerSubLabel` para anotar el hole.

```ts
interface DonutDatum { name: string; value: number; color?: string }

interface DonutChartWrapperProps {
  data: DonutDatum[]
  height?: number             // default 260
  centerLabel?: string
  centerSubLabel?: string
}
```

##### `charts/chartTheme.ts`
Constantes compartidas (`CHART_PALETTE`, `CHART_AXIS_STROKE`, `CHART_GRID_STROKE`, `AXIS_TICK_STYLE`, `TOOLTIP_*_STYLE`) + `formatDateTick(date)`.

### Settings overlay (`components/settings/` + `primitives/`)

#### `Settings.tsx` y sus cuatro pestañas (2026-11-03, cambio `archivos-grandes`, A-10)
El diálogo de Ajustes no es una ruta (`/settings` redirige a `/home`): lo abre `StudentLayout` con `openSettings(tab?)`. Vivía en la carpeta `pages/` con sus cuatro pestañas dentro (1 174 líneas); ahora `Settings.tsx` es el marco —estado de los interruptores, guardado automático, trampa de foco, Escape y sub-modales— y cada pestaña es un archivo hermano: `PrivacidadSection.tsx`, `VoiceSection.tsx`, `CuentaSection.tsx` y `ArcoSection.tsx`, más `CloseButton.tsx`. Tres hooks de `hooks/` sacan lo que tenía un recorrido propio: `useHistorialYAlcance` (el interruptor «Guardar historial», el diálogo de confirmación y el alcance del consentimiento que lee), `useVistaPreviaDeLaVoz` («Probar voz») y `useDesplazamientoDeAvisos` (aparta los avisos de la tira de pestañas en móvil). En ese cambio nada de lo que se ve cambió.

**La cabecera y el resumen de la cuenta** (2026-12-02, por decisión del equipo de desarrollo). En escritorio la cabecera del contenido ya no es una miga de pan «Ajustes / Cuenta»: lleva el título y la descripción de la sección, y mide lo mismo que la del menú (`min-height: 84px`, `@media not all and (max-width: 768px)`), así que sus líneas quedan alineadas. El diálogo pasó de 1100 a 980 px y el contenido ocupa todo el ancho (antes tenía un tope de 580 px). El menú termina con `ResumenDeLaCuenta.tsx` (iniciales, nombre y correo; el mismo `Avatar` y `getInitials` de la barra lateral). Los textos de cada sección —título, subtítulo del menú y descripción— salen de `textosDeAjustes.ts` (`TEXTO_DE_SECCION`), que leen el menú, la cabecera y el `SectionHeader` de cada pestaña; en escritorio esa copia se oculta y en el móvil, donde la cabecera no se muestra, es la que se ve. El móvil no cambia. Lo fija `settings/__pruebas__/cabecera-de-ajustes.test.tsx`.

#### `ChangePasswordModal.tsx`
Modal con campos current/new/confirm y las reglas a la vista (`PasswordRules`: las cuatro del backend —8+ chars, mayúscula, dígito, símbolo— más «Distinta de tu contraseña actual», propia de este diálogo). Toast + `useAuthStore` no se desloguea (cambio in-place). Lo montan `Settings`, para el estudiante, y `AdminLayout`, para el personal (2026-10-13).

Tres cosas cambiaron con su llegada al panel (2026-10-13):
- **Solo existe mientras está abierto.** `ChangePasswordModal` devuelve `null` cerrado y, abierto, pinta `ChangePasswordDialog`, que es quien guarda el estado. Antes el componente seguía montado al cerrarse y conservaba las contraseñas tecleadas y canceladas: quien lo reabriera las encontraba en sus campos, a un clic del ojo que las enseña. En el panel, además, sigue montado toda la sesión.
- **Con una petición en curso no se cierra** (`handleClose`, que mira `saving` y `enviando`), ni con Escape ni con el fondo, y «Cancelar», «Volver» y la × se apagan: la petición se quedaría sin sitio donde decir que falló. Las dos llevan plazo (`PLAZO_DE_LA_PETICION_MS`, 30 s): el cliente no lo pone por su cuenta, y sin él una red que no contesta dejaría el diálogo abierto hasta recargar.
- **La contraseña actual incorrecta es un 403.** El servidor respondía 401, y el interceptor de `api/client.ts` lo tomaba por sesión caducada: borraba el token y abría «Sesión expirada» encima del aviso del diálogo. Es la decisión D6 de `openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, adelantada. Tests: `settings/__pruebas__/cambio-de-contrasena.test.tsx`, con el cliente de verdad, y `e2e/contrasena-actual-incorrecta.spec.ts`, contra el servidor.

**Guarda el token nuevo** (2026-10-17, SEG-07): cambiar la contraseña cierra todas las sesiones de la cuenta, también la del token con que se pidió. El servidor devuelve uno nuevo para este dispositivo (`access_token`, con la versión de sesión nueva y el vencimiento del anterior), y el diálogo lo guarda con `authStore.setToken` antes de avisar y cerrarse; sin él, la petición siguiente sería un 401 y la persona saldría justo después de cambiarla. Si la respuesta no trae token (un servidor anterior), conserva el que había. Los demás dispositivos de la cuenta ven «Sesión expirada» en su siguiente petición. Tests: `cambio-de-contrasena.test.tsx` («tras cambiarla, el dispositivo guarda el token nuevo» y «si la respuesta no trae token, conserva el que tenía») y, con dos navegadores, `e2e/cambio-de-contrasena.spec.ts`.

**«¿No la recuerdas?»** (2026-09-23, pedido del PO): junto a «Contraseña actual». Tres vistas en el mismo diálogo —`formulario`, `enlace` (a qué correo irá, con el de la sesión de `useAuthStore`) y `enviado` (revisa el correo, spam, la sesión sigue abierta)—. Usa `POST /auth/forgot-password`, el mismo envío que la pantalla del inicio de sesión; un 429 (R-4) enseña cuánto esperar. El foco va al título de cada vista y, al pulsar «Volver», regresa al enlace. Si la contraseña actual es incorrecta, el aviso señala esta salida. Tests: `settings/__pruebas__/contrasena-olvidada-desde-ajustes.test.tsx`.

#### `ConfirmHideHistoryModal.tsx`
Modal del toggle "Guardar historial" → OFF (Ley 1581 art. 4 lit. g + Decreto 1377 art. 5: dice lo que va a pasar antes de pedir la confirmación). **Desde el 2026-11-01 lo decide lo que dice el servidor** (`al_apagar_historial` en `GET /users/me/consent-status`, el mismo método con que `toggle-off` lo hace), no el alcance: ese solo llega con estado `ok`, y con una versión nueva publicada el diálogo anunciaba un borrado que el servidor no hacía. Ajustes lo pide cada vez que se abre, «comprobando» hasta que responda, y una respuesta vieja no pisa a una nueva. Y lo refresca tras reducir el alcance (`RevokeConsentModal.onAlcanceReducido`). Para un lector de pantalla, lo que va a pasar es la descripción del diálogo (`aria-describedby`), porque el foco entra directo al campo, y esa descripción es una región viva que anuncia el resultado de la comprobación. Nombra el alcance con el título que el estudiante eligió en el consentimiento (`constants/alcanceDelConsentimiento.ts`, compartido con `Consent.tsx`) y no con el código (DEF-05). **Desde el 2026-10-17 (P06) dice lo que hará el servidor** (`HistoryService.apply_history_toggle_off`), en tres variantes: **ocultar** (consentimiento que permite conservar): salen de la barra lateral, la universidad las conserva, los mensajes nuevos no se guardan, al reactivarlo no vuelven, y «Borrar conversaciones» en Mis datos las borra de verdad, también las ocultas; **borrar** (`solo_uso` o sin consentimiento): las frases aprobadas de «Borrar todas mis conversaciones» (`constants/textosDelHistorial.ts`, compartido con `DeleteHistoryModal`) y «No se puede deshacer.»; **sin saber** (prop `comprobacion` = `comprobando` o `fallo`): lo dice y no deja confirmar, y Ajustes vuelve a pedir el consentimiento al apagar el historial si la primera consulta falló. Requiere escribir CONFIRMAR. Esc cierra. Prueba `settings/__pruebas__/ocultar-historial.test.tsx`.

```ts
interface Props {
  open: boolean
  scope: string | null // solo para nombrarlo, con un consentimiento vigente
  alApagar?: 'soft_hide' | 'hard_delete' | null // lo que hará el servidor: decide la variante
  comprobacion?: 'comprobando' | 'fallo' | 'lista'
  onCancel: () => void
  onConfirm: () => void
  submitting: boolean
}
```

#### `DeleteAccountModal.tsx`
Confirmación de `DELETE /users/me`. Requiere tipear `ELIMINAR`. Tras éxito pasa por `logout()` del store —la misma salida que «Cerrar sesión»: reinicia el store, borra el token y el usuario y vacía las cachés de la API del navegador—, borra el borrador del chat y navega a `/`. Hasta el 2026-10-17 solo vaciaba `localStorage` y el store seguía con sesión. Las guardas de ruta mandan entonces a `/login`, como «Salir» de `Consent`. Toast solo en error. Tests: `__pruebas__/eliminar-cuenta.test.tsx`.

#### `DeleteHistoryModal.tsx` (2026-10-17)
«Borrar todas mis conversaciones» (Ajustes → Mis datos; `sesion-y-cabeceras`, D11). Props: `open`, `onClose`, `onDeleted`. Diálogo con `useDialogoModal` (en pausa mientras borra: `Esc`, la X, «Cancelar» y el fondo no cierran a media petición), `aria-labelledby` al título «Borrar todas tus conversaciones» y `aria-describedby` al texto que aprobó el PO: lo que se borra, lo que se conserva y «No se puede deshacer.». Pide escribir `CONFIRMAR` en el campo «Escribe CONFIRMAR para continuar» (exacto; la palabra de borrar la cuenta, `ELIMINAR`, no vale). «Borrar todo» llama `DELETE /users/me/messages` con `{confirmation: 'CONFIRMAR'}` y, si el servidor responde bien: `purgarCachesDeLaApi()`, vacía el chat en memoria con `useChatStore.getState().vaciarHistorial()`, avisa con un toast («Se borraron N conversaciones.»; «Se borró 1 conversación.»; «No había conversaciones que borrar.»), llama a `onDeleted` (Ajustes se cierra) y navega a `/home`. Si falla, error en un toast y no se limpia nada. Lo monta `Settings.tsx` y cuenta como sub-modal (`anySubModalOpen`). Tests: `pages/__pruebas__/supresion-del-historial.test.tsx` y `e2e/supresion-del-historial.spec.ts` (con una cuenta creada para la prueba y axe sobre el diálogo).

#### `RevokeConsentModal.tsx`
Dos rutas en un modal: **reduce-scope** (downgrade a `solo_uso`, mantiene la sesión) y **revoke** (`PATCH /consents/current action=revoke`, limpia auth y navega a `/consent-required`).

```ts
interface RevokeConsentModalProps {
  open: boolean
  onClose: () => void
  currentScope: string
}
```

#### `ArcoExportModal.tsx`
Modal de exportación ARCO (Ley 1581). `GET /users/me/export` formato JSON inline + opción de descargar JSON o CSV (separate endpoint `format=csv`, `responseType: 'blob'`). **Lo que se pinta es para quien lo lee** (2026-10-17, DEF-04): cada dato rotulado en español (Correo, Nombre, Rol, Cuenta creada; Participación con el nombre del alcance que el estudiante eligió, Aceptado el, Revocado el, Versión; Guardar historial, Idioma, Check-in al empezar, Modo de conversación y los tres interruptores de voz, con el valor que se aplica si falta la clave; Conversaciones, Mensajes, Reportes que hiciste), fechas largas («17 de octubre de 2026»), «Sí», «No» o «—». Antes enseñaba las claves internas, fechas ISO y el JSON de `accessibility`. La voz elegida (`tts_voice`) solo sale si una cuenta guardó alguna, rotulada «ya no se usa» (decisión 24). Un dato que el servidor añada sin nombre aquí se pinta con su clave: el derecho de acceso no admite que algo guardado no se vea. **El archivo que se descarga conserva las claves y los valores tal cual.** Los dos botones de descarga van en una fila que baja a dos cuando no caben (`flex-wrap`, 120 px cada uno): a 320 px «Descargar CSV» se salía por la derecha y el diálogo se desplazaba de lado (matriz de la decisión 51, 2026-10-18). Prueba: `components/settings/__pruebas__/mis-datos-legibles.test.tsx`.

#### Primitivos `primitives/`

- ~~**`Card.tsx`**~~ — **retirado el 2026-09-27** (`limpieza-previa`, MUE2-03): `Settings.tsx` lo importaba y no lo pintaba en ningún sitio. Los grupos de los paneles son `SettingsGroup`.
- **`Input.tsx`** — input para overlay Settings (lo usan también Login, Register, ResetPassword y ForgotPassword). Border focused `mabel-500` + ring glow. Slots `prefix`/`suffix`. Toggle ojo en type `password`. Error message `danger-600` debajo. Desde el 2026-09-14 **acepta `autoComplete?: string`** y lo reenvía al `<input>` nativo, para poder decirle al gestor de contraseñas del navegador cuál es el campo de usuario y cuál el de contraseña. ⚠️ **Ningún llamador la pasa todavía**: la prop existe y funciona, pero el prefill cruzado del login que motivó el cambio sigue sin corregirse hasta que Login/Register/ResetPassword la usen.
- **`PrimaryButton.tsx`** — CTA mabel-600 → mabel-700 hover. Icon slot left. 10×18 padding, radius 10, 13.5 px / 600.
- **`SecondaryButton.tsx`** — outline `info-600`, blanco bg.
- **Piezas comunes de los paneles (2026-09-15)** — `SettingsGroup.tsx`, `SettingsRow.tsx`, `Interruptor.tsx` y `settings.css`. Tres niveles, cada uno con un solo estilo: panel (`SectionHeader`), grupo (`SettingsGroup`: `<section>` nombrada por su `<h3>` y tarjeta con borde `--ink-200`; tono `peligro` solo para lo irreversible) y fila (`SettingsRow`: etiqueta y ayuda a la izquierda, control a la derecha, `debajo` para un campo a todo el ancho, `anidada` para lo que depende de la fila anterior —sangría y línea a la izquierda en vez de opacidad—; por debajo de 480 px, una fila con ayuda y un botón baja el botón bajo el texto —junto a él dejaba la ayuda en una columna de ~160 px—, mientras que los interruptores se quedan a la derecha). `Interruptor` es solo el interruptor (`role="switch"`, foco visible con `--ring-mabel`, y una capa invisible `::before` que lleva su zona pulsable a 28 px de alto sin agrandar el dibujo — WCAG 2.5.8 pide 24×24 y el dibujo mide 40×22); `Toggle` lo usa por dentro. `SecondaryButton` pasó de azul `--info-600` a contorno neutro, con tono `peligro`. Todo con tokens `--space-*`, `--text-*` y `--r-*`. Motivo: cada panel se resolvía a su manera y nada usaba los tokens; el PO lo describió como «puesto por poner».
- **`SectionHeader.tsx`** — title 22 px bold + desc 14 px ink-500. Margin-bottom 28.
- **`SettingsNavItem.tsx`** — row del sidebar Settings con icon chip 34×34 (`ink-100` inactive / `mabel-100` active), title + subtitle, hover ink-100, active mabel-50/mabel-700. **En el móvil (≤ 768 px), cuatro columnas** (P07, 2026-10-17): icono de 30 px encima y nombre debajo, sin la descripción, en una rejilla de cuatro columnas iguales que cabe entera a 320 px (`.settings-nav-list` y las clases `settings-nav-icono`, `settings-nav-texto` y `settings-nav-title` en `index.css`; los estilos en línea no se pisan desde un `@media` sin ellas). Eran píldoras en una fila que se deslizaba, y a 390 px «Mis datos» quedaba cortada por el borde. Pruebas `settings/__pruebas__/pestanas-en-el-movil.test.tsx` y `e2e/ajustes-navegables.spec.ts` (320, 375 y 768: las cuatro enteras, columnas iguales, icono encima, sin deslizar).
- ~~**`SaveBar.tsx`**, **`SettingsField.tsx`** y **`Toggle.tsx`** (variante de Ajustes)~~ — **retirados el 2026-10-17** (`pulido-del-estudiante`): solo los usaba la sección latente de Accesibilidad, que se fue con las decisiones 25 y 49.

### Auth (`components/auth/`)

#### `AuthShell.tsx`
Wrapper split-panel para Login/Register/ForgotPassword/ResetPassword/Consent.

```ts
interface AuthShellProps {
  side: ReactNode               // hero copy izquierda
  children: ReactNode           // form derecha
  wide?: boolean                // max-w 640 (legal/onboarding) vs 420
  compactHero?: boolean         // left panel ~42% en vez de 50/50
}
```

LEFT (desktop only, hidden < md): gradient `mabel-700 → 600 → 800` con círculos decorativos, brand row arriba, `side` centrado, disclaimer lock abajo. RIGHT: bg blanco, form centrado. Mobile: el LEFT colapsa a un header strip con brand mark, que desde el 2026-10-17 es un `<header>` (DEF-22: como `div` quedaba fuera de cualquier región, axe `region` en 18 pantallas). En las pantallas que lo usan, el `<h1>` es el título del formulario y el lema lateral es un `<p>`, porque la columna lateral no se pinta en el móvil (DEF-23, Consent, ConsentRejected, ConsentRequired y Onboarding; Login y las demás ya lo hacían). Prueba: `pages/__pruebas__/entrada-en-el-movil.test.tsx`. `overflowX: hidden` (no `overflow: hidden`) para que el scroll vertical funcione en mobile cuando el form es más alto que el viewport.

**Mabel en la entrada** (P08b, pedida por el PO el 2026-10-17 en lugar de la P08 original, que pasaba la entrada a papel): se queda el rojo UMB y se suma Mabel, decorativa (`aria-hidden`), con las mismas capas de `public/avatar/capasAvatar` (`auth/RetratoDeEntrada.tsx`). En escritorio, `LaminaDeMabel`: una hoja de papel (`--ink-50`) con Mabel de cuerpo entero y su nombre al pie, prendida con una cinta al panel rojo y girada 2,5°, **en el flujo** encima del lema (flotando, nada impedía que lo pisara en un portátil bajo); solo con `min-height: 760px`, para que no alargue la página. En el móvil, `CirculoDeMabel`: su cara (`MabelPortrait`, 80 px con un borde blanco) asoma 44 px por el borde inferior de la franja roja, a la derecha; fuera con el móvil girado (`max-height: 500px`). El `<main>` del móvil arranca a 136 px (antes 88, lo que medía la franja) para que el círculo no tape nada en reposo, y `body` lleva el mismo `scroll-padding-top`: al subir con el tabulador por el registro, el campo enfocado quedaba detrás de la franja. Las capas van con `loading="lazy"` y prioridad baja: en el móvil la lámina no se pinta y no se descarga, y lo descargado sirve luego en Inicio. Clases en `index.css` («La entrada con Mabel»). Prueba `auth/__pruebas__/entrada-con-mabel.test.tsx`; medido sin solapes en las 17 medidas de la decisión 51. **Centrada, y encima del título** (2026-10-18, dos peticiones del PO): la lámina va centrada en el panel rojo (antes, a la derecha) y el círculo del móvil, centrado en la franja (antes, a la derecha); y en escritorio, con el mismo alto que la lámina (`min-height: 760px`), `RetratoDeBienvenida` pone su cara en un círculo de 96 px encima del título de la portada, de «Iniciar sesión» y de «Recuperar contraseña», con el título y su entradilla centrados (`.entrada-encabezado`): un retrato centrado sobre un título a la izquierda quedaba cojo. Cabe sin desplazar a 1366 × 768 (la portada, del retrato a la nota de la tesis; «Iniciar sesión», hasta «Crear cuenta nueva»). No va en el registro (a 1366 × 768 bajaría «Crear mi cuenta» de 732 a unos 840 px, fuera de la pantalla), en el consentimiento ni en el onboarding (largos, con la acción ya fuera), ni en las páginas de aviso (consentimiento requerido o rechazado, enlace no válido), que ya llevan su icono centrado encima del título. En el móvil no se repite: ya asoma el círculo. Pruebas en `auth/__pruebas__/entrada-con-mabel.test.tsx` (10). **Sin círculo, con el escudo y mitad y mitad** (2026-11-02, decisión 79 del PO): su cara en un círculo sale de todas las pantallas, en la franja del móvil y encima del título; en su sitio, encima del título, va el escudo de la institución (`auth/EscudoDeBienvenida.tsx`, 72 px, decorativo, solo en escritorio y con `min-height: 760px`), y en el móvil la franja ya lleva el suyo. El `<main>` del móvil vuelve a arrancar a 88 px, lo que mide la franja. La portada, «Iniciar sesión», el registro y las dos pantallas de la contraseña reparten la pantalla mitad y mitad (sin `compactHero`); el consentimiento y el onboarding conservan el panel al 42 %, porque su columna lleva un documento largo. Quedan `LaminaDeMabel` en el panel rojo y su prueba. **Una polaroid** (2026-11-02, petición del PO): la lámina pasa a ser una foto instantánea, con el marco estrecho arriba y a los lados y ancho abajo, la foto en una ventana de papel fotográfico (viñeta, sombra interior y brillo; Mabel cortada a medio cuerpo, sin la máscara que la desvanecía), el nombre en cursiva e inclinado en el borde ancho, y la cinta con trama y extremos rasgados (`.entrada-lamina__foto`).

#### `PasswordRules.tsx`
Nuevo el 2026-09-14 (fase 4). Las **cuatro** reglas de contraseña a la vista desde el principio, compartidas por `Register`, `ResetPassword` y `ChangePasswordModal`. Antes cada formulario anunciaba solo «Mínimo 8 caracteres» y el servidor revelaba las otras tres **de una en una** (arreglas la longitud → «falta 1 mayúscula» → «falta 1 número» → …): registrarse costaba cinco intentos.

```ts
interface PasswordRule { label: string; ok: boolean }
function passwordRules(pw: string): PasswordRule[]      // las 4 del backend, en orden
function passwordMeetsRules(pw: string): boolean        // gate del submit
interface PasswordRulesProps { password: string; extra?: PasswordRule[]; showErrors?: boolean }
```

**Contrato con el backend**: `passwordRules` es el espejo exacto de `validate_password_strength` (`backend/app/schemas/auth.py`), repetido idéntico en `RegisterRequest`, `ResetPasswordRequest` y `ChangePasswordRequest` — ≥8 caracteres, 1 mayúscula, 1 dígito, 1 carácter no alfanumérico. Si cambia una de las dos partes hay que cambiar la otra, o la pantalla promete lo que el servidor rechaza.

Detalles: la barra de fuerza tiene **un segmento por regla** (no un porcentaje abstracto), así que «me falta un tramo» y «me falta esta regla» son el mismo dato. `extra` añade reglas propias de una pantalla (p. ej. «distinta de la actual», que vive en `AccountService` y no en el schema) y **no** cuenta para la barra. `showErrors` pinta en rojo lo pendiente solo tras un intento fallido — abrir un registro con cuatro avisos rojos es hostil. El estado de cada regla va en `aria-label`, no en un `aria-live`: anunciarlo en cada pulsación convertiría el lector de pantalla en ruido.

### UI primitivos (`components/ui/`)

- **`Toast.tsx`** — los avisos. Desde el 2026-09-17 es una región viva (`role="status"`, `aria-live="polite"`) y **el contenedor se pinta siempre, también vacío**: una región que nace junto a su contenido no anuncia el primer mensaje, y todo el modelo de «los cambios se guardan solos» de Ajustes se comunica por aquí. Además `pointer-events: none` en el contenedor y `auto` en cada tarjeta —antes la caja entera se comía los toques aunque no tapara nada—, la × con nombre accesible y 24 px de zona pulsable, y un `--desplazamiento-aviso` que Ajustes publica mientras está abierto para no taparle las pestañas en móvil. Desde el 2026-10-17 (`pulido-del-estudiante`): arranca bajo la cabecera real de la página, el mayor de `--header-height` (+ notch) y `--borde-cabecera-de-pagina`, que publica `SessionHeader` (DEF-01: en el móvil la cabecera medía 105 px y el aviso tapaba el SOS); e iconos de `lucide-react` en lugar de glifos (DEF-18). Tests: `components/ui/__pruebas__/aviso-bajo-la-cabecera.test.tsx` y `e2e/aviso-sobre-sos.spec.ts`.
- **`Scrollable.tsx`** — cuando recibe `ariaLabel` y no le pasan `role`, declara `role="region"`: un `div` a secas no admite nombre accesible, y axe lo marcaba como atributo prohibido en el consentimiento. Quien ya pasa su propio rol (el buscador con `listbox`, la navegación admin) manda.
- **`ConfirmModal.tsx`** — modal genérico de confirmación: título, mensaje, «Cancelar» y el botón de confirmar en rojo. La variante `verification`, que pedía teclear `ELIMINAR` antes de confirmar, **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-03): ningún llamador la usaba. **Es un diálogo de verdad desde el 2026-09-17**: `role="dialog"` + `aria-modal` + `aria-labelledby` al título, el foco entra al abrirse y vuelve a su origen al cerrarse, Escape cancela y el tabulador circula dentro. Se pinta con `createPortal` colgando de `document.body`, y esa es la parte que de verdad importa: el chat y el modo voz envuelven su contenido en `.mode-enter`, cuya animación deja aplicado un `transform`, y un ancestro con `transform` se convierte en el marco de referencia de los `position: fixed` que cuelgan de él. Medido en producción el 2026-09-17: la capa empezaba en x=268 —justo después de la barra lateral— en vez de cubrir la pantalla, así que la lateral quedaba pulsable con el modal abierto y en móvil el cajón se abría encima. Subir el `z-index` (60) no arreglaba nada de eso. El foco vuelve al botón «Más opciones», que `SessionHeader` enfoca antes de abrir la confirmación porque el ítem del menú que la dispara se desmonta con él. Antes no tenía nada de esto y con el teclado se recorría la página de detrás.
  ```ts
  interface ConfirmModalProps {
    open: boolean
    title: string
    message: string
    confirmLabel?: string
    onConfirm: () => void
    onCancel: () => void
  }
  ```
- **`ConnectionError.tsx`** — pantalla "Sin conexión" con retry automático y backoff `[3, 6, 12, 24, 30]` s + retry manual.
  ```ts
  interface ConnectionErrorProps { onRetry: () => void }
  ```
- **`ErrorBoundary.tsx`** (nuevo el 2026-09-14, fase 4) — **la única barrera de errores de la aplicación**; hasta ahora no había ninguna, así que cualquier excepción de renderizado desmontaba el árbol entero y dejaba la pantalla en blanco, barra lateral incluida, sin más salida que recargar. Se reprodujo con **una sola tecla** en el filtro «Actor» de la bitácora: el 422 de FastAPI trae `detail` como array de objetos, el frontend lo tipaba `string` y React lanzaba «Objects are not valid as a React child».
  ```ts
  interface ErrorBoundaryProps { children: ReactNode; resetKey?: string }
  ```
  Componente de clase (`getDerivedStateFromError` + `componentDidCatch`); pinta un `role="alert"` a pantalla completa con «Reintentar» (limpia el estado) y «Recargar la página». `componentDidCatch` solo escribe en consola: no hay telemetría y un stack de esta aplicación puede arrastrar datos de salud mental. **`resetKey` es lo que lo separa de un cartel permanente**: al cambiar, la barrera se rearma. Cableado en `App.tsx` mediante `RoutedErrorBoundary`, que pasa `useLocation().pathname` como `resetKey` y envuelve `<Routes>` — dentro de `BrowserRouter` porque `useLocation` lo exige, y fuera de `Routes` para cubrir también lo que se rompa en un guardia o en un layout.
- **`EmptyState.tsx`** — empty state genérico (icon emoji string, title, description, opcional action).
  ```ts
  interface EmptyStateProps {
    icon: string
    title: string
    description: string
    action?: { label: string; onClick: () => void }
  }
  ```
- **`Field.tsx`** — wrapper label + descripción + control. `vertical` toggle entre row layout y stacked.
- **`MabelLogo.tsx`** — SVG circular "M" del prototipo. `size` (default 28), `color` (default `currentColor`).
- **`Markdown.tsx`** — micro-renderer inline-only. Soporta `**bold**`, `` `code` ``, `[label](url)` con `SAFE_URL_RE = /^(https?:\/\/|mailto:)/i`. Sin headings/listas; los párrafos se separan por `\n\n` en el wrapper que llama. (Ver source para la API completa de `MarkdownProps`.) **Memorizado con `memo`** desde el 2026-11-02 (E-5): `Chat` repinta el hilo con cada token de la respuesta, y sin `memo` cada mensaje terminado de Mabel volvía a pasar por el tokenizador (21 análisis por token en un hilo de 20 mensajes; ahora 1, el de la burbuja en curso). Es el único componente que no es `export default function`: se exporta `memo(Markdown)`. Prueba: `pages/__pruebas__/hilo-durante-el-streaming.test.tsx`, que cuenta los análisis y comprueba que la burbuja en curso muestra cada token.
- ~~**`Segmented.tsx`**~~ — **retirado el 2026-10-17**: solo lo usaba la sección latente de Accesibilidad (decisión 25). El check-in tiene su propia copia local.
- **`SessionExpiredModal.tsx`** — modal de sesión expirada con icono Clock + CTA «Iniciar sesión» (hasta el 2026-10-17 decía «Ir al login», DEF-19). El cuadro lleva `dialogo-sin-anillo`: enfocado como contenedor no dibuja el anillo azul del navegador; su botón sí dibuja el suyo. Es el mismo en el panel. Prueba: `components/ui/__pruebas__/sesion-expirada.test.tsx`. Se dispara desde el interceptor 401 de `api/client.ts` vía `setOnSessionExpired`.
  ```ts
  interface SessionExpiredModalProps { open: boolean; onLogin: () => void }
  ```
- **`Skeleton.tsx`** — 3 helpers: `SkeletonCard`, `SkeletonChat`, `SkeletonText`.
- **`Slider.tsx`** — range slider custom con track + fill `mabel-600` + thumb circular con glow. `useId` para asociar label.
- **`SosButton.tsx`** — pill rojo "SOS" para insertar inline en headers (variant `inline`) o fixed top-right (variant `floating`) en páginas sin header. **Reemplaza** al FAB bottom-right (`SosFab` queda como legacy).
  ```ts
  interface SosButtonProps {
    onClick: () => void
    variant?: 'inline' | 'floating'
    style?: CSSProperties
  }
  ```
- **`SosFab.tsx`** — FAB legacy bottom-right 56 px blanco con borde `danger`. Se mantiene para compat; en producción debería estar reemplazado por `SosButton`.
- **`Toast.tsx`** (`ToastContainer`) — render del `useToastStore`. Posición fixed arriba a la derecha, bajo la cabecera de la página (ver arriba), 4 tipos `success | error | info | warning` con iconos de `lucide-react` y los colores de `estilosDeAviso.ts`. Auto-dismiss tras 5 s (lógica en el store).
- **`Toggle.tsx`** — switch genérico `role="switch" aria-checked`. Track `mabel-600` / `ink-300`. Thumb 20 px desliza 22 px.
- **`EscudoDeLaInstitucion.tsx`** — El escudo de la institución como PNG: `INSTITUCION.escudo.color` (por defecto) o `.blanco` (`variant="blanco"`, para fondos de marca como el panel de `AuthShell`), con el texto alternativo «Escudo <nombre largo>» (`textoAlternativoDelEscudo()`), o `alt=""` si es decorativo. No escribe ninguna ruta ni nombre: cambiar de institución es cambiar `escudo` en el archivo. Sin wrapper circular. Trade-off: bajo 28 px la palabra que lleva el escudo debajo de la silueta se vuelve ilegible, solo la silueta sobrevive. Se llamaba `UmbAvatar` hasta el 2026-11-02; su prop `variant` valía `red | white` y hoy vale `color | blanco`, las claves de `INSTITUCION.escudo`. Pruebas: `components/ui/__pruebas__/escudo-de-la-institucion.test.tsx`.

## Hooks personalizados (`hooks/`)

### `useMediaQuery`

```ts
export default function useMediaQuery(query: string): boolean
```

Suscripción reactiva a una media query (lee el valor sincrónicamente en el primer render). Se usa para **desmontar** en móvil piezas caras (el panel del avatar del chat) y para el header compacto (`compact` del chip, «Modo voz» solo icono).

### `useSpeechRecognition`

```ts
export default function useSpeechRecognition({ lang = 'es-CO', onFinalTranscript }): {
  isListening: boolean
  transcript: string          // final + interim combinados
  error: string | null        // mensajes en español por código de error
  isSupported: boolean        // window.SpeechRecognition || webkitSpeechRecognition
  startListening: (opciones?: { silenciosoSiNoHayVoz?: boolean }) => boolean
  stopListening: () => void
  abortListening: () => void
}
```

Wrapper de la Web Speech API (`SpeechRecognition`). `continuous=false`, `interimResults=true`, `maxAlternatives=1`. Entrega **un solo** transcript final por pulsación vía `onFinalTranscript` (guard `deliveredRef`), cancela `speechSynthesis` al empezar a escuchar y aborta en unmount. Sustituyó a `useAudioRecorder` + `POST /asr/transcribe` el 2026-09-06. Con `silenciosoSiNoHayVoz`, el error `no-speech` no se reporta: lo usa la escucha continua del modo voz al reabrir el micrófono por su cuenta, donde que el estudiante no hable no es un error sino no tener nada que decir (2026-09-15).

Usado por `Voice.tsx`, `Chat.tsx` (mic del Composer) y `Home.tsx`. **Limitación**: en Firefox `isSupported=false`; en Chrome el reconocimiento es remoto (sin offline).

### `useElapsedSeconds`

```ts
export default function useElapsedSeconds(active: boolean): number
```

Cuenta segundos desde que `active` se vuelve `true`. Granularidad 500 ms interval. Tiene **grace period de 600 ms**: si `active` flickea `true→false→true` dentro de la gracia (SSE reconnect breve o React 18 Strict Mode doble-invoke), preserva el `startRef` original. Sin esto el counter se reseteaba visualmente y el `streamingStatusText` retrocedía de "despertando…" a "pensando…" a mitad del wait.

Limpieza: clear interval + marca `lastDeactivateRef` en `performance.now()`.

Desde el 2026-09-26 Chat y Voz no lo llaman directamente: lo usa `useEsperaDelModelo`, que le añade el perfil de espera y la etapa que no retrocede.

### `useEsperaDelModelo`

```ts
export default function useEsperaDelModelo(opciones: {
  activa: boolean              // hay una espera en curso
  estadoDelModelo: LlmStatus   // useLlmPrewarm().status
  sinPrimeraPalabra: boolean   // aún no llegó nada que leer
  recheck: () => void          // useLlmPrewarm().recheck
}): {
  segundos: number
  perfil: 'warm' | 'cold'
  etapa: WaitStage             // la más tardía alcanzada en esta espera
  cara: ThinkingStage          // 0-3 para LayeredMabelAvatar
}
```

La espera de una respuesta de Mabel en un solo sitio (cambio `espera-en-frio`, 2026-09-26). Junta lo que Chat y Voz calculaban cada uno por su lado:

- **Cuánto va**: `useElapsedSeconds(activa)`.
- **Con qué perfil**: `cold` → arranque en frío; cualquier otro estado → caliente. Se reevalúa en cada sondeo de `useLlmPrewarm`.
- **Qué etapa y qué cara**: las calcula `advanceWait` (`constants/llmWait.ts`), pura y probada sin montar nada. La etapa no retrocede dentro de una espera: el orden de `WAIT_STAGE_ORDER` pone las del frío detrás de las del caliente, salvo el fallo. **Una excepción**: si `/llm/health` dice `cold` después del corte de fallo del caliente (el sondeo puede tardar, y con el modelo cargando dar `down` o `unknown`), ese fallo era un diagnóstico equivocado y cede ante la etapa del frío que toca por el tiempo transcurrido; texto, píldora y cara siguen a la etapa corregida. Si el modelo termina de arrancar a mitad, el reloj del caliente empieza en ese momento (`warmSince`): leído contra toda la espera, diría «vuelve a intentarlo» justo cuando la respuesta está por llegar.
- **Una comprobación puntual**: al cruzar `WAIT_STAGE_SECONDS.unusual` en caliente sin primera palabra llama una vez a `recheck()`. El estado en pantalla puede ir hasta ~45 s por detrás (sondeo de 30 s + caché de 15 s del servidor); así se descubre a tiempo un arranque en frío que empezó con el chip en «lista». No cambia los intervalos del sondeo.

La etapa se ajusta **durante el render** (patrón de React para recordar algo de renders anteriores) y no en un efecto: con un efecto habría un render con la etapa vieja y la región viva lo anunciaría.

Consumido por:
- `Chat.tsx`, con `activa: isStreaming || awaitingFirstResponse`: **el saludo cuenta** (hasta el 2026-09-26 el contador solo corría con `isStreaming`, que el saludo nunca activa, y la espera más probable en frío se quedaba en 0 s). **El cuadro espera a saber si habrá saludo** (`comprobandoSaludo`, 2026-10-18), como el micrófono del modo voz: desde que se abre la conversación hasta que se decide (conversación ya empezada, primer mensaje desde Inicio, saludo o chat vacío), con «Un momento…»; vuelve a esperar al pasar a otra conversación sin salir del chat. Antes estaba habilitado en ese hueco y lo enviado se cruzaba con el saludo (lo encontró la serie e2e contra el build). Y `awaitingFirstResponse` se apaga en cuanto el saludo o la primera respuesta están en el hilo, **antes** de que la voz los lea: esperando a la voz, una que no avisa de que terminó dejaba el cuadro deshabilitado para siempre. Prueba `pages/__pruebas__/cuadro-hasta-saber-del-saludo.test.tsx` (4).
- `Voice.tsx`, con `activa: state === 'thinking'`. **El micrófono espera al saludo** (decisión del PO del 2026-09-26) desde que se abre la pantalla: mientras se carga la conversación para saber si habrá saludo (`comprobandoSaludo`), «Hablar» está deshabilitado y la píldora ya muestra una espera; y mientras se pide el saludo, Voz pasa a `thinking`, así que la píldora cuenta la espera y «Hablar» sigue sin habilitarse. El `finally` del saludo solo devuelve a reposo la espera que él mismo marcó (`saludoEnCurso`), no la de un mensaje. Si el saludo falla —la conexión se cae, el proxy responde con un error o el stream termina sin el saludo; hasta el 2026-10-17, todo saludo en frío, que Cloudflare cortaba a los 125 s porque viajaba sin latido—, la espera termina y se avisa como en el chat; antes ese fallo era silencioso en Voz.

Pruebas: `utils/__pruebas__/espera-en-frio.test.tsx` (con reloj falso, segundo a segundo) y `e2e/espera-en-frio.spec.ts`.

### `useFinalizarYRenombrar` (2026-11-03, cambio `archivos-grandes`, MUE2-06)
`useFinalizarYRenombrar({ id, antesDeFinalizar? })` — finalizar y renombrar la conversación abierta, que `Chat` y `Voice` tenían copiado. Devuelve `abrirFinalizar`, `onRenombrar` (`undefined` sin conversación abierta, para que el lápiz no exista) y `dialogoDeFinalizar`, las props del `ConfirmModal`, cuyo texto dice según `save_history` si la conversación se guardará. Al confirmar termina la conversación y lleva a `/session/{id}/end`; si falla, avisa y no navega. `antesDeFinalizar` es lo que una pantalla hace antes de terminar: el modo voz calla a Mabel y suelta el micrófono. Prueba: `pages/__pruebas__/finalizar-y-renombrar.test.tsx`.

### `useSeguimientoDelHilo`, `useCopiarMensaje`, `useHistorialYAlcance`, `useVistaPreviaDeLaVoz` y `useDesplazamientoDeAvisos` (2026-11-03)
Salieron de `Chat.tsx` y de `Settings.tsx` al partirlos (`archivos-grandes`), con el código tal cual. `useSeguimientoDelHilo({ messages, streamingText, messagesEndRef })` devuelve la referencia del contenedor que se desplaza, si el estudiante está cerca del final y sus manejadores de gesto y de scroll; `useCopiarMensaje()`, `copiedId` y `handleCopy`. Los otros tres son de Ajustes y están descritos en su sección.

### `useConversacionEnPantalla`

La conversación que la pantalla muestra ahora, legible desde una promesa de antes: `undefined` si ya no está montada. La usan el chat y el modo voz para decidir dónde avisar de un turno sin respuesta: el aviso del hilo es estado de la pantalla, que sin ella no se ve y en otra conversación se vería donde no toca; entonces avisa un toast global, con el mismo texto, que recuerda el SOS (2026-11-01; antes, ese fallo no se avisaba en ningún sitio).

### `useKeyboardShortcuts`

```ts
type Shortcut = 'cmd+b' | 'cmd+,' | 'esc'

export default function useKeyboardShortcuts(
  map: Partial<Record<Shortcut, () => void>>,
  options?: { allowInInputs?: boolean }
): void
```

Registra listeners `keydown` window-level. `metaKey || ctrlKey` cross-platform. Skip cuando el target es editable (`INPUT`, `TEXTAREA`, `SELECT`, `isContentEditable`), salvo `allowInInputs: true`. `e.preventDefault()` SOLO si la key está registrada. Re-bind cero: `mapRef` se actualiza por ref.

Uso: `StudentLayout` lo monta con `{ 'cmd+b': toggleSidebar, 'cmd+,': openSettings }` (Cmd en Mac, Ctrl en el resto).

**Los atajos no se anuncian en la interfaz** (decisión del PO, 2026-09-15): Mabel es para cualquier estudiante, no solo para quien usa Mac. Siguen funcionando y se documentan aquí y en el manual técnico. Se retiraron el «⌘,» del menú de cuenta, la leyenda de teclas del buscador de sesiones (`↑ ↓ navegar · ↵ abrir · Esc cerrar`, la navegación con teclado sigue) y el «(Esc)» del tooltip de cerrar Ajustes. Atajos vigentes: `Cmd/Ctrl + B` despliega el panel lateral; `Cmd/Ctrl + ,` abre Ajustes; `Esc` cierra Ajustes, el panel SOS, los popovers y los modales; en el buscador, `↑ ↓` recorren resultados y `↵` abre. «↵ para enviar» sí se muestra en el composer: describe cómo se envía un mensaje, no es un atajo de navegación.

### `usePreocupacionTrasElPanel`

```ts
export const PREOCUPADA_TRAS_EL_PANEL_MS = 12000
export default function usePreocupacionTrasElPanel(riesgo: boolean): boolean
```

La cara de preocupación de Mabel en el chat (`worried`): puesta mientras el panel SOS está abierto (`riskDetected`) y 12 s después de cerrarse, porque la crisis no se despacha al cerrar el panel. El rato se cuenta desde el cierre; hasta el 2026-10-18 se contaba desde la detección y cerrar el panel cancelaba el temporizador, así que cerrado antes de 12 s la preocupación se quedaba para el resto de la conversación (lo encontró el agente de la tesis al cotejarla con el código). El cierre se nota al pintar, comparando con el valor anterior (el patrón de React para ajustar el estado cuando cambia una prop, sin `setState` dentro de un efecto); un riesgo nuevo durante el rato lo corta, y al cerrarse otra vez empieza uno entero. Prueba `pages/__pruebas__/preocupacion-del-avatar.test.tsx` (3).

### `useReservaBajoElPie`

```ts
export default function useReservaBajoElPie(
  pieRef: RefObject<HTMLElement | null>,
  contenedor: string, // selector, buscado desde el pie hacia arriba
  montado: boolean,
): void
```

Reserva el alto de un pie pegado abajo (`position: sticky`) en el contenedor que se desplaza por debajo de él, como `scroll-padding-bottom` (alto del pie + 8 px): sin eso, lo que se alcanza con el tabulador queda tapado por el pie, porque el navegador desplaza hasta el borde del contenedor y no hasta el del pie (WCAG 2.4.11). Observa la **caja entera** del pie (`box: 'border-box'`): su relleno de abajo lleva `--safe-bottom`, que cambia al girar un teléfono con muesca, y observando solo el contenido la reserva se quedaba con el alto de antes. Lo usan el check-in (pie sobre el `<main>` del layout, P03) y el detalle de una conversación (en el móvil el artículo entero se desplaza bajo su pie, DEF-08). Lo encontró la matriz de la decisión 51 (2026-10-18). Pruebas `src/hooks/__pruebas__/reserva-bajo-el-pie.test.tsx` (4).

### `useAutoguardado`

```ts
export function useAutoguardado<P extends object>(opciones: {
  persistir: (parche: P) => Promise<void>
  alGuardar?: () => void
  alFallar?: (error: unknown) => void
  esperaMs?: number // 700 por defecto
}): {
  programar: (parche: Partial<P>) => void
  vaciar: () => void
  estado: 'quieto' | 'pendiente' | 'guardando'
}
```

Guarda una preferencia en cuanto se toca, sin botón de por medio. Lo usan las secciones **Privacidad** y **Voz** de Ajustes (2026-09-15); nació de que se cambiaba un interruptor, se cerraba el panel y el cambio no estaba guardado.

Resuelve las cuatro cosas que se rompen si se llama a guardar directamente desde el `onChange`:

1. **Valores obsoletos** — guardar justo después de `setX(v)` envía el valor anterior, porque React aún no ha re-renderizado. Por eso se programa un *parche* con el valor nuevo explícito.
2. **Carreras** — cuatro interruptores seguidos son cuatro peticiones que no vuelven en orden; la más lenta puede pisar a la más reciente. Solo hay una en vuelo: lo que llega mientras tanto se acumula y sale después, fusionado.
3. **Avisos apilados** — la espera agrupa el lote en un solo aviso.
4. **Cambios perdidos al cerrar** — `vaciar()` fuerza el envío inmediato; `Settings.handleClose` lo llama.

Si el guardado falla no se revierte a mano: se vuelve a pedir `GET /preferences/me` y el efecto de hidratación devuelve los interruptores a la verdad del servidor. Mientras `estado !== 'quieto'`, esa hidratación se queda quieta para no pisar lo que el estudiante acaba de tocar.

Pruebas: `src/hooks/__pruebas__/useAutoguardado.test.ts` (6, con temporizadores falsos) y `e2e/autoguardado.spec.ts` (5, incluida la coerción del maestro de voz y que el aviso no tape el SOS).

### `useLlmPrewarm`

```ts
export type LlmStatus = 'unknown' | 'warm' | 'cold' | 'down'

export default function useLlmPrewarm(options?: {
  pollIntervalMs?: number
}): {
  status: LlmStatus
  checking: boolean
  recheck: () => void
}
```

Health check `GET /llm/health` al mount + polling opcional. Pensado para Modal.com scale-to-zero: el ping arranca el cold start mientras el usuario lee la pantalla.

Semántica:
- `warm` — backend 200 status warm
- `cold` — backend 200 status cold (Modal 503 Loading detrás)
- `down` — backend status down (Modal o intermedio caído, 404/500/502/503 local)
- `unknown` — 401/403, network error, sin token

Polling **solo cuando la tab está visible** (`document.visibilityState === 'visible'`). Al volver a visible dispara un `checkOnce({ silent: true })` y reanuda el interval. `checking` flag toggle SOLO en el primer check o `recheck()` manual — no en cada poll silencioso para no flickear spinners.

Desde el 2026-09-26 `status` no solo pinta el chip: elige el perfil de la espera en `useEsperaDelModelo`, que además llama a `recheck()` una vez al cruzar el corte anómalo del perfil caliente.

**Quién sondea y quién no** (2026-10-13). Inicio y Check-in, cada 120 s; Chat y Voz, cada 30 s: ahí despertar al modelo antes de que el estudiante escriba es el propósito. El Resumen del panel no pasa intervalo: cada pregunta llega hasta el servidor del modelo y lo despierta, y con el sondeo que tenía Modal no se apagaba nunca mientras alguien lo tuviera abierto (PER3-03). Comprueba al entrar y al pulsar «Actualizar» o «Reintentar». Solo mientras la respuesta es `cold` vuelve a preguntar, cada 30 s y ocho veces como mucho (`Dashboard.tsx`), para que el indicador no se quede en «despertando». `recheck` tiene identidad estable desde ese día. Prueba: `pages/admin/__pruebas__/resumen-no-despierta-al-modelo.test.tsx`. El refresco de las **cifras** del Resumen (cada 30 s) es otra cosa y lo hace `useSondeoVisible`, que nunca pregunta por el modelo, ni al volver a la pestaña.

### `useSondeoVisible` (2026-11-02, cambio `rendimiento`, PER2-05)

```ts
export default function useSondeoVisible(consulta: () => unknown, intervaloMs: number): void
```

Repite `consulta` cada `intervaloMs` **solo mientras la pestaña está a la vista**. Cuando se oculta (`visibilitychange`) detiene el intervalo; cuando vuelve, llama a `consulta` en el acto y lo reanuda; un aviso de «visible» con la pestaña ya visible no hace nada. **No consulta al montarse**: la carga con la que cada pantalla se abre es de la pantalla y se hace igual aunque se abra oculta. `consulta` puede cambiar de identidad en cada pintado (se lee siempre la última, sin reiniciar el intervalo); cambiar `intervaloMs` sí lo reinicia. La usan el Resumen (`pages/admin/Dashboard.tsx`, cada 30 s, con `fetchDashboard(true)`) y `AdminLayout` (cada 60 s, con `fetchOnce`); antes cada uno tenía su `setInterval`, que seguía corriendo con la pestaña oculta (tres llamadas por minuto a `/admin/dashboard` con el Resumen abierto, de unas 16 consultas cada una). **La `consulta` que se le da no debe tocar `/llm/health`**: preguntar por el modelo lo despierta (PER3-03). `useLlmPrewarm` tiene su propia guarda de visibilidad y no usa este gancho. Pruebas: `hooks/__pruebas__/sondeo-visible.test.tsx` (10, con temporizadores falsos y la ayuda `test/pestana-visible.ts`) y `pages/admin/__pruebas__/resumen-con-la-pestana-oculta.test.tsx` (12, con el Resumen y el menú reales).

### `useSubtitles`

```ts
export default function useSubtitles(): {
  currentWordIndex: number
  startSubtitles: (text: string, durationMs: number) => void
  stopSubtitles: () => void
}
```

Resalta palabra-por-palabra sincronizado con audio TTS. Distribuye el `durationMs` proporcional al char-count de cada palabra (`totalChars` weight). `setInterval` 50 ms refresca el índice. Al terminar la última palabra: timeout 500 ms para mantener el highlight visible, luego clear → `-1`. `stopSubtitles` clear interval + reset.

### `useDialogoModal`

Lo que convierte una capa en un diálogo: guarda el foco previo, lo mete en el panel, atrapa el tabulador dentro, cierra con Escape y devuelve el foco al desmontarse. El marcado (`role="dialog"`, `aria-modal`, `aria-labelledby`, `tabIndex={-1}`) se queda en cada modal, porque es suyo.

Nació el 2026-09-17 de un código que ya estaba escrito **dos veces, idéntico**, en `SosPanel` y `ConfirmModal`, y que había que llevar a otros nueve. Es un hook y no un componente que envuelva porque los doce modales difieren en ancho, en capa (de la 50 a la 1100) y en si se pintan con `createPortal`; unificarlos sería un cambio de ~2.000 líneas que toca eliminar cuenta y revocar consentimiento. Así son tres líneas por modal.

**El caso que no es obvio**: en un modal que hospeda sub-modales hay que pasarle `abierto && !haySubModal` — `Settings.tsx` lo hace con el mismo predicado que ya usaba para su Escape. Sin eso, la trampa impide que el sub-modal reciba el foco y nadie puede confirmar la eliminación de su cuenta.

**Sin anillo en el contenedor** (2026-10-17, DEF-19): el panel que el hook enfoca (`tabindex="-1"`) queda fuera de la regla global del anillo rojo, y entonces se veía el azul del navegador alrededor del cuadro entero. Los diálogos del estudiante (los de `components/settings/` salvo `ChangePasswordModal`, los de `components/chat/`, `SosPanel`, el modal de Ajustes) y `SessionExpiredModal` llevan la clase `dialogo-sin-anillo` (`index.css`), que lo quita. Por clase y no por `[role='dialog']`, para no cambiar los diálogos del panel; `ChangePasswordModal` lo monta también el panel y no la lleva.

Lo usan: `SosPanel`, `ConfirmModal`, `SessionExpiredModal`, `DeleteAccountModal`, `RevokeConsentModal`, `ChangePasswordModal`, `ArcoExportModal`, `ReportModal`, `ConfirmHideHistoryModal`, `ConfirmDeleteSessionModal`, `SessionSearchModal` y el modal de Ajustes. En los tres que ya traían Escape propio se conserva su matiz (`!submitting` en los de confirmación, el manejador completo en el buscador, que convive con flechas y Enter).

Pruebas: `src/components/__pruebas__/modales-son-dialogos.test.tsx` (siete familias × cuatro casos) y `src/components/ui/__pruebas__/ConfirmModal.test.tsx`. Quitarle la trampa al hook hace caer seis pruebas de seis modales distintos a la vez: esa es la comprobación de que comparten un patrón y no son copias.

### `useTts`

```ts
export default function useTts(opciones?: {
  muted?: boolean      // controlado: el silencio lo decide quien llama
  storageKey?: string  // propio: el silencio se recuerda en esa clave
}): {
  playTts: (text: string, voice?: string, onWord?: OnWordCallback) => Promise<number>
  beginStream, pushStream, endStream  // lectura mientras el modelo escribe
  stopTts: () => void
  isMuted: boolean
  isSpeaking: boolean
  toggleMute: () => void  // sin efecto en modo controlado
  unmute: () => void      // sin efecto en modo controlado
}
```

Reproducción TTS con **`speechSynthesis`** del navegador (desde 2026-09-06). `splitText` trocea por `.?!`; cada frase es una `SpeechSynthesisUtterance` (`lang es-CO`, `rate 0.95`). **La voz la elige `utils/vozDeMabel`** desde el 2026-10-17 (decisión 24: femenina por defecto, sin selector): `elegirVoz(voces)` prefiere una voz en español cuyo nombre es de una femenina conocida (las de Edge por país, Windows, macOS e iOS, y las de Google en Chrome), primero de Colombia, luego del resto de Latinoamérica y luego de España, las de calidad antes que las robóticas; sin ninguna conocida, la regla de antes (`natural|neural|online` → `es-CO` → `es-MX` → `es-US` → cualquier `es`) sobre las que no son masculinas, y si solo hay masculinas, sobre todas. `crearEnunciado(texto)` arma la frase con esa voz, `es-CO`, `rate 0.95` y `pitch 1`; la usan `speakChunk` y «Probar voz» de Ajustes, que hasta entonces elegía con su propia regla (DEF-12). `playTts(texto, alHablar)` y `beginStream(alHablar)` ya no reciben la voz. Es una heurística por nombre y queda sin comprobar en un aparato real (decisión 23). Prueba: `utils/__pruebas__/voz-de-mabel.test.tsx`, con las listas de Chrome y Safari en un Mac, Edge en Windows y Chrome en Android.

`playTts(text, voice?)` retorna **milisegundos de habla medidos con `performance.now()`** entre `onstart` y `onend` de cada frase — aproximación que `useSubtitles` usa para repartir el resaltado por palabra. Expone `isSpeaking` para el lip-sync del avatar.

`sanitizeForTts` strippea markdown, emojis y saltos de línea. Silenciar cancela la síntesis en curso. Cleanup en unmount: `speechSynthesis.cancel()`.

**Quién decide el silencio (2026-09-15).** Hay dos modos, y cada pantalla usa uno:

- **Controlado — Chat y Home**: `useTts({ muted: !(voice_enabled && tts_enabled) })`. El botón «Voz activa / Voz silenciada» del composer y el interruptor «Mabel lee sus respuestas en el chat» de Ajustes cambian **la misma preferencia**, `accessibility.tts_enabled`, guardada en el servidor; el chat abierto se entera en el acto. **El permiso para hablar se decide aquí, al leer la preferencia** (2026-09-17): hace falta el maestro `voice_enabled` además de `tts_enabled`. Antes se garantizaba escribiendo `false` en las tres dependientes al apagar el maestro —en Ajustes, en el onboarding y en el servidor—, y eso borraba lo que el estudiante había elegido: apagar «Voz de Mabel» y volver a encenderla dejaba el modo voz apagado, sin el botón en la cabecera y con `/voice` expulsando al chat. Ahora apagar la voz silencia; no borra. El botón la cambia primero en el store y la guarda después, y si el guardado falla vuelve atrás con un aviso.
- **Propio — Voice**: `useTts({ storageKey: 'mabel_voice_muted' })`. En el modo voz hablar es la función principal, así que silenciar un momento allí no apaga la lectura del chat.
- **Las voces que llegan tarde** (2026-12-02): Chrome devuelve la lista vacía la primera vez y la carga después (`voiceschanged`; medido en un Mac: 0 voces y, a los 296 ms, 180). `useTts` la pide al montar y, antes de la primera frase, la espera una sola vez, como mucho 1 s (`esperarVoces` en `utils/vozDeMabel.ts`, que devuelve `null` cuando no hay nada que esperar); sin eso la primera frase salía con la voz por defecto del sistema.
- **Cuando la voz no suena** (2026-12-02): un aviso por respuesta, no por frase (`avisoDeVozFallida`). Con `not-allowed` —Chrome no deja hablar hasta que se toca la página, por ejemplo al recargar el modo voz— dice que se toque la pantalla; sin síntesis de voz, el texto del Manual de Usuario; cortarla (silenciar, interrumpir) no avisa. Lo fija `hooks/__pruebas__/voz-que-no-suena.test.ts`.
- **En el chat, con el panel SOS abierto por el turno, Mabel no lee la respuesta** (HU-08, 2026-12-02), como en el modo voz: `playLastAssistantTtsIfEnabled` mira `riskDetected`, y desde el 2026-12-07 también `sosOpen` (el panel abierto con el botón, MT-21). **En el modo voz, Mabel dice el saludo** (2026-12-02): las respuestas que había al abrir se marcan como dichas al cargarlas, antes de pedir el saludo; antes se marcaban al primer render con mensajes, que en una conversación nueva era el del saludo, y Mabel no lo decía.

Hasta esa fecha el botón guardaba su estado en `localStorage` (`mabel_tts_muted`) y, desde la primera pulsación, Ajustes dejaba de contar. Medido antes del arreglo: con Ajustes **apagado**, Mabel leía en voz alta si alguna vez se había activado el botón, y encender la lectura en Ajustes con el chat abierto no hacía nada hasta salir y volver. La clave legada ahora solo se borra.

**Dictar ya no enciende la voz.** Antes, llegar al chat dictando desde Home la activaba («quien habla espera que le hablen»); el PO fijó el criterio contrario: con la voz silenciada todo funciona igual, solo que sin audio. Rige también en el modo voz, donde además se corrigió que con la voz silenciada la pantalla se quedara «pensando» indefinidamente tras recibir la respuesta.

Pruebas: `src/hooks/__pruebas__/useTts.test.ts` (7) y `e2e/voz-y-silencio.spec.ts` (8), con voz y micrófono simulados.

### `useCorreoInstitucional` (2026-10-18, cambio `institucion-en-un-sitio`)

```ts
export function useCorreoInstitucional(activo = true): {
  dominios: string[]
  esInstitucional: (correo: string) => boolean
  etiqueta: string                       // «@a», «@a o @b»
  ejemplo: (usuario: string) => string   // «nombre.apellido@a»
}
```

El correo institucional tal como lo acepta el servidor. Lee los dominios de `institucionStore` y pide `GET /system-config/institution` una sola vez (si `activo`). `activo = false` retrasa la petición hasta que haga falta: el diálogo «Cambiar correo» lo pasa con `open`. Lo usan además, con `activo` por defecto, las cuatro pantallas de entrada del estudiante (desde el 2026-11-02, segunda fase): `Register` (valida con `esInstitucional` y nombra los dominios con `etiqueta` en el error y en el aviso de debajo del campo), `Login` y `ForgotPassword` (el ejemplo, `ejemplo('tu.nombre')`) y `Landing` (`etiqueta` en el primer paso). Pruebas: `pages/__pruebas__/dominios-en-las-pantallas.test.tsx` (dos dominios de la API, una API que no contesta, un dominio que solo contiene a uno de los dos, y mayúsculas o espacios alrededor). Las funciones puras son de `utils/correoInstitucional.ts`: `esCorreoInstitucional` compara el dominio **entero** (no por sufijo, no por `includes`: `ana@academia.umb.edu.co.evil.com` no es institucional), `etiquetaDeDominios` y `ejemploDeCorreo`. Pruebas: `utils/__pruebas__/correo-institucional.test.ts`.

## Stores Zustand (`stores/`)

### `authStore.ts`

```ts
export type UserRole = 'student' | 'admin' | 'clinical_reviewer'

export interface User {
  id: string
  email: string
  display_name: string | null
  role: UserRole
}

interface AuthState {
  token: string | null
  user: User | null
  isAuthenticated: boolean
  login: (token: string, user: User) => void
  logout: () => void
  initialize: () => void
  setToken: (token: string) => void
}
```

Hidratación **sincrónica** desde `localStorage` durante la factory call (antes del primer render React) — crítico: sin esto, `ProtectedRoute` ve `isAuthenticated:false` por un frame en cada reload de página protegida → redirect a `/login` → `PublicRoute` rebota a `/home`. Net effect: cada reload silencioso de una página protegida acaba en `/home`.

`isValidUser` valida el shape (id/email/role/display_name?) contra `VALID_ROLES` — un blob parseable pero malformado se rechaza y se limpia `localStorage` (evita estado half-logged-in que crashea al primer `user.role`).

`UserRole` y el CHECK `chk_users_role` (migración 014) son **el mismo contrato escrito dos veces**: el backend decide qué roles existen, este archivo decide cuáles reconoce el navegador. Si se añade un rol en el backend y no aquí, el usuario con ese rol **no ve un error**: `isValidUser` da su sesión por corrupta, borra el `localStorage` y lo expulsa al landing en cada recarga, sin mensaje ni pista. Asimetría a tener presente: la validación solo corre al **hidratar**, no en `login()`, que confía en la respuesta del backend — un rol desconocido sobrevive a la sesión en memoria y se cae en la siguiente recarga (comportamiento actual, no regresión).

Persistence keys: `mabel_token`, `mabel_user`. Consumido por TODOS los guards + Header/AdminHeader + UserMenu/AdminSidebar + RoleGuard.

`setToken(token)` (2026-10-17, SEG-07) sustituye el token **sin tocar el usuario**, en el store y en `localStorage`. La usa `ChangePasswordModal`: cambiar la contraseña cierra todas las sesiones de la cuenta, también la del token con que se pidió, y el servidor devuelve uno nuevo para este dispositivo. `api/client.ts`, `chatStore` y `useLlmPrewarm` leen `localStorage['mabel_token']` en cada petición, así que con escribirlo ahí basta para todas las pestañas del dispositivo.

**Lo que el dispositivo guarda de la sesión (2026-10-17, `sesion-y-cabeceras` D7).** `login()` y `logout()` llaman a `purgarCachesDeLaApi()` (sin esperarla) para que el historial que el service worker guardó no pase de una cuenta a otra; `login()` además borra el borrador del chat si es de otra cuenta (`borrarBorradorAjeno`), y `logout()` suelta la cuenta recordada pero **no** borra el borrador, porque el aviso de sesión caducada pasa por `logout()` antes de que la misma persona vuelva a entrar. Detalle y tabla de lo que se guarda: `docs/DATA_RETENTION_POLICY.md` §6.8. Tests: `stores/__pruebas__/sesion-en-el-dispositivo.test.ts`.

### `chatStore.ts`

```ts
interface ChatState {
  sessions: Session[]
  currentSession: Session | null
  messages: Message[]
  isStreaming: boolean
  streamingText: string
  isLoadingSessions: boolean
  isLoadingMessages: boolean
  saveHistoryEnabled: boolean
  riskDetected: boolean
  sosOpen: boolean        // el panel SOS abierto, por el botón o por un turno (2026-12-07, MT-21); lo pone StudentLayout

  loadSessions: () => Promise<void>
  createSession: (opts?: { topicHint?; checkinPayload? }) => Promise<CreateSessionResponse>
  loadSession: (sessionId: string) => Promise<Session>
  loadMessages: (sessionId: string) => Promise<void>
  anadirSaludoEnMemoria: (sessionId: string, saludo: SaludoSinGuardar) => void
  sendMessage: (sessionId: string, content: string, opts?: { voiceMode?: boolean; reintento?: boolean }) => Promise<void>
  endSession: (sessionId: string) => Promise<void>
  loadPreferences: () => Promise<void>
  clearRisk: () => void
  vaciarHistorial: () => void
}

// Fuera del almacén, en el mismo módulo (2026-10-17):
function pedirSaludo(sessionId: string, opts?: { voiceMode?: boolean }): Promise<unknown>
function leerSaludoDelFlujo(cuerpo: unknown): unknown // el `greeting` del evento, o lanza
class SaludoSinRespuesta extends Error { readonly aviso: string | null }
function avisoDelSaludoFallido(error: unknown, porDefecto: string): string // 2026-10-18
```

**`sendMessage` con `reintento`** (2026-10-18, P01): no añade otra burbuja del estudiante —el mensaje que se quedó sin respuesta ya está en el hilo, y su firma (sin historial) es la que llegó al empezar el stream—, manda `reintento: true` y `ultima_respuesta_conocida` (el id de la última respuesta del hilo: si la guardada es esa, este mensaje no llegó) y la respuesta se añade debajo de ese mismo mensaje. Test: `stores/__pruebas__/reintento-del-turno.test.ts`.

**Cuándo un turno queda sin respuesta** (2026-11-01). `TurnoSinRespuesta` con el `error` del servidor, o con `AVISO_DE_CONEXION_CORTADA` si la conexión se corta: a mitad del stream, antes de empezar (un `fetch` rechazado, que antes se leía «Failed to fetch») o sin avisar (el stream termina sin `done` ni `error`, y el indicador se quedaba encendido). Un `AbortError` no avisa de nada: el navegador abandona la petición porque se sale de la página. El evento que solo trae `firma_usuario`, lo primero del stream sin historial, deja el turno firmado aunque luego se corte. Tests: `stores/__pruebas__/turno-sin-respuesta.test.ts` y `reintento-del-turno.test.ts`.

**Lecturas con tope** (2026-11-01). `apiClient` no tiene tope global, porque hay subidas y CSV largos, y una petición colgada dejaba el cuadro deshabilitado sin salida. `loadSession` y `loadMessages` llevan `READ_REQUEST_TIMEOUT_SECONDS` (20 s) y `pedirSaludo`, `GREETING_REQUEST_TIMEOUT_SECONDS` (300 s, por encima de lo que puede tardar el servidor y del tope de la interfaz; `constants/llmWait.ts`). Al vencer, el cuadro se libera y se avisa como en cualquier fallo; y si no llegó el hilo de una conversación recién creada desde Inicio, lo escrito vuelve al cuadro. Test: `pages/__pruebas__/cuadro-hasta-saber-del-saludo.test.tsx`.

**`vaciarHistorial`** (2026-10-17, `sesion-y-cabeceras`, grupo 5): deja el almacén como al entrar sin conversaciones, con `getInitialState()` en vez de una lista de campos: lo que el almacén declare hoy o mañana vuelve a su valor inicial sin acordarse de añadirlo. Solo sobreviven `saveHistoryEnabled`, que es la preferencia «guardar historial» y no un dato de ninguna conversación, y `sosOpen` (desde el 2026-12-07): el panel SOS puede seguir abierto detrás de Ajustes, y las pantallas tienen que seguir sabiéndolo. Lo llama `DeleteHistoryModal` cuando el servidor ya borró las conversaciones; antes lo hacía el diálogo con un `setState` de ocho campos, y se le quedaban `isLoadingSessions` e `isLoadingMessages`. Test: `stores/__pruebas__/vaciar-historial.test.ts`, con `test/almacen-del-chat.ts`: llena todos los campos de datos del almacén, sea cual sea su lista, y exige que vuelvan al inicial.

**El saludo llega en un stream con latido** (2026-10-17, cambio `saludo-con-latido`, decisión 8 del PO). `POST /sessions/{id}/greeting` responde `text/event-stream`: un `: keepalive` cada 15 s mientras el modelo no responde y un solo evento `data:` con `{"greeting": …}`. Hasta ese día era un JSON que no mandaba nada hasta tener el saludo entero, y Cloudflare cortaba a los 125 s todo saludo en frío (139-201 s). `Chat.tsx` y `Voice.tsx` lo piden con `pedirSaludo`, que va por axios como antes y no por `fetch` como los mensajes: no hace falta leer a trozos un solo evento, y así los errores siguen pasando por el interceptor.
- Pide con `responseType: 'text'` y un `transformResponse` propio: el 200 se queda como texto, y cualquier otra respuesta que sea JSON se descodifica. Así el interceptor ve el `consent_status` de un 403 y `formatApiError` lee el `detail` de un 429, que dice cuánto esperar.
- `leerSaludoDelFlujo` toma el evento `data:` (los latidos no cuentan) y devuelve `greeting`: el saludo, o `null` si no hay saludo que dar. Un stream sin ese evento, o con un `{"error": …}`, lanza `SaludoSinRespuesta`. No es «no hay saludo»: la conexión se cortó tras unos latidos, falló el proveedor, o el modelo degeneró, llegó a su tope o no dijo nada. Las pantallas lo tratan en su `catch` de siempre, terminan la espera y avisan como con un 524.
- **El fallo del proveedor** (tercera revisión de código, 2026-10-18): el servidor respondía `{"greeting": null}`, «ya se dio», y la espera terminaba sin saludo y sin aviso. Ahora el evento es `{"error": …}` (`docs/API_REFERENCE.md`), y su texto viaja en `SaludoSinRespuesta.aviso` (`null` si no trae, o si el stream se cortó). `avisoDelSaludoFallido(error, porDefecto)` decide qué dice cada pantalla, Chat y Voz por igual: con un 429 (R-4), cuánto esperar; si el servidor mandó su aviso, ese; si no, el de la pantalla («Mabel no pudo iniciar el saludo. Escríbele un mensaje para comenzar.» en el chat, «… Toca «Hablar» para comenzar.» en Voz). Hoy el servidor solo manda aviso con el motor activo sin configurar: el del chat para ese fallo, porque «escríbele un mensaje» sería falso.
- No cambia nada visible: la espera (`awaitingFirstResponse` en Chat, `thinking` en Voz), los textos y los avisos son los mismos, salvo el del motor sin configurar.
- Tests: `src/stores/__pruebas__/saludo-con-latido.test.ts` (12, por axios de verdad con `respondeCrudo` de `test/adaptador.ts`: el evento detrás de los latidos, `null`, el stream sin evento, el evento de error, `voice_mode`, el 429, el 403 de consentimiento y el 524; y el aviso del fallo y `avisoDelSaludoFallido`) y `pages/__pruebas__/saludo-sin-historial.test.tsx` («si el stream del saludo se corta, la espera termina con el aviso» en Chat, «en modo voz, si el stream del saludo se corta, avisa y deja hablar», y el bloque «el proveedor falla al saludar»: el aviso de siempre y el del motor sin configurar, en Chat y en Voz). En las e2e, las simulaciones de `/greeting` responden con `respuestaDelSaludo` (`e2e/apoyo.ts`): el JSON de antes se leería como un stream cortado.

**El saludo sin historial** (ARQ2-01, 2026-09-26). Con `save_history` apagado, `POST /sessions/{id}/greeting` devuelve el saludo con `id: null`: no se guardó, y `loadMessages` no lo va a traer. `Chat.tsx` y `Voice.tsx` lo reconocen con `esSaludoSinGuardar` —exige `id === null` explícito; cualquier otra forma sigue por el camino de siempre, recargar el hilo— y lo añaden al hilo en memoria con `anadirSaludoEnMemoria`, delante y con un id por conversación (`saludo-<sesión>`), para que no se duplique. Con el saludo ahí, volver a la conversación sin recargar no lo pide otra vez: `loadMessages` conserva el hilo en memoria de la misma sesión y el chat solo saluda a un hilo vacío. Hasta esa fecha el cliente recargaba el hilo tras el saludo y, sin historial, lo perdía: se generaba —una llamada al modelo, que puede despertar Modal y gasta cupo de R-4— y se tiraba en cada entrada. No se guarda en `localStorage` ni en `sessionStorage`. **Se añade aunque la pantalla que lo pidió ya se haya cerrado**, en el chat y, desde la validación del 2026-09-26, también en Voz (C2): el servidor ya lo dio por dado y no lo vuelve a generar. Si la conversación a la vista es otra (`currentSession`), `anadirSaludoEnMemoria` no toca su hilo: lo deja en `saludosPendientes`, un mapa en memoria por conversación (nunca en `localStorage` ni `sessionStorage`), y `loadMessages` lo pone en el hilo de la suya cuando se carga vacío (segunda validación, C3: antes se tiraba, y esa conversación se quedaba sin saludo). Tests: `pages/__pruebas__/saludo-sin-historial.test.tsx` (incluidos «en modo voz, si se sale con el saludo en vuelo, está en el hilo al volver» y «si se abre otra conversación mientras llega el saludo, está en el hilo al volver»), `chatStore.test.ts` («un saludo de otra conversación no pisa el hilo que se está viendo» y «el saludo que llega con otra conversación abierta espera en memoria a la suya») y `e2e/saludo-sin-historial.spec.ts`.

**La memoria sin historial** (2.bis del diseño de `flujo-del-estudiante`, 2026-09-26). Sin historial el servidor no guarda nada, así que Mabel solo puede recordar lo que el cliente le devuelve. Cada turno del hilo en memoria lleva su `firma` (campo opcional de `Message`): la del saludo llega en su respuesta, y las del mensaje del estudiante y la respuesta de Mabel en el evento `done` (`firma_usuario`, `firma_respuesta`). Un turno que Mabel deja sin respuesta trae la del mensaje en el `error` (`firma_usuario`): el fallo del proveedor desde la validación de `flujo-del-estudiante`, y la degeneración o el tope sin texto desde la de `seguridad-del-estudiante`. Con cada envío, `sendMessage` manda en `contexto` los turnos firmados de **esa** conversación (`contextoFirmado`: solo los que tienen firma, sin los que pasan de `MAX_CARACTERES_POR_TURNO = 8000` y los `MAX_TURNOS_DE_CONTEXTO = 40` más recientes, por debajo de los topes del servidor para que nunca cueste un 422). Se calcula **antes** de añadir el mensaje nuevo al hilo, y solo si `messagesSessionId` es la sesión a la que se envía: los turnos de otra conversación no viajan. Con el historial encendido no hay firmas y no se manda nada. Ni las firmas ni los turnos salen de la memoria: nada en `localStorage` ni `sessionStorage`. Tests: `src/stores/__pruebas__/chatStore.test.ts` («memoria sin historial») y, contra el backend y el modelo falso, `e2e/saludo-sin-historial.spec.ts` («el tercer mensaje llega con contexto»).

`sendMessage` hace fetch nativo (no axios) porque consume SSE: parsea `data: {token|done|risk_detected|error|firma_usuario}` y `set({ streamingText })` por token. **Guarda la línea incompleta entre lecturas** (2026-09-26): un evento puede llegar partido en dos trozos del stream —un proxy corta donde quiere—, y antes cada lectura se partía por su cuenta, así que el trozo cortado se perdía, y con él un pedazo de la respuesta o una firma que ya no casaba con el texto. Optimistic add del user message. Si el servidor lo rechaza antes de responder (un 429 de R-4, un 404…), desde el 2026-09-23 **quita ese mensaje de la lista** —no llegó— y lanza `MensajeNoEnviado` con el `detail` del servidor; antes lanzaba «Stream failed», en inglés, ante cualquier error. `Chat` devuelve entonces el texto al cuadro para reenviarlo. Antes de lanzarlo, un 401 o un 403 de consentimiento pasan por `atenderErrorDeSesion` (A-6, 2026-09-26), igual que en el interceptor de axios: con 401 el texto queda en `mabel_draft`, a nombre de la cuenta, y se abre el aviso de sesión caducada, en el chat y en el modo voz. Si el stream y otra petición caducan a la vez, el aviso se abre dos veces sobre el mismo estado (un solo modal) y el borrador sobrevive: el interceptor no escribe borrador vacío. Un `error` dentro del stream (el modelo no respondió) deja el mensaje en el hilo; sin historial trae `firma_usuario` y el store se la pone, así que vuelve como contexto en el siguiente, como con historial (validación, C5). Desde el 2026-10-17 (B4) ese `error` se lanza como **`TurnoSinRespuesta`**, con el aviso del servidor entero —que termina recordando el botón SOS—, y si la conexión se corta a mitad de la respuesta (`reader.read()` falla), el store lanza su propio `TurnoSinRespuesta` con `AVISO_DE_CONEXION_CORTADA`, en español y con el mismo recordatorio (`constants/recordatorioDelSos.ts`, el texto del servidor); antes se leía el error del navegador, en inglés. Tests: `stores/__pruebas__/turno-sin-respuesta.test.ts`. Quien llama lo muestra tal cual y **no** devuelve el texto al cuadro, porque el mensaje sí llegó (con historial, quedó guardado): el envío desde el cuadro (`handleSend`), el modo voz y, desde la revisión de lo integrado del mismo día, el primer mensaje que llega desde Inicio (`pendingMessage`), que hasta entonces decía «No pudimos enviar tu mensaje» y perdía el aviso del servidor. Desde P01 (2026-10-18) los tres caminos lo enseñan en el hilo, bajo el mensaje, con `AvisoDeTurno` y «Reintentar», y no como aviso flotante. Tests: `pages/__pruebas__/primer-mensaje-sin-respuesta.test.tsx`. `riskDetected` se setea ante pre-filter o post-filter risk, y desde el 2026-10-17 también por la segunda capa (el cierre trae `risk_detected` cuando Mabel deriva a una línea de crisis), para que la UI levante el SOS automático en el chat y en el modo voz.

`createSession` acepta `checkinPayload` (lazy-create 2026-05-23): si hay payload nace con check-in en una transacción atómica; si no, nace limpia para que el primer `POST /messages` la pueble. Cuando la respuesta trae `previous_session_closed`, marca también la conversación anterior con su `ended_at` en la lista: el servidor ya la había cerrado, pero la barra lateral seguía pintándola «en curso» hasta recargar, y se veían dos conversaciones activas a la vez (medido en producción el 2026-09-15).

Sin persistencia. Consumido por `StudentSidebarV3`, `Chat.tsx`, `Voice.tsx`, `Home.tsx`, `SessionDetail.tsx`, `SessionEnd.tsx`.

**Cómo se lee (E-5, cambio `rendimiento`, 2026-11-02).** Cada token de la respuesta escribe `streamingText`, así que quien se suscribe al almacén entero (`useChatStore()` sin argumentos) se repinta con cada uno aunque no pinte nada de la respuesta. `StudentSidebarV3`, `Chat`, `SessionDetail` y `SessionEnd` toman solo sus campos con `useShallow` (`zustand/react/shallow`, zustand 5); `Voice` y `Home` ya usaban un selector por campo, y `Chat` lee `riskDetected` aparte, con el suyo. `Chat` sí se repinta con cada token —`streamingText` es la burbuja en curso—, pero ya no con los campos que no usa. Quien añada un campo que una de esas pantallas pinte tiene que añadirlo a su selector: TypeScript rechaza desestructurar uno que el selector no toma, y `pages/__pruebas__/pantallas-del-chat-siguen-al-almacen.test.tsx` cambia cada campo con la pantalla montada y comprueba que se ve. El trinquete `stores/__pruebas__/suscriptores-del-chat.test.ts` recorre `src/` y falla, nombrando el archivo y la línea, si reaparece `useChatStore()` sin selector (o `(s) => s`).

### `preferencesStore.ts`

```ts
interface PreferencesData {
  user_id: string
  save_history: boolean
  ui_language: string
  tts_voice: string | null
  accessibility: Record<string, unknown> | null
  checkin_enabled: boolean
  preferred_chat_mode: 'chat' | 'avatar'
}

interface PreferencesState {
  preferences: PreferencesData | null
  loading: boolean
  hasPreferences: boolean
  loadPreferences: () => Promise<void>
  updatePreferences: (data: Partial<PreferencesData>) => Promise<PreferencesData>
  clear: () => void
}
```

`loadPreferences` resuelve `hasPreferences:false` ante 404 (`OnboardingGuard` lo usa para redirigir a `/onboarding`), y solo ante 404 (2026-12-07). Sin respuesta del servidor (`sinRespuestaDelServidor`: sin red, el tope, un 5xx o un 4xx que no viene de la API), o 20 s sin contestar en la primera carga, que no se corta (si contesta después, manda lo que conteste, salvo que ya haya en pantalla la respuesta de una petición posterior: un reintento o un guardado): con historial guardado (`hayHistorialGuardado`) pone `offlineReread:true`; sin él, `waitingForServer:true`, y `OnboardingGuard` y `Onboarding` esperan y vuelven a preguntar en vez de enseñar la configuración inicial, que guardaría encima de las preferencias que ya hubiera. Un 404 que no viene de la API (el del borde, en HTML) también es sin respuesta. Otro 4xx de la API (una sesión que ya no vale, una cuenta deshabilitada) deja de cargar, como antes: ahí el servidor tampoco deja guardar, así que la configuración inicial no sobrescribe nada. Tras una respuesta del servidor, un fallo no cambia nada, y al terminar un guardado se descartan las lecturas que estaban en vuelo. Con `offlineReread`, `OnboardingGuard` deja entrar a releer el historial y vuelve a cargarlas cuando hay red (`useReintentoSinRed`; los reintentos, con tope: `loadPreferences(timeoutMs)`), `StudentSidebarV3` muestra la lista guardada en vez de «Historial desactivado», `chatStore.createSession` y `chatStore.sendMessage` no empiezan una conversación ni envían un mensaje sin confirmarlas y `updatePreferences` no guarda nada sin conocerlas, mientras se cargan, se relee o se espera (el cambio se habría armado sin conocer lo guardado, y `accessibility` se reemplaza entera). Solo una respuesta del servidor (las preferencias o un 404) lo apaga; otro error lo deja como estaba, y si una respuesta llega mientras una lectura fallida mira la caché, manda la respuesta. Si las preferencias llegan con `save_history: false`, borra las cachés de la API. `authStore.login` y `logout` lo reinician (`clear`): las preferencias de una cuenta no pasan a la siguiente, y lo que responda el servidor a una petición de la cuenta anterior ya no se aplica. Sin persistencia. Consumido por `OnboardingGuard`, `Onboarding`, `Settings.tsx`, `CheckIn.tsx`, `StudentSidebarV3` (`save_history`).

### `toastStore.ts`

```ts
type ToastType = 'success' | 'error' | 'info' | 'warning'

interface ToastState {
  toasts: Toast[]
  addToast: (toast: Omit<Toast, 'id'>) => void
  removeToast: (id: string) => void
}
```

Auto-dismiss tras 5 s (setTimeout dentro de `addToast`). Sin persistencia. Renderizado por `<ToastContainer />` (montado una sola vez en `App.tsx`). Consumido por cualquier componente que necesite feedback.

### `adminStore.ts`

```ts
interface AdminState {
  pendingReports: number
  activeSafetyEvents: number
  estadoDeLosContadores: 'sin-medir' | 'medidos' | 'fallo'
  reiniciarContadores: () => void
  mobileNavOpen: boolean
  toggleMobileNav: () => void
  closeMobileNav: () => void
  fetchOnce: () => Promise<void>
}
```

`GET /admin/dashboard` cada vez que `fetchOnce` se llama. El almacén **ya no tiene intervalo propio** (PER2-05, 2026-11-02): quien lo repite cada 60 s es `AdminLayout`, con `useSondeoVisible`, y solo con la pestaña visible; `polling`, `intervalId`, `startPolling` y `stopPolling` se retiraron. Refleja `safety_events_active` y `reports_pending`. Sin una de las dos cifras, o si la petición falla, pasa a `estadoDeLosContadores: 'fallo'` y el menú enseña un «?»; la cola solo dice «Nada sin revisar» con `medidos`. Solo la última medida escribe, para que una respuesta atrasada no pise una cifra correcta. `reiniciarContadores` lo devuelve a `sin-medir`: al cambiar de cuenta, y al volver a la pestaña tras más de un intervalo oculta, porque lo medido ya es viejo.

**`fetchOnce` se bifurca por rol desde D-29**: `/admin/dashboard` es un endpoint de solo administrador, así que al revisor clínico le devolvía 403, el `catch` lo silenciaba y el contador se quedaba clavado en cero para siempre — justo la única señal que ese usuario tiene de que hay trabajo esperando. El revisor pregunta por `GET /admin/safety-events/pending-count` (`{"count": N}`) y fija `pendingReports` en 0 en vez de conservar un valor que nunca podría actualizar (no tiene módulo de reportes). El rol se lee con `useAuthStore.getState()` y no por hook: esto no es un componente, y el store de auth ya está hidratado antes del primer render. `mobileNavOpen` para drawer responsive del AdminLayout. Consumido por `AdminLayout`, `AdminHeader`, `AdminSidebar`.

### `institucionStore.ts` (2026-10-18, cambio `institucion-en-un-sitio`)

```ts
interface InstitucionState {
  dominiosDeCorreo: string[]
  estado: 'sin_cargar' | 'cargando' | 'lista'
  cargar: () => Promise<void>
}
```

Los dominios de correo que acepta el servidor. Parte de `INSTITUCION.dominiosDeCorreo` (el archivo de la institución, `constants/institucion.ts`): con ellos se pinta la primera vez y con ellos se queda si la API no contesta, así que ninguna pantalla espera. `cargar()` pide `GET /system-config/institution` hasta tener respuesta (un fallo deja el estado en `sin_cargar`, y la próxima pantalla vuelve a preguntar); los dominios de la respuesta (una lista no vacía de textos no vacíos, normalizados a minúsculas) sustituyen a los del archivo, y cualquier fallo —red, 500, una respuesta que no es una lista de textos, un cliente HTTP simulado sin `get`— se traga sin mensaje ni excepción. Por qué la API y no un archivo fijo: `INSTITUTIONAL_EMAIL_DOMAINS` existe para cambiar por despliegue (D-24). Prueba: `stores/__pruebas__/institucion.test.ts`.

## Guards (`guards/`)

| Guard | Valida | Redirige a |
|---|---|---|
| `ProtectedRoute` | `isAuthenticated === true` | `/login` |
| `PublicRoute` | NO autenticado | `homeForRole(user.role)` — el mismo mapa que usa `RoleGuard` |
| `RoleGuard` | `roles.includes(user.role)` | casa del rol si **personal** cae en zona de estudiante (mejor UX); `/403` en los demás rechazos (security boundary) |
| `ConsentGuard` | `GET /users/me/consent-status === 'ok'`; solo una respuesta del servidor decide. Sin ella (sin red, un 5xx, o 20 s sin contestar; la primera pregunta no se corta y, si contesta después, manda, salvo que ya haya en pantalla la respuesta de una pregunta posterior; un 4xx de la API, como una cuenta deshabilitada, sí es una respuesta; uno que no viene de la API, como el reto de Cloudflare, no) y con historial guardado (`hayHistorialGuardado`), deja entrar a releerlo; sin él, espera con un aviso a la vista (`EsperandoRespuesta`). En los dos casos vuelve a preguntar cuando hay red (`useReintentoSinRed`, con tope en los reintentos). Ante cualquier respuesta que no sea `ok` (también un 4xx de la API, como una cuenta deshabilitada) borra las cachés de la API. La espera deja cerrar la sesión (2026-12-07) | `/consent-required` (solo ante una respuesta que no sea `ok`) |
| `OnboardingGuard` | `hasPreferences === true`, o `offlineReread` (sin respuesta y con historial guardado; vuelve a cargar las preferencias cuando hay red). Con `waitingForServer` (sin respuesta y sin historial) espera con un aviso a la vista (`EsperandoRespuesta`) y vuelve a preguntar: solo un 404 manda a `/onboarding` (2026-12-07) | `/onboarding` (si pathname distinto) |

Orden de aplicación en `App.tsx`:

```
PublicRoute      → rutas /, /login, /register, /forgot-password, /reset-password/:token
ProtectedRoute   → /consent, /consent-required, /consent/rejected, /403
ProtectedRoute → RoleGuard(['student']) → ConsentGuard
                    → /onboarding (sin StudentLayout, full-screen)
                    → StudentLayout → OnboardingGuard
                          → /home, /settings (redirect a /home), /checkin/new,
                            /session/:id/{checkin,chat,voice,end,detail}
ProtectedRoute → RoleGuard(['admin','clinical_reviewer']) → Panel → AdminLayout
                    → /admin/safety-events
ProtectedRoute → RoleGuard(['admin']) → Panel → AdminLayout
                    → /admin, /admin/{users,reports,metrics,config,logs}
```

**El panel se carga aparte (E-3a, 2026-09-26).** `AdminLayout` y las ocho páginas del panel van con `React.lazy`, cada una dentro de un `Panel` (un `Suspense` con «Cargando el panel…»): uno alrededor del marco y otro por página, así que al cambiar de página el marco se queda. Hasta esa fecha se importaban de forma estática y viajaban, con `recharts`, en el único trozo del build: cada estudiante descargaba 1,3 MB de panel al entrar. En `vite.config.js`, `build.manifest: true`, `chunkFileNames: 'assets/panel-[name]-[hash].js'` —todo trozo que no es la entrada es del panel: es la única importación dinámica del proyecto— y `workbox.globIgnores: ['**/node_modules/**/*', '**/panel-*']`, para que el service worker no los precachee y el móvil del estudiante no los descargue en segundo plano. Sin `manualChunks` para `recharts`, a propósito: arrastraba React a su trozo y la entrada lo importaba de ahí. `scripts/comprobar-carga-inicial.mjs`, encadenado al script `build` (lo corren el CI y la imagen), falla si una página del panel vuelve a ser estática, si algo del panel o `recharts` entra en la carga inicial, si el precache lleva JavaScript que la carga inicial no usa, o si aparece otra importación dinámica que no sea del panel. **Medido**: la carga inicial pasa de 1.275,1 KiB (357,3 KiB con gzip) a 572,3 KiB (167,7 KiB), y el precache, de 1.342 KiB a 640 KiB, con las mismas 12 entradas. Las rutas del estudiante **no** se difieren: pesan entre 7 y 16 KB y las recorre todo el mundo. `InfoHint` sigue en `components/admin/` y en la entrada, porque lo importa el onboarding.

### `RoleGuard` multi-rol (D-29, 2026-09-14)

`RoleGuard` pasó de `role: UserRole` a `roles: [UserRole, ...UserRole[]]`. La tupla en vez de `UserRole[]` es deliberada: obliga a declarar al menos un rol, de modo que un `roles={[]}` por descuido —un guardia que rechaza a todo el mundo y solo se descubre navegando— **no compila**.

Exporta además el mapa de «casas»:

```ts
export const ROLE_HOME: Record<UserRole, string> = {
  admin: '/admin',
  clinical_reviewer: '/admin/safety-events',
  student: '/home',
}
export function homeForRole(role: string | null | undefined): string
```

`Record<UserRole, string>` a propósito: añadir un rol a `UserRole` sin darle casa aquí rompe la compilación, que es cuando conviene enterarse. El revisor clínico no tiene panel de resumen — **su casa es la cola de crisis**; no hay nada que resumirle antes de atender. `homeForRole` cae a `'/'` ante un rol que el backend conozca y este build no (sin ese fallback saldría `<Navigate to={undefined}>`, que revienta el router), y lo consumen también `PublicRoute` y `Login` para que el aterrizaje post-login salga del mismo sitio que la redirección del guardia: con el ternario anterior (`role === 'admin' ? '/admin' : '/home'`) el revisor caía en zona de estudiante y el guardia lo rebotaba acto seguido — un parpadeo justo después de teclear la contraseña.

Política de rechazo, en tres casos y la diferencia importa:

| Quién | Dónde cae | Resultado |
|---|---|---|
| Personal (`admin` o `clinical_reviewer`) | ruta de estudiante | a **su** casa — ha llegado por un enlace viejo o un marcador, y un `/403` sería un callejón sin salida que no protege nada que no proteja ya el backend |
| Estudiante | zona de personal | `/403` **siempre** — es una frontera de seguridad y debe ser ruidosa; un redirect silencioso a `/home` haría un intento de acceso indebido indistinguible de un clic mal dado |
| `clinical_reviewer` | `/admin/config`, `/admin/logs`, cualquier ruta de solo admin | `/403` también — es personal, pero no es un enlace obsoleto: es la puerta de un módulo que la decisión del PO le niega. Mandarlo a su cola disimularía el límite; verlo nombrado le enseña dónde está |

`ConsentGuard` y `OnboardingGuard` propagan el `parentContext` del Outlet con `<Outlet context={parentContext} />` — sin esto las pages que consumen `useOutletContext<StudentOutletContext>()` (e.g. `CheckinContextPopover` → `openSettings`) verían `undefined`.

Los dos bloques de `/admin/*` tienen **a propósito la misma profundidad y los mismos componentes** (`ProtectedRoute → RoleGuard → AdminLayout`). React reconcilia el árbol por posición y tipo —react-router no pone `key` en las rutas renderizadas—, así que al saltar de un bloque al otro solo cambia la página de dentro: `AdminLayout` conserva su instancia y no reinicia el sondeo del contador ni el estado del cajón móvil. Si alguien anida un bloque un nivel más hondo que el otro, eso se rompe y el síntoma es un parpadeo del panel al navegar.

## Utils (`utils/`)

### `streamingStatus.ts`
```ts
function streamingStatusText(elapsedSeconds: number, hasFirstToken?: boolean, stage?: WaitStage): string
function waitCountdownLabel(elapsedSeconds: number, hasFirstToken?: boolean, stage?: WaitStage): string | null
```
El texto de la espera por **etapa** (`WaitStage`, de `constants/llmWait.ts`) + «Mabel está escribiendo…» en cuanto llega la primera palabra. Sin `stage`, la etapa del perfil caliente a esos segundos. Perfil caliente: pensando → respuesta cuidadosa → más tiempo del habitual → está tardando → reintentar, con los cortes de `WAIT_STAGE_SECONDS`. Perfil de arranque en frío: despertando (con la duración típica en palabras) → sigue despertando, y el aviso de fallo solo pasado `COLD_WAIT_SECONDS.cap`. Ningún texto nombra una cifra. `waitCountdownLabel(elapsed, hasFirstToken, stage, profile)` da la cuenta atrás por segundos del caliente, cuánto suele durar un arranque en frío (`COLD_WAIT_HINT`, «suele tardar…», solo mientras es cierto) o nada; nunca un «0 s». Sin la distinción `hasFirstToken`, en cold start el elapsed acumulado quedaba mostrando "despertando del descanso" mientras palabras ya aparecían en pantalla — contradicción visual (audit 2026-05-24).

La píldora bajo el avatar (`utils/mabelStatus.ts`, `getMabelState`) usa la misma etapa (`waitStage`) con textos más cortos. Hasta el 2026-09-26 una tardanza anómala mandaba ahí sobre el arranque en frío, y a los 45 s decía «La respuesta está tardando demasiado» en mitad de un arranque normal.

**Las cifras** viven solo en `constants/llmWait.ts`, en un bloque con su medición en la cabecera (2026-09-26, Mabel-Gemma4 en Modal: caliente N = 19, primera palabra con p90 13,0 s y máximo 15,1 s; frío N = 5, de 139 a 201 s). Recalibrar es cambiar ese bloque: los textos, las etapas y las pruebas leen de ahí.

### `cargaDiferida.ts` (2026-09-26)

`conRecargaSiFaltaElTrozo(nombre, importar)`: envuelve cada `React.lazy` del panel en `App.tsx`, cada uno con su nombre. Tras un despliegue, una pestaña abierta desde antes pide trozos `panel-` con el hash viejo, que el servidor ya no tiene (404) y el service worker no guarda (`globIgnores`); `React.lazy` recuerda el fallo y la página no abría hasta recargar a mano (validación de `flujo-del-estudiante`, C8). Qué hace ahora, y por qué así (segunda validación, C1 y P1):

- **Solo ante un fallo de carga** del trozo (`esFalloDeCarga`: los mensajes de Chrome, Firefox, Safari y del precargador de Vite). Un error al ejecutar su código va directo a la barrera de errores: recargar no lo arreglaría.
- **Pide la versión nueva antes de recargar**: `navigator.serviceWorker.getRegistration()`, `registration.update()` y espera a `controllerchange`, como mucho `ESPERA_DEL_SW_MS` (4 s); sin service worker, recarga directamente. Sin esto la recarga la atendía el service worker viejo (`NavigationRoute` con el `index.html` de su precache), el trozo viejo volvía a dar 404 y se acababa en la barrera. El nuevo toma el control solo porque Workbox genera `skipWaiting` y `clientsClaim` (`registerType: 'autoUpdate'`).
- **Una vez por trozo y por minuto**: la guarda vive en `sessionStorage` (un mapa por nombre de trozo) y solo la borra ese mismo trozo al cargar bien. Cuando la borraba cualquiera, `AdminLayout` —que siempre carga antes que su página— la borraba en cada recarga, y una página que seguía fallando recargaba en bucle. Sin almacenamiento no hay guarda, y entonces tampoco recarga sola.

Tests: `utils/__pruebas__/carga-diferida.test.ts`, con un service worker simulado y tres cargas seguidas de la pestaña con el marco cargando y la página fallando; comprueba también que todas las páginas diferidas de `App.tsx` van envueltas, con nombres distintos. Un despliegue real con dos builds no se ha reproducido en un navegador.

### `sesionEnElDispositivo.ts` (2026-10-17)

Lo que el navegador guarda de una sesión y cuándo lo borra (`sesion-y-cabeceras`, D7; la tabla completa está en `DATA_RETENTION_POLICY.md` §6.8).

```ts
const CACHES_DE_LA_API: readonly string[]            // ['mabel-sessions-history']
function purgarCachesDeLaApi(): Promise<void>          // nunca rechaza; no hace nada sin `caches`
const EDAD_MAXIMA_DEL_HISTORIAL_S                       // 7 días: el maxAgeSeconds de la regla del historial
function hayHistorialGuardado(): Promise<boolean>      // solo lee: la lista y los mensajes de alguna conversación, de menos de 7 días (2026-12-07)
function cuentaConSesion(): string | null              // el id de `mabel_user`, o el último que vio
function soltarLaCuenta(): void                        // logout()
function guardarBorrador(texto, cuenta): void          // mabel_draft = {cuenta, texto}
function leerBorrador(cuenta): string | null           // sin retirarlo
function recuperarBorrador(cuenta): string | null      // lo da y lo retira, solo a su cuenta
function borrarBorrador(): void
function borrarBorradorAjeno(cuenta): void             // login(): borra el de otra cuenta o sin dueña
```

- **Quién llama a la purga**: `authStore.login()` y `logout()`, el 401 de `atenderErrorDeSesion`, `DeleteAccountModal` (a través de `logout()`) y `DeleteHistoryModal` (que además espera el borrado con `await` antes de seguir).
- **El borrador** se guarda con el id de la cuenta cuya sesión caducó. `cuentaConSesion()` lo lee de `mabel_user` **antes** de que el 401 lo borre y lo recuerda en memoria, porque otro 401 que llega a la vez (el envío del chat y otra petición caducan juntos) ya no lo encontraría en el almacenamiento. `Chat.tsx` lo restaura solo si es de la cuenta del store. Un borrador de una versión anterior, guardado como texto suelto, no tiene dueña y no se devuelve a nadie.
- **Regla para el service worker**: toda regla de `runtimeCaching` que guarde rutas de `/api/` usa un `cacheName` de `CACHES_DE_LA_API`. La prueba carga `vite.config.js` con los complementos sustituidos y le pregunta a cada regla si guardaría las rutas de la API; no lee cadenas de texto, así que una regla que casara «todo lo del propio origen» también cae.

### `malestarDelCheckin.ts` (2026-10-18)

`llegaConMalestar(checkin)`: ánimo ≤ 2 o estrés ≥ 3 en el check-in de la conversación. Pone a Mabel serena (`calm`) en el chat. Vivía en el hook de la sorpresa del saludo (`useSorpresaDelSaludo`), que se retiró con la cara de sorpresa por decisión del PO; la regla se queda. Prueba en `pages/__pruebas__/saludo-sin-sorpresa.test.tsx`.

### `greetings.ts`
```ts
type GreetingPeriod = 'morning' | 'afternoon' | 'evening'
function getGreetingPeriod(hour: number): GreetingPeriod
function getTimedGreeting(name: string, date?: Date): string
```
3 pools hardcoded de 10 frases cada uno. `{name}` placeholder. Random `Math.random()` (no seedeada — queremos variedad entre page loads, patrón Claude.ai). Tono guideline: género-neutral, sin clichés ni exclamaciones múltiples, máximo 1 frase corta. Late night (00–04) folda en `evening`. Browser time = source of truth.

### `severity.ts`
```ts
type SeverityLevel = 1 | 2 | 3 | 4 | 5
const SEVERITY_LABELS: { 1:'Leve', 2:'Baja', 3:'Media', 4:'Alta', 5:'Crítica' }
const SEVERITY_DESCRIPTIONS: Record<SeverityLevel, string>
function severityLong(n): string    // "3 — Media. Atención requerida. ..."
```
Single source of truth para el rubric 1–5 compartido por `safety_events.severity` (auto-calculado por guardrails) y `message_reports.severity` (estudiante). `severityShort` («3 — media») **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-07): nada la llamaba. Los filtros de Reportes y de la cola de crisis y la escala del umbral en Configuración escriben ese mismo texto a mano con `SEVERITY_LABELS`.

### `guardianDeConversacion.ts` (2026-10-17)
```ts
const AVISO_CONVERSACION_NO_ENCONTRADA = 'No encontramos esa conversación'
const AVISO_CONVERSACION_SIN_CONEXION = 'No pudimos abrir esa conversación. Revisa tu conexión e inténtalo de nuevo.'
function avisoDeConversacionInaccesible(err: unknown): string | null
function salirDeUnaConversacionInaccesible(err: unknown, navigate, addToast): void
```
Qué hacer cuando una conversación no se puede abrir (DEF-14, `pulido-del-estudiante`). Lo usan `Chat`, `Voice`, `SessionEnd` y, desde el 2026-12-02, `SessionDetail` al fallar la carga: avisan y llevan a `/home` (el detalle mostraba «Acceso denegado» con cualquier fallo, también un corte de red). Con 404, 403 o 422 dice lo mismo, a propósito (distinguir «no existe» de «es de otra persona» le contaría a quien pruebe enlaces que existe); sin respuesta del servidor, que no se pudo abrir; con un 401 o con el 403 del consentimiento no dice nada, porque «Sesión expirada» y la redirección al consentimiento ya lo atienden. Hasta entonces el chat volvía a Inicio sin decir nada, el modo voz se quedaba con «No se pudo cargar la sesión» y el cierre decía «Gracias por conversar conmigo» ante un id ajeno. Prueba: `utils/__pruebas__/guardian-de-conversacion.test.tsx`.

### `apiError.ts`
```ts
function formatApiError(err: unknown, fallback: string): string
function estadoDeError(err: unknown): number | undefined
function esFalloDeRed(err: unknown): boolean   // sin respuesta y `ERR_NETWORK`; un plazo agotado no cuenta (2026-12-07)
function sinRespuestaDelServidor(err: unknown): boolean // sin red, el tope, un 5xx o un 4xx que no viene de la API (sin `detail`); uno de la API sí es una respuesta (2026-12-07)
```
Coerciona Axios errors a string. Maneja FastAPI 422 `detail: Array<{type,loc,msg,...}>` (sin esto el array llegaba a `<p>{message}</p>` y React crasheaba con "Objects are not valid as a React child"). Usar **siempre** antes de pipear a toast/alert/React text.

**Adoptado de verdad el 2026-09-14** (fase 4): existía desde hacía meses y lo usaba **un solo archivo** (`pages/admin/Config.tsx`); los demás seguían leyendo `err.response.data.detail` en crudo, que es exactamente la bomba que dejó el panel en blanco al teclear en el filtro «Actor». Ahora lo usan 16 archivos más: las 6 pantallas del panel (`Dashboard`, `Users`, `Reports`, `SafetyEvents`, `Metrics`, `AuditLogs`), los 5 modales de admin (`BulkActionModal`, `ChangeRoleModal`, `DisableUserModal`, `EnableUserModal`, `UserDetailDrawer`), `ChangePasswordModal` y las 4 pantallas de auth/consent (`Login`, `Register`, `ResetPassword`, `Consent`).

### `constants/checkin.ts`
Catálogos compartidos del check-in (no es en `utils/`, ver path real). Exporta `FOCUS_OPTIONS`, `FOCUS_LABEL_MAP`, `FOCUS_COLOR_MAP`, `MOOD_LEVELS` (5 niveles caritas → escala 0-10), `SLEEP_QUALITY_LEVELS` (4 niveles categóricos), `STRESS_LEVELS`, `LONELINESS_LEVELS`, `ENERGY_LEVELS` (3 escalas 1–4). Helpers: `moodLevelFromValue(v)` (mapea 0-10 al MoodLevel más cercano), `normalizeFocus(raw)` (string legacy o array → string[]).

### `constants/roles.ts`
Vocabulario de roles del panel — **una sola fuente** (nuevo el 2026-09-14, D-29). Exporta `ROLE_LABEL` (etiqueta completa: `Estudiante` · `Administración` · `Revisión clínica` · `Sistema`), `ROLE_LABEL_COMPACT` (variante corta para el pie del menú lateral y las píldoras de tabla densa, donde «ADMINISTRACIÓN · V1.0 MVP» no cabe en una línea), `STAFF_ROLES` / `isStaffRole(role)`, y el helper `formatRole`. `formatRoleCompact` **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-07): nada la llamaba, y el menú lateral y la cabecera leen `ROLE_LABEL_COMPACT` directamente.

Por qué existe: al nacer `clinical_reviewer` aparecieron cuatro mapas de etiquetas casi iguales en cuatro archivos, y ya diferían entre sí — «Admin» en el menú lateral y en la bitácora, «Administración» en la ficha de usuario. La misma cuenta se llamaba de dos formas en dos pantallas contiguas. Vive en `constants/` y no en `components/admin/` porque `guards/` también necesita saber qué es una cuenta de personal, y un guardia de rutas no debe importar de un modal.

Dos criterios heredados de `consentLabels.ts`: un rol **desconocido** se muestra en crudo en lugar de disfrazarse de «Estudiante» (mejor un identificador raro en pantalla que una etiqueta bonita que miente sobre el privilegio de una cuenta), e `ROLE_LABEL` incluye `system`, que **no** es un valor de `users.role` sino de `audit_logs.actor_role`, para que la bitácora no necesite su propio mapa. `STAFF_ROLES` debe coincidir con `RolDelPersonal` en `backend/app/schemas/vocabularios.py` (la única declaración del servidor desde el 2026-11-03; antes, `_STAFF_ROLES` en `users_service.py`, que ahora la importa): son el mismo contrato escrito dos veces y, si divergen, el panel ofrece un botón que el servidor rechaza. `src/constants/__pruebas__/roles.test.ts` lee ese archivo y falla si divergen. Desde el 2026-09-26 `isStaffRole` sale de `STAFF_ROLES` (antes repetía el literal, y la lista no la importaba nadie): un rol de personal nuevo se añade en un solo sitio.

### `constants/institucion.ts` (2026-10-18, cambio `institucion-en-un-sitio`)
La institución a la que sirve esta instalación, **en un solo sitio** y con el nombre de la universidad escrito solo aquí. Exporta `INSTITUCION` (`nombreCorto`, `nombreLargo`, `articulo` `'la' | 'el'`, `oficinaDeBienestar`, `dominiosDeCorreo`, `colorDeMarca` `#rrggbb` en minúsculas, `lineasDeRespaldo`, `escudo` —las rutas de las dos imágenes desde `public/`— y `pieDeLaPortada`), las formas con artículo `conArticulo`, `de` y `en` («la UMB», «de la UMB», «del ITM», nunca «de el ITM»), y `nombreDeLaApp()`, `descripcionDeLaApp()` (el nombre y la descripción de la PWA) y `textoAlternativoDelEscudo()` («Escudo <nombre largo>»). Hermano de `backend/app/core/institucion.py` con los mismos campos en camelCase (menos `nombre_corto_hablado`, que solo usa el servidor). `constants/__pruebas__/institucion.test.ts` lee el archivo del servidor como texto y falla si los campos que comparten divergen, ata `--mabel-600`, `--color-primary` y `--color-accent` de `index.css` al tono de marca (la escala `--mabel-*` es del producto y no se genera) y comprueba que las dos imágenes del escudo existen. Quién lo lee: el panel (el marcador del filtro «Actor» de la bitácora, el rojo de las gráficas en `components/admin/charts/chartTheme.ts`), `index.html` y el manifiesto de la PWA (abajo), `institucionStore` y, desde la segunda fase (2026-11-02), todas las pantallas del estudiante: `AuthShell` (etiqueta, firma y franja del móvil), la portada (`Bienestar emocional <sigla>`, «en la <nombre largo>» y su pie), el inicio («en la <sigla>»), el rechazo del consentimiento («canales institucionales de la <sigla>»), el lateral (`<sigla> · Bienestar`), `components/sos/lineasDeRespaldo.ts` y el escudo (`components/ui/EscudoDeLaInstitucion.tsx`) que pintan la cabecera del chat, cada grupo de mensajes de Mabel, el inicio, el check-in y el detalle de una conversación. Los dominios del correo ya no se escriben en el cliente: `constants/auth.ts` se retiró y el registro, el inicio de sesión, la recuperación y la portada usan `useCorreoInstitucional`. `constants/__pruebas__/institucion-en-las-pantallas.test.tsx` sustituye el archivo por el de otra institución y monta cada una de esas pantallas: ninguna puede decir ya la universidad de hoy.

**Rutas que no son de `src/`**: `frontend/index.html` ya no escribe la universidad, lleva tres marcadores (`%INSTITUCION_ESCUDO%`, `%INSTITUCION_COLOR%` y `%INSTITUCION_DESCRIPCION%`) que sustituye `frontend/vite/institucion.js`, un complemento de Vite con `transformIndexHtml` en `order: 'pre'`. Un marcador desconocido hace fallar el build nombrándolo. El mismo archivo construye los campos del manifiesto de la PWA que dependen de la institución (`name`, `description`, `theme_color`, `background_color`) y los escudos de `includeAssets`, que `vite.config.js` importa. El HTML y el manifiesto que salen son los de antes; el único cambio es el tono, que sale en minúsculas (`#a51916`). Pruebas: `constants/__pruebas__/institucion-en-el-build.test.ts`.

El vigilante es `backend/tests/test_institucion_en_un_sitio.py`: falla si «UMB», «Manuela» o «Beltrán» aparecen en el código sin comentarios de `frontend/src`, `frontend/index.html`, `frontend/vite.config.js` o `frontend/vite/` fuera de este archivo. No tiene excepciones: los once archivos del cliente del estudiante que la segunda fase (2026-11-02) pasó al archivo vaciaron la lista `PENDIENTES_DE_LA_FASE_2`, y `test_no_quedan_excepciones_en_el_cliente` exige que siga vacía. Cómo adaptar la plataforma: `docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`.

### `constants/eventTypes.ts`
Vocabulario de los tipos de evento de seguridad — **una sola fuente** (nuevo el 2026-09-14, fase 4). Exporta `EVENT_TYPE_LABEL`, `EVENT_TYPE_LABEL_COMPACT` (para leyendas de gráficos y celdas estrechas, donde «Se mostraron líneas de ayuda» no cabe) y el helper `formatEventType`. `formatEventTypeCompact` **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-07): nada la llamaba, y las leyendas del Resumen y de Métricas leen `EVENT_TYPE_LABEL_COMPACT` directamente.

Por qué existe: había **tres** mapas con estas mismas claves —cola de crisis, resumen y métricas— y ya divergían entre sí. Peor: el del resumen listaba siete tipos que **el sistema no escribe nunca** (`crisis`, `suicide_risk`, `self_harm`, `violence`, `abuse`, `guardrail_violation`, `other`), así que la leyenda del donut no casaba ninguno y mostraba los identificadores en crudo.

Los tres valores reales, con su único autor en el backend: `risk_detected` (`guardrails_service`), `redirect_shown` (el navegador al mostrarse el panel de ayuda) y `user_report` (`report_service`). Están restringidos por `Literal` en `backend/app/schemas/guardrails.py`. «Señal de riesgo» y no «Riesgo detectado» a propósito: saltaron unas palabras clave, el sistema no diagnosticó nada. Mismo criterio que `roles.ts` y `consentLabels.ts` — un tipo desconocido se muestra **en crudo** en vez de disfrazarse de otro.

### `constants/reportReasons.ts`
Motivos por los que un estudiante reporta una respuesta de Mabel — **una sola fuente** (nuevo el 2026-09-14, fase 4). Exporta `REPORT_REASON_LABEL` y `REPORT_REASONS` (el orden en que se ofrecen); `formatReportReason` **se retiró el 2026-09-27** (`limpieza-previa`, MUE2-07) porque nada la llamaba. Lo consumen `chat/ReportModal` (donde el estudiante elige) y `admin/Reports` (donde bienestar lee).

Las dos pantallas tenían su propia lista y habían divergido: el estudiante marcaba «Alucinación» y quien revisaba leía «Respuesta inventada». El cambio a «Respuesta inventada» en ambos lados no es cosmético — en un producto de salud mental «alucinación» significa otra cosa, e invita a entender que el **estudiante** tiene alucinaciones cuando lo que dice es que Mabel se inventó un dato. Los valores guardados (`hallucination`, `harmful`, `privacy`, `low_empathy`, `other`) **no** cambian: son el contrato con `message_reports.reason` y con los datos ya recogidos.

### `types/studentOutlet.ts`
```ts
interface StudentOutletContext {
  openCrisis: () => void
  openSettings: (tab?: TabId) => void
}
```
Tipo para `useOutletContext<StudentOutletContext>()` desde cualquier page bajo `StudentLayout`. `TabId = 'privacy' | 'voice' | 'account' | 'arco'` se declara en este mismo archivo (hasta el 2026-11-03 salía del archivo del diálogo, que estaba en `pages/`, y la barra lateral, el menú de la cuenta y el contexto importaban de una página; `paginas-son-rutas.test.ts` lo impide).

## API client (`api/client.ts`)

```ts
const apiClient = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1',
  headers: { 'Content-Type': 'application/json' },
})
```

**Request interceptor**: inyecta `Authorization: Bearer <mabel_token>` desde `localStorage` si existe.

**Response interceptor** (401 y 403):
- Si la URL está en `AUTH_PATHS_WITHOUT_TOKEN = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password']` con match por boundary (exact, `?`, o `/:token`), **propaga el 401 tal cual** — ahí significa "credenciales inválidas", no "sesión expirada". Sin esta guard, login con password mala mostraba "tu sesión venció" (bug 2026-05-23).
- En otro caso llama a `atenderErrorDeSesion` con el borrador del chat (textarea con placeholder match `*mensaje*`). Por eso el backend no responde 401 con una sesión válida: la contraseña actual incorrecta de `PUT /auth/change-password` lo hacía, y cerraba la sesión de quien se equivocaba (hasta el 2026-10-13; ahora es un 403, y `backend/tests/test_contrasena_del_personal.py` fija la regla).

```ts
export function atenderErrorDeSesion(estado: number | undefined, detalle: unknown, borrador?: string | null): void
export function setOnSessionExpired(cb: () => void): void
```

**`atenderErrorDeSesion`** (A-6, 2026-09-26): lo que la aplicación hace ante un error de sesión, venga de donde venga. Con **401** guarda `borrador` en `localStorage.mabel_draft` **a nombre de la cuenta cuya sesión caducó** (sin cuenta no lo guarda), borra las cachés de la API del service worker, limpia `mabel_token`/`mabel_user` y dispara `onSessionExpired()` (si está seteado por `App.tsx`) o redirige duro a `/login`. Con **403 y `consent_status`** manda a `/consent-required`, una sola vez aunque lleguen varios (`consentRedirecting`, que se rearma a los 5 s), sin limpiar el token. Lo demás no lo toca. La comparten el interceptor y la ruta `fetch` del chat (`chatStore.sendMessage`, que no pasa por axios porque consume el stream), que le pasa el texto que intentaba enviar y después sigue lanzando `MensajeNoEnviado` para que la pantalla lo devuelva al cuadro. Hasta esa fecha la lógica vivía solo en el interceptor: si el token caducaba justo al enviar, el estudiante perdía lo escrito y no veía el aviso. Tests: `src/stores/__pruebas__/chatStore.test.ts` (401 en chat y en voz, 403 de consentimiento y de otro tipo) y `src/api/__pruebas__/errores-de-sesion.test.ts` (el interceptor, por axios). El interceptor encuentra el cuadro del chat por su nombre accesible (`textarea[aria-label="Mensaje para Mabel"]`, el de `Composer`) desde el 2026-10-17 (`pulido-del-estudiante`): hasta entonces buscaba un `placeholder` con «mensaje», que solo tenía el de la espera del primer mensaje, y con el de siempre («Cuéntame qué necesitas hoy…») el borrador se perdía. Lo destapó acortar ese texto a «Mabel está escribiendo…» (DEF-07).

Callback set por `App.tsx` para mostrar `SessionExpiredModal` en lugar de redirect duro.

## Los tipos de la API (`api/tipos.ts`, `api/generado/`; cambio `contratos-en-las-fronteras`, 2026-11-03)

El cliente ya no escribe a mano la forma de lo que responde el servidor: la toma del contrato que el servidor publica.

- **`api/generado/openapi.json`**: el documento OpenAPI de la aplicación, que escribe `python -m scripts.exportar_openapi` desde `backend/` (y que `backend/tests/test_contrato_publicado.py` exige al día).
- **`api/generado/esquema.d.ts`**: los tipos generados de ese documento con `openapi-typescript` (`npm run api:tipos`). Solo tipos: es un `.d.ts` y nada de él llega al bundle. `--default-non-nullable false`, para que un campo con valor por defecto que puede faltar (el `risk_detected` del cierre del chat, el `safety_hidden_for_cohort` del Resumen) no se genere como si llegara siempre. El CI corre `npm run api:comprobar` (lo mismo con `--check`) antes de `tsc`. ESLint y Prettier no miran `api/generado/`.
- **`api/tipos.ts`**: los tipos con nombre propio, alias de los generados: los vocabularios cerrados (`Rol`, `RolDeActor`, `EstadoDeEvento`, `EstadoDeReporte`, `MotivoDeReporte`, `EstadoDeConsentimiento`, `EstadoDelModelo`), las respuestas de todas las llamadas de `api/*.ts` (sesiones, mensajes, cuenta, consentimiento, preferencias, la ficha y el listado de cuentas, reportes, eventos, bitácora, configuración, el modelo, el Resumen y las cuatro pestañas de Métricas, `/llm/health`) y los cinco eventos del chat. El resto del cliente importa de aquí y no toca `components['schemas'][…]`.
- **`api/eventosDelChat.ts`**: `leerEvento(dato)`, que reconoce cada evento del stream del chat por sus claves y lo devuelve con su tipo y una etiqueta (`riesgo`, `texto`, `cierre`, `error` o `firma`). Las mismas reglas con que `chatStore` despachaba antes de tener tipos, en el mismo orden; tolerante como antes (un cierre parcial es un cierre, lo que no reconoce se ignora). `chatStore.sendMessage` despacha sobre esa etiqueta y no ha movido el `fetch`, la lectura con `pendiente` ni el trato de los errores de sesión.

**Qué rompe `tsc` desde ahora.** Un campo que el servidor renombra o quita, donde se use con su tipo generado. Un rol nuevo sin etiqueta (`ROLE_LABEL` y `ROLE_LABEL_COMPACT` llevan `satisfies Record<RolDeActor, string>`), sin casa (`ROLE_HOME`) o sin reconocer al hidratar la sesión (`ROLES_RECONOCIDOS` en `authStore`). Un motivo de reporte nuevo sin etiqueta (`satisfies Record<MotivoDeReporte, string>`). Un estado de evento nuevo sin nombre ni tono (`EstadoDeEvento` es el alias generado). Los mapas siguen indexándose con cualquier texto, porque lo que llega de una fila antigua o de un servidor más nuevo cae en su función de respaldo (`formatRole`, `nombreDelEstado`…).

Pruebas: `api/__pruebas__/eventos-del-chat.test.ts` (lee el casete del servidor, `backend/tests/datos/sobre_del_chat.json`, y cada evento sale con la forma que le da el discriminador del servidor; más los cierres con riesgo, los parciales y lo que se ignora) y `api/__pruebas__/capa-de-api.test.ts` (lo generado son solo tipos; no vuelve a declararse ningún tipo de respuesta de los retirados; los mapas usan los alias generados; nadie fuera de `api/` importa el cliente) y `api/__pruebas__/llamadas-del-estudiante.test.ts` y `llamadas-del-panel.test.ts` (método, ruta, cuerpo, opciones y retorno de cada función, y que su ruta es una del contrato: `contrato.ts` lee `generado/openapi.json`).

## Las llamadas a la API, por dominio (`api/*.ts`; cambio `contratos-en-las-fronteras`, 2026-11-03)

Una página, un componente, un almacén o un hook **no escriben rutas ni importan `apiClient`**: llaman a una función del módulo de su dominio, que usa el cliente y devuelve los datos con el tipo del contrato (`api/tipos.ts`). Las rutas, los parámetros y las cabeceras son los de siempre; quien llama sigue decidiendo qué hace con un error (los módulos no lo capturan, para que el 401, el 403 de consentimiento y el 409 lleguen intactos). Una función cuya respuesta nadie lee devuelve `void` y no toca `res.data`.

| Módulo | Qué recoge |
|---|---|
| `sesiones.ts` | `GET/POST /sessions`, `GET /sessions/{id}`, los mensajes, renombrar, terminar, guardar el check-in, ocultar, eliminar, la valoración. Las usan `chatStore`, `CheckIn`, `HeartRating`, la barra lateral y `SessionDetail` |
| `saludo.ts` | `POST /sessions/{id}/greeting`: `pedirSaludo`, `leerSaludoDelFlujo`, `SaludoSinRespuesta` y `avisoDelSaludoFallido` (salieron de `chatStore`; `Chat`, `Voice` y su prueba importan de aquí) |
| `reportes.ts` | reportar un mensaje y consultar si ya se reportó |
| `cuenta.ts` | iniciar sesión, registrarse, recuperar y cambiar la contraseña, cambiar el nombre |
| `consentimiento.ts` | la versión vigente, la situación de la cuenta, aceptar, reaceptar, reducir el alcance, revocar |
| `preferencias.ts` | leer y guardar las preferencias |
| `controlDeDatos.ts` | apagar y reactivar el historial, borrar las conversaciones, eliminar la cuenta, la exportación ARCO (JSON y CSV) |
| `sos.ts` | las líneas de ayuda y el registro de que se mostró el panel |
| `salud.ts` | `/llm/health`, para el chip del chat |
| `institucion.ts` | `GET /system-config/institution`, pública |
| `admin/listados.ts` | `leerListado<T>(ruta, parámetros)`: el `GET` paginado de los cuatro listados del panel, que lee `useListadoAdmin` (conserva su firma: cada página le pasa su ruta y el tipo generado de su listado) |
| `admin/reportes.ts` | la cola de reportes del panel: la página suelta que piden las tarjetas y el cambio de estado; y las rutas del listado y del CSV, que pasan las páginas al hook y al botón de exportar |
| `admin/eventos.ts` | la cola de crisis: el cambio de estado, el recuento de pendientes de revisión clínica y las rutas del listado y del CSV |
| `admin/bitacora.ts` | las rutas del listado y del CSV de la bitácora, que no tiene más llamada que esas |
| `admin/exportaciones.ts` | `descargarCsv(ruta, parámetros)`: el archivo CSV de las cuatro exportaciones, que sigue siendo una descarga |
| `admin/configuracion.ts` | todas las claves de `system_config` y guardar una (con o sin la cabecera `X-Study-Lock-Override`), las versiones del consentimiento (leer, crear el borrador, publicar, eliminar), el estado de los servicios, la información y la prueba del modelo y elegir el motor activo |
| `admin/metricas.ts` | el Resumen (`/admin/dashboard`), `leerMetricas<T>(ruta, parámetros)` —las cuatro pestañas de Métricas, que lee `useTabFetch` con el tipo generado de cada una— y las rutas de las pestañas y del CSV |
| `admin/usuarios.ts` | los grupos, la ficha de una cuenta, deshabilitar, reactivar, cambiar el rol, el correo y el grupo, el grupo en lote, las acciones en lote y el alta de revisión clínica |

Lo único que se importa de `api/client` fuera de `api/` son sus dos funciones de sesión, `atenderErrorDeSesion` (la usa `chatStore`, cuyo `fetch` del stream no pasa por axios) y `setOnSessionExpired` (la usa `App`). Lo vigilan dos guardas que no dependen una de otra:

- **ESLint**, `no-restricted-imports` en `eslint.config.js`: prohíbe importar de `**/api/client` todo salvo esas dos funciones —el cliente por defecto y el `import *` incluidos— en cualquier archivo de `src/` que no sea de `api/`, de las pruebas (`__pruebas__`, `*.test.*`, `test/`). Las pruebas quedan fuera porque importan el cliente para simularlo.
- **`api/__pruebas__/capa-de-api.test.ts`** recorre el código y falla, nombrando el archivo, si otro importa el cliente; sin lista de excepciones desde el 2026-11-03 (hasta entonces nombraba los 49 archivos que todavía lo hacían, y solo podía bajar).

**Para añadir una llamada**: una función en el módulo de su dominio (`async`, con el tipo del contrato en el retorno y `void` si nadie lee la respuesta), una línea en `api/__pruebas__/llamadas-del-estudiante.test.ts` o `llamadas-del-panel.test.ts` con su método, ruta, cuerpo y retorno —la prueba comprueba además que la ruta existe en `generado/openapi.json`—, y el alias que falte en `api/tipos.ts`. Si la ruta es nueva en el servidor, primero se exporta el contrato (`python -m scripts.exportar_openapi`) y se regeneran los tipos (`npm run api:tipos`).

## Diagrama de dependencias (alto nivel)

```
                    ┌────────────────────────────────────────┐
                    │                App.tsx                 │
                    │  (BrowserRouter, ToastContainer,       │
                    │   SessionExpiredHandler)               │
                    └────────────────────┬───────────────────┘
                                         │
            ┌────────────────────────────┼────────────────────────────┐
            │                            │                            │
       PublicRoute                ProtectedRoute               (catch-all)
                                         │
                ┌────────────────────────┼─────────────────────────┐
                │                                                  │
       RoleGuard("student")                              RoleGuard("admin")
                │                                                  │
         ConsentGuard                                        AdminLayout
                │                                            │   │  │
       (Onboarding free)                              AdminSidebar HeaderOutlet
                │                                            │
         StudentLayout                                       └──> pages/admin/*
            ├── StudentSidebarV3                                    │
            │     ├── UserMenu                                      ├── DataTable
            │     ├── SessionSearchModal                            ├── FilterBar
            │     └── ConfirmDeleteSessionModal                     ├── Pagination
            ├── SosPanel                                            ├── MetricCard + InfoHint
            ├── Settings (modal)                                    ├── charts/*
            │     └── primitives/* + ChangePasswordModal,           ├── BulkActionModal
            │       ConfirmHideHistoryModal, DeleteAccountModal,    ├── DisableUserModal
            │       RevokeConsentModal, ArcoExportModal             ├── EnableUserModal
            └── <Outlet /> OnboardingGuard                          ├── UserDetailDrawer
                  └── pages/*  (Home, Chat, Voice, CheckIn, …)      └── ExportCsvButton
                        ├── Composer  ──> useSpeechRecognition
                        ├── SessionHeader (SosButton + CheckinContextPopover + menú «···»)
                        ├── LlmStatusChip ──> useLlmPrewarm
                        ├── StreamingIndicator ──> useEsperaDelModelo (useElapsedSeconds + useLlmPrewarm)
                        ├── HeartRating
                        ├── LayeredMabelAvatar + ReactiveRings (Voice, Chat, Home)
                        ├── ReportModal
                        └── SuggestionChip
                        ↓
                  useChatStore, useAuthStore, usePreferencesStore,
                  useToastStore, useTts, useSubtitles
                        ↓
                  api/client (Axios + JWT interceptor)
                  + fetch en chatStore para el SSE del chat: va fuera de axios
                    y comparte atenderErrorDeSesion con el interceptor
                  + pedirSaludo: el SSE del saludo, entero y por axios
```

## Cambios recientes notables (post-2026-03-01)

- **«Omitir» y el panel SOS abierto con el botón (2026-12-07)**: dos defectos que se hallaron al corregir los manuales.
  1. **MU-11**: «Omitir» en el último paso de `Onboarding` mandaba `updatePreferences({})`, y el servidor ponía sus valores: se perdía también lo elegido en el primer paso. Ahora guarda lo del primer paso y deja el último con los valores por defecto que enseña la pantalla, como «salta el paso actual, sin elegir». En el primer paso pasa al segundo y ese paso también queda con sus valores por defecto: antes conservaba lo que se hubiera tocado. Pruebas: `pages/__pruebas__/configuracion-inicial-omitir.test.tsx`.
  2. **MT-21**: con el panel SOS abierto con el botón, Mabel seguía hablando y el modo voz seguía escuchando; solo callaban con `riskDetected`. Ahora callan con `riskDetected || sosOpen`, el dictado del chat y el de Inicio se cortan, y lo que el panel calló no se relee al cerrarlo (ver `SosPanel`). Pruebas: `components/layout/__pruebas__/panel-sos-abierto.test.tsx`, `pages/__pruebas__/panel-sos-en-voz.test.tsx`, `pages/__pruebas__/lectura-con-el-panel-sos.test.tsx`, `pages/__pruebas__/inicio-con-el-panel-sos.test.tsx` y `stores/__pruebas__/vaciar-historial.test.ts`.
- **Sin respuesta que decida (2026-12-07)**: dos fallos que ya existían, arreglados después de la ronda de la PWA de la entrada siguiente. Ahora solo una respuesta del servidor decide en los dos guardianes.
  1. En una red que no contesta (un portal cautivo, la señal débil del celular), la primera consulta de `ConsentGuard` y de `OnboardingGuard` se quedaba colgada, y la pantalla, cargando para siempre. Ahora, a los 20 s sin respuesta se decide como sin respuesta sin cortar la petición: si contesta después (una red lenta pero viva), manda lo que conteste. Un tope fijo habría roto las redes lentas: a quien ya había dado el consentimiento le habría pedido darlo otra vez.
  2. Cualquier fallo que no fuera un 404 al leer las preferencias (un 5xx durante un despliegue, por ejemplo) mandaba a la configuración inicial a quien ya las tenía, y completarla, o «Omitir», las sobrescribía. En el consentimiento, un fallo mandaba a «necesitas aceptar el consentimiento». Ahora, sin respuesta del servidor (`sinRespuestaDelServidor`: sin red, el tope, un 5xx o un 4xx que no viene de la API, como el reto de Cloudflare; o 20 s sin contestar): con historial guardado se entra a releerlo, y sin él se espera (`waitingForServer`, y `WAITING` en `ConsentGuard`), con un aviso a la vista, las líneas de ayuda de respaldo (`ui/EsperandoRespuesta`: la espera puede durar lo que una caída) y otra pregunta en cuanto hay red. Un 4xx de la API (una cuenta deshabilitada, una sesión que ya no vale) sí es una respuesta: en el consentimiento decide como antes, y borra la caché (tampoco una cuenta deshabilitada relee sin red); en las preferencias deja de cargar, como antes, porque ahí el servidor tampoco deja guardar. A la configuración inicial lleva un 404 de la API; uno del borde, en HTML, es sin respuesta. La espera del consentimiento deja cerrar la sesión, y la barra lateral, esperando, no dice «Historial desactivado». A la configuración inicial solo lleva un 404, y al consentimiento, una respuesta que no sea `ok`. La pantalla `Onboarding` también espera en vez de enseñar el formulario.
  3. Tras una respuesta (las preferencias o un 404), un fallo pasajero ya no cambia nada, y una respuesta vieja (la primera, que no se corta) no pisa la de una pregunta posterior: un reintento o un guardado, que además descarta las lecturas que estaban en vuelo. Mientras se carga, se relee o se espera, `updatePreferences` no guarda nada.
  Pruebas: `guards/__pruebas__/guardianes-sin-red.test.tsx`, `stores/__pruebas__/preferencias-sin-red.test.ts`, `utils/__pruebas__/sin-red.test.ts` y `pages/__pruebas__/configuracion-inicial-sin-respuesta.test.tsx`.
- **La aplicación sin red (2026-12-07)**: arreglos de la ronda de validación de la PWA, con las correcciones de la revisión de código.
  1. Al abrir la aplicación instalada sin conexión, `ConsentGuard` y `OnboardingGuard` tomaban la petición fallida como «sin consentimiento» y «sin configuración inicial». Ahora, si no hubo respuesta (`esFalloDeRed`) y el navegador guarda historial de la cuenta, dejan entrar a releerlo. `hayHistorialGuardado` solo lee la caché `mabel-sessions-history`, y cuenta si guarda la lista y los mensajes de alguna de sus conversaciones, de menos de 7 días. Son los mensajes los que dicen que hay algo que releer: con el historial apagado el servidor no guarda ninguno, y un título no lo prueba, porque el estudiante puede poner nombre a una conversación sin historial. Vuelven a preguntar cuando hay red, con `useReintentoSinRed`: al evento `online` y cada 20 s con red, sin empezar otro intento mientras el anterior siga en curso, y cada petición con un tope de 20 s (`READ_REQUEST_TIMEOUT_SECONDS`), para que una colgada no detenga los reintentos. Al volver a preguntar solo decide una respuesta del servidor, así que un fallo de red, un tope agotado o un 5xx no echan a nadie, aunque la lista guardada haya caducado mientras tanto. Sin ese historial, o ante otra respuesta en la primera pregunta, deciden como antes. Sin red, `StudentSidebarV3` muestra la lista guardada en vez de «Historial desactivado» (`offlineReread`). Mientras las preferencias sigan sin confirmar, `chatStore.createSession` las confirma antes de empezar una conversación, y `chatStore.sendMessage` antes de enviar un mensaje (si el historial está apagado, el aviso de que no se guarda ya está a la vista cuando el mensaje sale). Si no puede, falla como sin red y la pantalla lo dice: el chat las necesita (el historial, el check-in, la voz). Tampoco se guardan cambios de Ajustes sin conocer lo guardado. Al entrar y al salir, el almacén de preferencias vuelve a empezar. No se guarda nada nuevo en el dispositivo. Lo que se cambie desde otro aparato (revocar, apagar o borrar el historial) llega a este cuando tiene red, y entonces se borra: es el límite de leer sin red, que ya existía con la aplicación abierta.
  2. Las cachés de la API se borran también en estos casos, porque sin un consentimiento vigente, o con el historial apagado, no se relee nada sin red:
     - al revocar el consentimiento (`RevokeConsentModal`, que espera el borrado);
     - ante el 403 de consentimiento (`atenderErrorDeSesion`);
     - cuando `ConsentGuard` o la pantalla `ConsentRequired` reciben un estado distinto de `ok`. Este segundo borrado recoge lo que una petición en vuelo pudo guardar;
     - al apagar el historial (`useHistorialYAlcance`), antes de volver a pedir la lista;
     - cuando las preferencias llegan con el historial apagado (`preferencesStore`), por si se apagó desde otro aparato;
     - al quitar o borrar una sola conversación, desde la barra lateral (`StudentSidebarV3`) o desde su detalle (`SessionDetail`, que ahora también vuelve a pedir la lista), antes de volver a pedirla.
  3. `ForgotPassword`: sin conexión decía «Si el correo está registrado, recibirás un enlace…» sin haber enviado nada. Ahora, si el fallo es de red y el aparato sabe que no tiene red (`navigator.onLine === false`), avisa «No pudimos enviar la solicitud. Revisa tu conexión e inténtalo de nuevo.». Cualquier respuesta del servidor, un plazo agotado o un corte con red siguen mostrando lo de siempre (anti-enumeración, D-03).
  4. `StudentSidebarV3` reserva `--offline-banner-h` como el `<main>`: el aviso tapaba el menú de la cuenta (Ajustes, Cerrar sesión).
  5. `Home`: si no se pudo empezar la conversación, lo escrito o lo dictado vuelve a la caja.
  Pruebas: `guards/__pruebas__/guardianes-sin-red.test.tsx`, `hooks/__pruebas__/reintento-sin-red.test.tsx`, `hooks/__pruebas__/apagar-historial-borra-la-cache.test.tsx`, `pages/__pruebas__/consentimiento-requerido-borra-la-cache.test.tsx`, `stores/__pruebas__/preferencias-sin-red.test.ts`, `stores/__pruebas__/empezar-sin-confirmar.test.ts`, `components/layout/__pruebas__/quitar-una-conversacion-borra-la-cache.test.tsx`, `pages/__pruebas__/detalle-borrar-borra-la-cache.test.tsx`, `utils/__pruebas__/sin-red.test.ts`, `stores/__pruebas__/sesion-en-el-dispositivo.test.ts` (el plazo de la regla), `api/__pruebas__/errores-de-sesion.test.ts` (el 403), `components/settings/__pruebas__/revocar-borra-la-cache.test.tsx`, `components/layout/__pruebas__/barra-lateral-sin-red.test.tsx`, `pages/__pruebas__/inicio-sin-red.test.tsx` y `pages/__pruebas__/recuperar-con-limite.test.tsx`.
- **Lo que el navegador guarda de una sesión (cambio `sesion-y-cabeceras`, grupo 3, 2026-10-17)**: `utils/sesionEnElDispositivo.ts` borra las cachés de la API del service worker al entrar, salir, recibir un 401, borrar la cuenta y suprimir el historial (`DeleteHistoryModal`, grupo 5); el borrador de `mabel_draft` lleva el id de su cuenta y solo vuelve a ella; `DeleteAccountModal` pasa por `logout()`. Una prueba lee `vite.config.js` y falla si una regla guarda `/api/` en una caché que la purga no conoce.
- **Saludo con latido (cambio `saludo-con-latido`, 2026-10-17)**: el saludo llega en un stream de eventos con latido, como los mensajes, y `Chat.tsx` y `Voice.tsx` lo piden con `pedirSaludo` (`stores/chatStore.ts`), que lo lee entero con axios y lanza `SaludoSinRespuesta` si el stream termina sin el saludo. No cambia nada visible. Las e2e que simulan `/greeting` responden con `respuestaDelSaludo` (`e2e/apoyo.ts`).

- **Flujo del estudiante (cambio `flujo-del-estudiante`, 2026-09-26)**: sin historial, el saludo se queda en el hilo en memoria (`anadirSaludoEnMemoria`) y no se vuelve a pedir, la conversación abierta recuerda lo hablado devolviendo sus turnos firmados como `contexto`, y `AvisoSinHistorial` avisa en el chat y en voz de que no se guarda; el lector del stream ya no pierde un evento partido entre dos lecturas; el envío por `fetch` atiende 401 y 403 como el interceptor (`atenderErrorDeSesion`); `SessionDetail` usa `fechaDelEstudiante` y no pinta «Invalid Date»; ningún texto del estudiante queda por debajo de 4,5:1 y `tokens-de-color.test.ts` mide los usos —tampoco el turno anterior del modo voz, que en móvil se atenuaba con `opacity: 0.55` (blanco sobre rojo a 3:1) y ahora se atenúa con colores (`ATENUADO` en `Voice.tsx`: blanco sobre `--mabel-500`, `--ink-500` sobre blanco), que axe mide igual que lo pinta el navegador—; y el panel de administración sale de la carga inicial y del precache (`React.lazy`, trozos `panel-`, `comprobar-carga-inicial.mjs`), con cada trozo envuelto en `conRecargaSiFaltaElTrozo` para que una pestaña abierta antes de un despliegue se recupere sola. En la validación, el aviso de Voz pasó al pie de la conversación para no quitarle alto a Mabel, y Voz conserva el saludo que llega con la pantalla cerrada.

- **Pulido para quien no es técnico (fase 4 de la reforma del panel, 2026-09-14)**: `ui/ErrorBoundary` (la primera de la aplicación) cableada en `App.tsx` con `resetKey` = ruta; `auth/PasswordRules` compartido por Register/ResetPassword/ChangePasswordModal; `constants/eventTypes.ts` y `constants/reportReasons.ts` como fuentes únicas (tres y dos mapas duplicados, respectivamente, que ya divergían); `hasNonZeroValues` en `admin/charts/chartData.ts`; `settings/primitives/Input` acepta `autoComplete`; `formatApiError` adoptado en 16 archivos más; `MetricCard` deja de truncar el rótulo; el filtro «Actor» de la bitácora se retrasa 350 ms y depende campo a campo (con el objeto `filters` entero, 9 teclas producían 10 consultas pese al retraso); etiquetas del panel traducidas y alineadas entre menú, miga de pan y título de página. Ver `docs/ADMIN_PANEL.md`.

- **Rol de revisión clínica (D-29, 2026-09-14)**: `constants/roles.ts` como única fuente del vocabulario de roles; `RoleGuard` acepta varios roles y exporta `ROLE_HOME`/`homeForRole` (que ahora usan también `PublicRoute` y `Login`); `App.tsx` parte `/admin/*` en dos bloques hermanos (compartido con el revisor vs. solo admin); el menú lateral se filtra por rol y esconde los grupos vacíos; `adminStore.fetchOnce` se bifurca a `/admin/safety-events/pending-count`; nuevos `ChangeRoleModal` y `StudentFilePanel`; `AdminHeader` muestra el rol real en vez del literal «Admin».

- **Rediseño del chat «cuaderno de bienestar» (D-25, 2026-09-07)**: `MabelPortrait` sustituye al escudo en el hilo; agrupación de mensajes; acciones visibles en táctil; streaming con Markdown progresivo; «Ir al final»; estado «Finalizada»; header con una sola píldora de estado (`LlmStatusChip` + `sessionEnded`); composer con clases (`Composer.css`), dictado en vivo y solo iconos en móvil; panel del avatar desmontado en móvil; `SosPanel` único en el layout (`openCrisis`/`openCrisisAuto`); `OfflineBanner` abajo. Estilos del hilo en `Chat.css`. Fuentes Nunito + Fraunces por `<link>`; rampa `--ink` cálida; keyframes bajo `prefers-reduced-motion`.

- **Espera en frío (cambio `espera-en-frio`, 2026-09-26)**: dos perfiles de espera, caliente y de arranque en frío, elegidos por `/llm/health` y calibrados con una medición de Mabel-Gemma4 en Modal (`constants/llmWait.ts`); en frío ningún aviso invita a reintentar antes del tope y no hay cuenta atrás por segundos: la duración típica se dice una vez en palabras y queda a la vista, rotulada («suele tardar…»), mientras es cierta; la etapa no retrocede si el modelo cambia de estado a mitad, salvo cuando un fallo del caliente resulta ser un arranque en frío; el saludo cuenta y escala en Chat y en Voz, y en Voz el micrófono espera al saludo desde que se abre la pantalla (decisión del PO). Todo pasa por el gancho nuevo `useEsperaDelModelo`.
- **LLM wait UX en 3 capas** (audit 2026-05-24):
  - `LlmStatusChip` (button con popover, no `<span title>` legacy).
  - `StreamingIndicator` (entonces 5 stages pre-token + 1 post-token; desde 2026-09-26, por etapa y perfil).
  - `useElapsedSeconds` con grace period 600 ms anti-flicker.
- **`LayeredMabelAvatar` + `ReactiveRings`** — avatar 2D por capas SVG (Figma) en Voice, Chat y Home; voz en navegador (Web Speech API). Sustituyó a `MabelAvatar` el 2026-09-06 al integrar el trabajo del equipo.
- **Admin lifecycle**: `BulkActionModal`, `UserDetailDrawer`, `DisableUserModal`, `EnableUserModal`, `ExportCsvButton`, `InfoHint`, `FilterBar`, `DataTable`, `MetricCard`, `Pagination`, `AdminHeader`, `AdminLayout`, `AdminSidebar`. Mobile drawer responsive en `<768px`.
- **Settings modal global** — `Settings` ya no es ruta sino modal triggereado vía `openSettings(tab?)` del Outlet context. `/settings` redirige a `/home`.
- **`HeartRating`** — banner post-session UPSERT idempotente.
- **`SessionSearchModal`** — spotlight Cmd-K-style con keyboard nav.
- **`ConfirmDeleteSessionModal`** — pattern del agente ético: tipear "CONFIRMAR" antes de hard-delete.
- **`SuggestionChip`** — chips del Home reskin Cap 6.3.
- **Lazy session creation** — sidebar «Nueva conversación» navega a Home sin POST. La sesión nace en el primer submit (chat) o submit del check-in.
- **`SosButton`** — pill rojo inline reemplaza al FAB bottom-right `SosFab` (este último persiste como legacy).
- **Mobile responsive**: hamburger flotante en StudentLayout, drawer 272 px con backdrop, `AdminLayout` drawer 220 px con backdrop.
- **`EscudoDeLaInstitucion`** (antes `UmbAvatar`) sustituyó el wrapper circular previo del brand — silueta del escudo directo sobre fondo del contenedor.
- **`useTts`** sentence-streaming con protección de abreviaturas y abort cancellation.

## Drift / pendientes

- **Eliminados el 2026-09-07 (D-25, 0 imports)**: `chat/TopBar`, `ui/SosFab`, `ui/Field`, `ui/Slider`, `ui/EmptyState`, `ui/MabelLogo`, `ui/ConnectionError`, `layout/Header`, `App.css`. El SOS vive en `SosButton` (header de cada página) y el `SosPanel` único del layout.
- **`Markdown.tsx`** entiende negritas, cursivas y listas — no soporta headings ni tablas. Pendiente upgrade si el LLM empieza a emitir respuestas más estructuradas.
- **Preferencias retiradas (2026-10-17, decisiones 24, 25 y 49)**: alto contraste, tamaño de letra y el interruptor de resaltar palabras ya no existen en la interfaz (el resaltado está siempre encendido en el chat, como en el modo voz), y el servidor no los guarda. `tts_voice` sigue en `PreferencesData` porque el servidor lo devuelve, pero es inerte: la voz la elige `utils/vozDeMabel`. `preferred_chat_mode='avatar'` sigue sin control.
- **`adminStore.fetchOnce`** no enseña el error, pero sí su efecto: con un fallo pasa a `fallo` y el menú enseña un «?» en vez de una cifra vieja.
