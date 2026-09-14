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
| **4** | Pulido para usuario no técnico | ⏳ **siguiente** (~7 h) |
| **5** | Importación de encuestas | ⏳ (~5 h) |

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

### Fase 4 — pulido para quien no es técnico

Etiquetas en inglés crudo que hoy ve el usuario (`risk_detected`,
`redirect_shown`, `active`); estados vacíos que dicen «vuelve más tarde»
cuando la causa real es que falta configurar algo; los ceros que se disfrazan
de datos; la leyenda de severidad visible y no solo en el tooltip; y el filtro
de la bitácora, que **deja la pantalla en blanco a la primera tecla** (manda
una petición por pulsación, el 422 devuelve un array donde se espera texto, y
no hay `ErrorBoundary`). El helper `utils/apiError.ts` existe para eso y esa
página no lo importa.

También pendiente de la auditoría: la tarjeta «Safety events 24h» del
Dashboard contradice al contador del menú lateral, porque usa una cifra
distinta de la que ya se calcula y no se muestra.

### Fase 5 — importación de encuestas

**Riesgo abierto de la tesis, y no es de interfaz.** La pestaña «Estudio»
—SUS, pre/post, tamaño del efecto— se alimenta de `survey_responses`, que
tiene **cero filas y ningún endpoint que escriba en ella**. Los criterios de
éxito son SUS ≥ 70 y efecto ≥ 0,3: hoy no hay de dónde salgan. Como los
formularios serán externos, hace falta subida de CSV con validación y
registro en auditoría.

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
