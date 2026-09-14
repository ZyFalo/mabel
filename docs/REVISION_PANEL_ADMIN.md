# Revisión del panel de administración — estado y plan

> **Documento de continuidad.** Escrito el 2026-09-13 para poder retomar la
> reforma sin volver a auditar. Si retomas el trabajo, **lee esto primero**.
>
> **Estado**: fases 1, 2a, 2b y **3** completadas en `release/testing`.
> Siguiente: **fase 4 — pulido para usuario no técnico**.

---

## 1. Por qué existe esta reforma

El PO pidió revisar el panel «con total profundidad», sospechando que «en el
intento de hacerlo completo se pecó de añadir cosas innecesarias o
incompletas». Cuatro auditores revisaron los nueve módulos contra el código y
contra los datos reales de producción.

El diagnóstico lo confirmó, pero lo importante fue otra cosa: lo que fallaba
no era estético. Había un CSV con columnas rotadas, una métrica equivocada por
un factor de 100, dos gráficos vacíos en silencio, un consentimiento que
mentía, y un módulo de crisis que no permite llegar al estudiante.

## 2. Las tres decisiones del PO que gobiernan todo

Se tomaron el 2026-09-13 y condicionan cada fase:

| Pregunta | Decisión |
|---|---|
| ¿Quién usará el panel en el piloto? | **Personal de bienestar de la UMB** — psicólogos u orientadores sin formación técnica. El panel tiene que explicarse solo y priorizar la atención a estudiantes en riesgo. |
| ¿Se puede eliminar funcionalidad? | **Sí, quitar sin miedo.** Menos superficie es mejor panel y menos que sustentar. Lo retirado queda en el historial de git. |
| ¿Qué debe resolver el panel? | Las cuatro: detectar estudiantes en riesgo, recoger datos para la tesis, operar el día a día, y demostrar solidez al jurado. |

Dos decisiones más, tomadas al plantear la fase 3 y la 5:

- **Identidad en eventos de seguridad**: se expondrá **solo bajo un rol
  aparte** (revisor clínico), no para el administrador técnico.
- **SUS y pre/post**: se recogerán con **formularios externos**, así que hace
  falta una vía de importación hacia `survey_responses`.

## 3. Cómo trabajamos (método acordado)

Fase por fase, y en cada una:

1. Instruyo a un equipo pequeño de agentes con la evidencia ya verificada.
2. **Reviso yo el diff** — los informes de los subagentes se verifican, no se
   creen.
3. Levanto backend y Vite y **valido en el navegador** que funciona de verdad.
4. Itero hasta que esté bien.
5. **Me detengo y pido el commit al PO** antes de la siguiente fase.

Se commitea en `release/testing`.

## 4. Fases

| Fase | Alcance | Estado |
|---|---|---|
| **1** | Los cuatro defectos de datos | ✅ `364fb0d` |
| **2a** | Retirar empatía y tres tarjetas | ✅ `b22be49` |
| **2b** | Unificar la ficha de usuario en el panel lateral | ✅ `40e7fce` |
| **3** | Rol de revisor clínico | ✅ validada en el navegador (D-29) |
| **4** | Pulido para usuario no técnico | ✅ validada en el navegador |
| **5** | Los instrumentos del estudio (SUS, pre/post y empatía) | ⏳ **siguiente** |

Acumulado de 1 + 2a + 2b: **≈ 940 inserciones frente a 3 225 supresiones**.
La fase 3 invierte el signo, y conviene decirlo: **≈ 3 490 inserciones frente a 315 supresiones** (30 archivos tocados + 4 nuevos). No contradice el «quitar sin miedo» del PO — lo que se quitó en 1–2b era superficie que no servía a nadie; esto **añade la capacidad que faltaba**, que era el defecto de fondo del panel entero.

### Fase 3 — rol de revisor clínico (la más importante) ✅

**El problema de fondo del panel entero.** `SafetyEvents` registraba detecciones
de riesgo emocional y **no exponía la identidad del estudiante**: ni `user_id`,
ni correo, ni enlace; el CSV solo emite un hash irreversible. Un psicólogo veía
«ideación suicida, severidad 5», podía marcarla como revisada y escribir una
nota — y no podía saber quién era, contactarlo ni derivarlo.

Comparación que lo resume: el módulo de *Reportes*, mucho menos crítico, **sí**
enlaza al estudiante. El de crisis, no.

Lo que se hizo (detalle completo en **D-29** y en `docs/ADMIN_PANEL.md` §4.bis):

- Rol `clinical_reviewer` en `users.role`, migración `014_clinical_reviewer_role`,
  y guardas en el backend (`require_roles` / `require_admin_or_reviewer`).
  **La migración amplía DOS CHECK**, no uno: sin `chk_audit_logs_actor_role` el
  rol existe pero no puede escribir en la bitácora y, como el audit vive en la
  transacción del caller (D-12), eso no degrada — aborta cualquier acción suya.
- Identidad visible **solo para ese rol**, con `view_student_identity` en la
  bitácora: una fila por consulta, con los eventos, las personas y los filtros.
- Ficha del estudiante: **no** se reutilizó `/admin/users?user=<uuid>` como
  decía el plan. Se hizo un `StudentFilePanel` propio, de solo lectura, porque
  el panel administrativo deshabilita, elimina y cambia cohorte, y nada de eso
  le corresponde a quien revisa por motivos clínicos. Dos paneles parecidos que
  hacen cosas distintas es lo que se quiere aquí; fundirlos reabriría la puerta.
- Orden de triaje: estado pendiente → severidad DESC (nulos al final) → fecha
  DESC → `id` DESC. El `id` lo añadió la implementación y no el plan: sin orden
  total, las filas que empatan salen dos veces o no salen al paginar.
- Confirmación explícita al apagar los guardrails, diciendo lo que de verdad
  pasa (muere la detección de entrada y **no queda ningún registro**), más un
  aviso persistente con la fecha desde la que está apagado.
- Historial de revisiones: **ya funciona**. Eran dos fallos encadenados —el
  backend nunca enviaba el campo y el frontend leía `notes` donde se escribe
  `note`—, así que arreglar uno solo no habría cambiado nada en pantalla.

Tres cosas que aparecieron por el camino y no estaban en el plan:

- `consent_eligibility` filtraba participantes con `role != "admin"`. Una cuenta
  de estudiante promovida a revisora conserva su consentimiento y se habría
  colado en los datos de la tesis. Ahora es `role == "student"`.
- El filtro por rol de la bitácora era un `Literal` cerrado: devolvía **422**
  justo en la consulta que responde «quién consultó la identidad de quién».
- Las cuentas de personal quedaban expuestas a deshabilitar, eliminar y cohorte
  masiva (`_STAFF_ROLES`).

**Sigue fuera de alcance: no hay aviso fuera de banda.** No hay correo ni SMS
ante un evento crítico —el proyecto no tiene SMTP cableado en ninguna parte, ni
siquiera para el enlace de recuperación de contraseña—, así que la única señal
sigue siendo el contador, que solo existe *mientras alguien tiene el panel
abierto*. Un evento crítico de madrugada espera en silencio.

### Fase 4 — pulido para quien no es técnico ✅

Lo planificado se hizo, y por el camino aparecieron cuatro cosas que no
estaban en el plan y pesaban más que él.

**La pantalla en blanco era peor de lo documentado.** No se caía el listado:
se caía la aplicación entera, barra lateral incluida, sin más salida que
recargar el navegador. Con **una sola tecla**. La cadena: el campo «Actor» se
anunciaba como «admin@umb o uuid» pero el backend lo tipaba `uuid.UUID` → 422
→ `detail` como array de objetos de Pydantic → metido en un nodo de texto de
React → sin `ErrorBoundary` en ninguna parte, el árbol entero se desmonta.
Arreglado en las dos capas: el parámetro acepta ahora correo o fragmento
(devolviendo **cero** resultados si no hay coincidencias, no la bitácora
entera), y hay una barrera atada a la ruta que se limpia al navegar.

**Los tres CSV cortaban en 100 filas sin avisar.** La bitácora por un fallo de
bucle (pedía páginas de 200, el repositorio recorta a 100, y la condición de
corte comparaba `100 < 200`); los de eventos y reportes porque pedían una sola
página. Verificado: la bitácora pasó de 100 a 570 filas. Es el mismo defecto
que las columnas rotadas de la fase 1 —un archivo que parece válido y no lo
es— y en esta tesis esos CSV son la evidencia de cumplimiento.

**El vocabulario estaba triplicado y ya divergía.** La misma fila se llamaba
«Riesgo detectado» en una pantalla y «Señal de riesgo» en otra; el estudiante
marcaba «Alucinación» y quien revisaba leía «Respuesta inventada». Extraídos
`constants/eventTypes.ts` y `constants/reportReasons.ts`, siguiendo el patrón
de `constants/roles.ts`. El mapa del resumen, además, listaba siete tipos que
el sistema no escribe jamás, así que la leyenda mostraba identificadores.

**Dos defectos que solo se ven en pantalla.** Los títulos de las tarjetas del
resumen se recortaban —el primero quedó en una sola letra, «U»— porque siete
columnas no admiten etiquetas en español; y un gráfico pintaba `undefined`
cinco veces porque leía `score` donde el backend envía `bucket`, **con el tipo
de TypeScript declarando `score` también**. Un tipo inventado no protege de
nada.

Se hizo además lo planificado: etiquetas traducidas, escala de severidad
visible, estados vacíos que dicen su causa real, ceros distinguidos de
ausencia de datos, `formatApiError` adoptado en ~16 archivos (lo usaba uno), y
la contradicción entre la tarjeta de eventos del resumen y la insignia del
menú resuelta a favor de lo pendiente.

**Queda anotado, no resuelto**: ocho archivos del panel siguen desformateados
(están a 80 columnas y `.prettierrc` dice 100). Es deuda preexistente y
tocarla metería cientos de líneas de ruido en cualquier diff.

### Fase 5 — los instrumentos del estudio

**Riesgo abierto de la tesis, y no es de interfaz.** Los **tres** criterios de
éxito del estudio no tienen hoy de dónde salir. Medido contra producción el
2026-09-14:

| Criterio (`CLAUDE.md`) | Se alimenta de | En producción |
|---|---|---|
| SUS ≥ 70 | `survey_responses` | **0 filas** |
| Tamaño del efecto ≥ 0,3 (pre/post) | `survey_responses` | **0 filas** |
| Tono empático ≥ 4/5 en ≥ 80 % | `empathy_ratings` | **0 filas** |

Ninguna de las dos tablas tiene un endpoint que escriba en ella. La pestaña
«Estudio» las lee y, desde la fase 4, dice honestamente por qué está vacía —
pero decirlo no lo arregla.

**Por qué empatía entra aquí y no es «resucitar» nada.** La fase 2a retiró la
*cola de valoración* (la pantalla donde un evaluador puntuaba respuestas) con
sus cinco endpoints. **Nunca se retiró la medición**: la tabla, el modelo, el
repositorio y las tarjetas de «Estudio» siguen en su sitio. Lo que falta no es
deshacer la retirada, es dar entrada a lo que ya se muestra — exactamente el
mismo problema que SUS y pre/post.

**El motivo principal de aquella retirada ya no se sostiene.** El §7 de
`docs/ADMIN_PANEL.md` la justifica con «0 consentimientos con alcance de
investigación» y una cola permanentemente vacía. Medido contra producción el
2026-09-14 con la misma lógica de elegibilidad: **6 participantes elegibles y
46 respuestas de Mabel pendientes de valorar**. Los consentimientos se
firmaron entre mayo y junio, así que ya existían entonces; lo más probable es
que aquella medición se hiciera contra la base local. Los otros dos motivos
—«Cargar más» descartaba el trabajo del evaluador, y los cinco criterios
cualitativos no salían por ningún lado— sí siguen siendo ciertos y siguen
siendo trabajo previo obligatorio **si** se reconstruye la cola.

**Los tres se recogen fuera de la aplicación** —dos encuestas y una rúbrica,
rellenadas por personas en una hoja de cálculo—, así que necesitan lo mismo:
una vía de carga con validación, previsualización antes de confirmar, y
registro en la bitácora de quién subió qué y cuándo. Una sola pieza de trabajo
sirve para los tres criterios.

**Decisión pendiente del PO**: para empatía, ¿carga por archivo como las
encuestas, o reconstruir la cola de valoración dentro del panel? La
recomendación es lo primero: quien valora es un evaluador entrenado con una
rúbrica, que trabajará en una hoja, y así los cinco criterios cualitativos
—que la interfaz antigua guardaba y nadie leía— sí llegarían a alguna parte.
Reconstruir la cola obliga además a resolver antes los dos defectos que la
hundieron.

## 5. Lo aprendido, para no repetirlo

- **`information_schema` miente desde un rol de solo lectura**: declara 0
  claves foráneas cuando hay 20. Para leer el esquema, `pg_catalog`. Y
  `pg_stat_user_tables` da estimaciones: informó de 0 usuarios habiendo 8.
- **Nunca ejecutar formateadores con globs amplios.** El repositorio no está
  limpio de formato: `prettier --write "src/**"` reformateó una vez 31
  archivos ajenos, y `ruff format app/` toca servicios que nadie editó. Hay
  que formatear solo lo tocado y comprobar que el ruido es propio.
- **Los agentes tienden a usar `git stash`** aunque se les prohíba, y con
  varios trabajando en paralelo es peligroso. Verificar después: `git stash
  list` vacío, índice limpio, y que el trabajo ajeno sobrevive.
- **Los informes de los subagentes se verifican.** Varios hallazgos eran
  correctos pero alguna cifra no; y un agente propuso conservar un servicio
  que resultó no usarse.
- **Validar en el navegador, no solo compilar.** Los cuatro defectos de la
  fase 1 compilaban perfectamente.
- **Una base de desarrollo puede arrastrar DOS CHECK sobre la misma columna.**
  El canónico (`chk_audit_logs_actor_role`, que crea Alembic) y el que Postgres
  bautiza solo (`audit_logs_actor_role_check`) cuando el DDL declara el CHECK
  inline y sin nombre. Una migración que **solo amplía el canónico** deja el
  estrecho en pie y falla con un `CheckViolationError` que cita un nombre de
  restricción **que no aparece por ninguna parte en el código** — un rato
  perdido buscando algo que no existe en el repositorio. La migración 014 hace
  `DROP CONSTRAINT IF EXISTS` de los dos nombres, para `users.role` y para
  `audit_logs.actor_role`. Comprobación antes de dar una migración de CHECK por
  buena: `\d+ <tabla>` y contar las restricciones, no fiarse del nombre.
- **Ningún archivo TypeScript del proyecto se linta.**
  `frontend/eslint.config.js` declara `files: ['**/*.{js,jsx}']`, así que el
  `npx eslint .` que documenta `CLAUDE.md` revisa **un** archivo de la SPA
  —`src/main.jsx`, 10 líneas— más los dos de configuración en la raíz. Los 123
  `.ts`/`.tsx` de `src/` quedan fuera. Lo que ha estado validando el tipado
  todo este tiempo es `npx tsc --noEmit`, no ESLint; las reglas de hooks y las
  de `react-refresh` no las mira nadie. No se tocó en esta fase (activarlas
  sobre 123 archivos sin revisar es trabajo propio, no un arreglo de paso),
  pero conviene saberlo antes de confiar en «eslint pasa».
- **Una medición contra la base local puede justificar borrar una función.**
  El §7 de `docs/ADMIN_PANEL.md` retiró el módulo de empatía alegando «0
  consentimientos con alcance de investigación» y una cola permanentemente
  vacía. Contra **producción** hay 6 participantes elegibles y 46 respuestas
  pendientes de valorar, y los consentimientos ya existían en esa fecha.
  Antes de retirar algo por falta de uso, medir donde vive el uso.
- **Un tipo de TypeScript inventado no protege de nada.** La pestaña «Estudio»
  declaraba `empathy_distribution: Array<{ score }>` mientras el backend
  enviaba `bucket`: el compilador bendecía una lectura que en ejecución daba
  `undefined`, y el gráfico lo pintaba cinco veces. Los tipos escritos a mano
  contra una API son documentación, no verificación; contrástalos con la
  respuesta real.
- **Formatear un archivo ajeno mete cientos de líneas de ruido.** Ocurrió en
  la fase 3 (`prettier --write` sobre `SafetyEvents.tsx`, 106 líneas
  preexistentes reformateadas). Método fiable: extraer la versión de `HEAD`
  **dentro del proyecto** (`git show HEAD:<ruta> > src/_probe.tsx`) y
  comprobarla ahí; fuera del árbol, prettier no encuentra `.prettierrc` y
  reporta como sucios archivos que están limpios.

## 6. Datos útiles

- **Producción** (2026-09-13): 8 usuarios, 23 sesiones, 88 mensajes, 11
  consentimientos, 12 eventos de seguridad, 2 reportes, 134 auditorías.
  `empathy_ratings` y `survey_responses` **vacías**. Acceso de solo lectura:
  ver la memoria del proyecto; la contraseña está en `~/.mabel/`.
- **Credenciales de admin local**: están en la memoria del proyecto
  (`test_credentials.md`).
- En dev, el frontend llama al backend en `http://localhost:8000/api/v1`
  directamente; Vite **no** proxya `/api`.
- La auditoría completa, con evidencia archivo:línea, está en
  `docs/ADMIN_PANEL.md` y en `docs/DB_SCHEMA.md` §9.
