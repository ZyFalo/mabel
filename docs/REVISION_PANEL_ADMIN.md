# Revisión del panel de administración — estado y plan

> **Documento de continuidad.** Escrito el 2026-09-13 para poder retomar la
> reforma sin volver a auditar. Si retomas el trabajo, **lee esto primero**.
>
> **Estado**: fases 1, 2a y 2b completadas y publicadas en `release/testing`.
> Siguiente: **fase 3 — rol de revisor clínico**.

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
| **3** | Rol de revisor clínico | ⏳ **siguiente** (~14 h) |
| **4** | Pulido para usuario no técnico | ⏳ (~7 h) |
| **5** | Importación de encuestas | ⏳ (~5 h) |

Acumulado de 1 + 2a + 2b: **≈ 940 inserciones frente a 3 225 supresiones**.

### Fase 3 — rol de revisor clínico (la más importante)

**El problema de fondo del panel entero.** `SafetyEvents` registra detecciones
de riesgo emocional y **no expone la identidad del estudiante**: el esquema no
lleva `user_id`, ni correo, ni enlace; el CSV solo emite un hash irreversible.
Un psicólogo ve «ideación suicida, severidad 5», puede marcarla como revisada
y escribir una nota — y no puede saber quién es, contactarlo ni derivarlo.

Comparación que lo resume: el módulo de *Reportes*, mucho menos crítico, **sí**
enlaza al estudiante. El de crisis, no.

Trabajo de la fase:

- Rol nuevo (valor adicional en `users.role`, con su migración Alembic) y
  guardas en el backend.
- Identidad visible **solo para ese rol**, con registro de quién consulta qué.
- Enlace a la ficha del estudiante (hoy en `/admin/users?user=<uuid>`).
- **Ordenar por severidad antes que por fecha**: hoy una severidad 5 de ayer
  queda debajo de una severidad 1 de hoy, que en triaje clínico está al revés.
- Confirmación explícita al desactivar los guardrails, con advertencia
  honesta: la copia actual dice que «las respuestas no serán filtradas», pero
  lo que realmente ocurre es que **muere también la detección de entrada y no
  queda ningún rastro en la base**. Un estudiante en crisis no generaría ni
  intervención ni registro.

Dos defectos que arrastra el módulo y conviene arreglar aquí:

- **El «historial de revisiones» no muestra nada nunca.** El frontend lo pinta
  pero el backend no lo envía, y hay un desajuste `note`/`notes`. El trabajo
  del revisor solo se ve como JSON crudo dentro del payload.
- **No hay aviso fuera de banda.** La única señal es un contador que consulta
  cada 60 s *mientras alguien tiene el panel abierto*. Un evento crítico de
  madrugada espera en silencio.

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
