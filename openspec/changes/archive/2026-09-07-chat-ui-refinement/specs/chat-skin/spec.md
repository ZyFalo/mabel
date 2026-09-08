## MODIFIED Requirements

### Requirement: Identidad de Mabel en el hilo
Cada grupo de mensajes de Mabel SHALL ir acompañado de `MabelPortrait` (32 px, circular, recortado de las capas SVG del avatar) en su primera burbuja. El escudo UMB (`UmbAvatar`) NO SHALL aparecer en el hilo.

#### Scenario: Grupo de mensajes consecutivos
- **WHEN** Mabel envía dos mensajes seguidos
- **THEN** el retrato aparece solo junto al primero, la hora y las acciones solo bajo el último, y el espacio entre ambos es 6 px

### Requirement: Burbujas
Las burbujas SHALL usar `.chat-bubble` (`--text-md`, `line-height 1.55`, padding 11×15). Usuario: `--mabel-600`, radios `--r-xl --r-xl --r-xs --r-xl`. Mabel: `--white`, hairline `--ink-200`, sin sombra, radios `--r-xs --r-xl --r-xl --r-xl`. Ancho máximo `min(560px, 75%)`; hilo a 760 px.

### Requirement: Acciones por mensaje
Copiar y reportar SHALL ser visibles sin hover en dispositivos táctiles (`@media (hover: none)`) y aparecer en hover/`focus-within` en escritorio. Los botones SHALL tener `:focus-visible` con `--ring-mabel`.

### Requirement: Streaming
El texto en streaming SHALL renderizarse con el mismo `<Markdown>` que el mensaje final. El scroll SHALL seguir el hilo solo si el usuario está a < 120 px del final; en caso contrario SHALL mostrarse «Ir al final» (sticky).

### Requirement: Sesión finalizada
El header SHALL mostrar la píldora «Finalizada» y el composer SHALL sustituirse por una tarjeta de solo lectura con la fecha de cierre y un CTA «Nueva sesión» → `/home`.

### Requirement: Header
El header SHALL contener, a la izquierda, `MabelPortrait` 28 px + título en `--font-display` + UNA píldora de estado (`LlmStatusChip`: «Activa · <estado LLM>» o «Finalizada»); a la derecha SOS, «Modo voz» (solo icono < 768 px), info del check-in y menú `···`.

### Requirement: Composer
La fila inferior SHALL usar `flex-wrap`; bajo 640 px los botones SHALL mostrar solo icono con `aria-label`/`title`. Mientras el mic escucha SHALL mostrarse el transcript interino; si `SpeechRecognition` no está soportado el mic SHALL estar deshabilitado con explicación. Grabando: `--danger-700` + borde `--danger-600` pulsante.

### Requirement: Cold start
El cold start SHALL comunicarse únicamente por la píldora de estado (y su popover) y el `StreamingIndicator`, con la cifra «hasta 90 segundos». NO SHALL haber toast al enviar ni banner sobre el composer.

### Requirement: Panel del avatar
El aside SHALL montarse solo en ≥ 768 px (no ocultarse con CSS). Fondo `--ink-50`, nombre «Mabel» en `--font-display`, etiqueta de estado en tercera persona.

### Requirement: Movimiento
Toda animación (CSS y timers JS de parpadeo/lip-sync) SHALL desactivarse con `prefers-reduced-motion: reduce`.
