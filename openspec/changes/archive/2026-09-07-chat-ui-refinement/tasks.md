## Tasks

### P0 — Fundamentos (`a32da29`)
- [x] 1. Fuentes por `<link>` + preconnect (Nunito, Fraunces); retirar `@import` e Inter; `--font-display` real.
- [x] 2. Rampa `--ink-600/500/400` cálida (8.0 · 5.6 · 3.9 :1); disclaimer legal ≥ `--ink-600`.
- [x] 3. Keyframes bajo `prefers-reduced-motion: no-preference`; bloque `reduce` apaga `animate-*` y el halo.
- [x] 4. `Skeleton`/`Toast` a tokens; copy con tildes en 13 archivos; «Modo voz» en Ajustes/Onboarding.

### P1 — Hilo y burbujas (`6c124fb`)
- [x] 5. `MabelPortrait` (+ CSS) y `useMediaQuery`.
- [x] 6. Agrupación por emisor; clases `chat-bubble*`, `chat-meta`, `chat-actions` (`Chat.css`); acciones visibles en táctil.
- [x] 7. Streaming con `<Markdown>`; eliminar cursor inalcanzable; auto-scroll respetuoso + «Ir al final».
- [x] 8. Sesión finalizada: píldora + tarjeta de solo lectura; landing con retrato y display.

### P2 — Header y composer (`bb14ab7`)
- [x] 9. `LlmStatusChip` con `sessionEnded`/`compact`; retrato + título display en el header; chip al grupo izquierdo.
- [x] 10. «Modo voz» solo icono < 768; ribbon de rating con `mobile-fab-safe-left`.
- [x] 11. Composer: `Composer.css`, `flex-wrap`, solo iconos < 640, `liveTranscript`, `micUnsupported`, `:focus-visible`.
- [x] 12. Cold start por un solo canal («hasta 90 s»); `OfflineBanner` abajo.

### P3 — Panel del avatar (`34330a3`)
- [x] 13. Aside desmontado en móvil; papel liso; «Mabel» en display; etiquetas en tercera persona; timers JS respetan reduced-motion.

### P4 — Limpieza (`dfe1b4c`)
- [x] 14. `SosPanel` único con `openCrisisAuto`; N+1 de reportes acotado; mapas del check-in derivados; 9 archivos muertos borrados; imports muertos.

### P5 — Docs
- [x] 15. D-25, PO-2 superseded, PO-6 real; CLAUDE.md §Design System; FRONTEND_COMPONENTS, INTERFACES_MVP, TESTING_STRATEGY §7.1; este cambio OpenSpec.

### Pendiente
- [ ] 16. Verificación visual completa en Chrome (checklist TESTING_STRATEGY §7.1) y `/review` multiagente sobre P0–P4 cuando la cuota lo permita.
