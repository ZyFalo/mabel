## Why

Auditoría UX/UI del chat (2026-09-07, inspección en Chrome + exploración del código): tres sistemas de estilo conviviendo, ~90 tokens definidos y la mitad sin usar (11 tamaños de fuente y 11 radios «a mano»), dos identidades de Mabel en pantalla (escudo UMB en burbujas vs. personaje gris en el panel), acciones invisibles en táctil, contraste AA fallido en el texto legal, copy sin tildes, estados muertos/inalcanzables y dos `SosPanel` montados. El PO pidió un diseño «más profesional y amigable, minimalista pero elegante». Plan aprobado: `~/.claude/plans/ya-estoy-logueado-valida-drifting-valiant.md`; decisión D-25 en `docs/DECISIONES.md`.

## What Changes

Concepto «cuaderno de bienestar»: papel cálido, ilustración a lápiz (avatar gris intencional), rojo UMB como único acento.

- **tokens-and-typography**: Nunito + Fraunces (display, eje SOFT) por `<link>` con preconnect; Inter fuera. Rampa `--ink-600/500/400` cálida y continua con regla de contraste. Escala `--text-*` y radios `--r-*` en uso. Keyframes bajo `prefers-reduced-motion`; `portrait-halo`.
- **chat-skin**: `MabelPortrait` (retrato 32 px de las capas SVG) sustituye al escudo; agrupación por emisor; acciones visibles en táctil; streaming con Markdown progresivo; auto-scroll respetuoso + «Ir al final»; estado «Finalizada»; header con una sola píldora de estado; «Modo voz» solo icono en móvil; composer con clases, `flex-wrap`, solo iconos < 640 px, dictado en vivo y aviso de soporte; cold start por un solo canal; panel del avatar desmontado en móvil; etiquetas en tercera persona; copy con tildes; `role="log"`; `:focus-visible`.
- **cleanup**: `SosPanel` único (`openCrisis`/`openCrisisAuto`); sin N+1 de `reports/check`; mapas del check-in derivados; borrados `chat/TopBar`, `ui/SosFab`, `ui/Field`, `ui/Slider`, `ui/EmptyState`, `ui/MabelLogo`, `ui/ConnectionError`, `layout/Header`, `App.css`.

## Capabilities

### Modified Capabilities

- `chat-skin` — redefine burbujas, header, composer y panel del avatar (delta en `specs/chat-skin/spec.md`).
- `tokens-and-typography` — rampa ink cálida, `--font-display`, uso obligatorio de `--text-*`/`--r-*`.

## Impact

Frontend estudiante: `index.html`, `index.css`, `pages/Chat.tsx` + `Chat.css`, `components/chat/{Composer,LlmStatusChip,HeartRating,CheckinContextPopover}`, `components/voice/{MabelPortrait,LayeredMabelAvatar}`, `components/layout/{StudentLayout,OfflineBanner}`, `hooks/useMediaQuery`, `types/studentOutlet`. Home y Voice heredan tokens/fuentes/Composer sin rediseño. Backend intacto.
