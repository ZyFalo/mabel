# Documentación Mabel IA

> **Este es el punto de entrada de la documentación.** Lee este README para saber **qué leer y en qué orden** según lo que necesites hacer. Está pensado para humanos y para IAs con acceso de lectura al repositorio.

---

## Contrato para IAs lectoras

Si eres una IA (Claude, ChatGPT, otra) cuyo trabajo es **generar, actualizar o responder preguntas sobre la documentación del proyecto Mabel IA**, este es tu contrato:

### Fuentes que SÍ debes consultar (orden de confiabilidad)

1. **`CLAUDE.md`** (raíz del repo) — overview oficial. Léelo primero. Define el alcance, stack, fases y convenciones del proyecto.
2. **Esta carpeta `docs/`** — documentación técnica, funcional y legal mantenida en sincronía con el código.
3. **Código fuente** (`backend/`, `frontend/`, `db/`, `Dockerfile`, `railway.cron.toml`) — verdad última cuando una afirmación de documentación parezca dudosa.
4. **`backend/alembic/versions/*.py`** — fuente de verdad del esquema de base de datos (las migraciones aplicadas son la realidad operativa; el DDL declarativo en `db/schema_postgresql.sql` puede tener drift parcial).
5. **`MEMORY.md`** del proyecto (en `~/.claude/projects/-Users-williampena-Desktop-Mabel-IA/memory/`) — auto-memoria con decisiones, workflow agreements y estado acumulado. Útil para entender el *por qué* de decisiones recientes.
6. **`git log` + commits recientes** — para entender qué cambió últimamente y por qué (las descripciones de commit son extensas y explican motivación).

### Fuentes que NO debes consultar (obsoletas o engañosas)

- **Notion** (`Mabel IA Documentation` workspace + sub-páginas). Última actualización ~2026-03-07; el código avanzó 11 semanas más sin propagación. Solo úsalo para contexto histórico de decisiones D-01 a D-15 si el detalle no está en `docs/DECISIONES.md`.
- **`openspec/specs/*.md`** — especificaciones pre-implementación. No reflejan el estado actual.
- **`openspec/changes/archive/*`** — propuestas históricas de cada fase. Útiles como historia, no como referencia técnica viva.
- **Archivos `.docx` en `~/Downloads/`** — son los manuales de tesis para el tribunal. Tienen su propia auditoría (`docs/AUDITORIA_MANUALES_2026-05-24.md`). No son fuente para documentación técnica del sistema.

### Cómo verificar que un dato sigue vigente

Antes de afirmar "X funciona así" en documentación generada:

- **Si es código**: `grep`/`Read` el archivo. Lo que está hoy es lo válido.
- **Si es schema**: lista `backend/alembic/versions/`, lee la última revisión + las anteriores hasta hallar el cambio.
- **Si es decisión arquitectónica**: busca en `docs/DECISIONES.md` o en `MEMORY.md`.
- **Si es algo histórico ("hicimos X en Fase 5")**: revisa `docs/FASES_IMPLEMENTACION.md` o `git log --grep="fase-5"`.

### Cómo proponer cambios sin permisos de escritura

Si eres una IA **read-only** y detectas que algo en `docs/` está desactualizado:

- **Reporta el drift al humano** con: archivo afectado, línea, qué dice ahora, qué dice el código/realidad, fix propuesto.
- **No inventes** completar la sección con suposiciones — el humano debe validar antes de aplicar.

---

## Índice de documentos

### Entrada y overview

| Archivo | Propósito | Cuándo leerlo |
|---|---|---|
| `../CLAUDE.md` | Overview oficial del proyecto (qué es, stack, fases, convenciones) | **Siempre primero**, antes de cualquier otra cosa |
| `README.md` (este) | Índice y contrato | Para saber qué leer después |
| [`COMO_RETOMAR_EL_PROYECTO.md`](COMO_RETOMAR_EL_PROYECTO.md) | Por dónde empezar al heredar el proyecto (2026-11-02): el estado al cierre, lo que falta antes y después del piloto, dónde vive cada cosa y los riesgos aceptados | **Al llegar al proyecto**, justo después de `CLAUDE.md` |

### Referencias técnicas

| Archivo | Propósito |
|---|---|
| `TECH_STACK.md` | Stack tecnológico completo: backend, frontend, BD, LLM, voz, deploy. ADRs vivos. |
| `API_REFERENCE.md` | Catálogo de los ~75 endpoints REST con request/response shape, audit, archivo:linea de implementación. |
| `DB_SCHEMA.md` | Esquema de base de datos: 13 tablas del modelo, columnas, FKs, CHECKs, índices, evoluciones 002-018 + Apéndice C (repositorios). |
| `BACKEND_SERVICES.md` | Catálogo de services + repositories + middleware: 11 services, 6 admin services, 5 archivos LLM, 14 repos. |
| `FRONTEND_COMPONENTS.md` | Catálogo de componentes React, 6 hooks, 5 stores, 5 guards, 4 utils, API client. |
| `INTERFACES_MVP.md` | Catálogo funcional de las pantallas del MVP (44 interfaces). |
| `ADMIN_PANEL.md` | Especificación detallada del panel administrativo (Fase 8): tabs, métricas, lifecycle de usuarios, audit logs, configuración. |
| [`REVISION_PANEL_ADMIN.md`](REVISION_PANEL_ADMIN.md) | Reforma del panel en curso: fases, decisiones del PO y punto exacto donde se retoma. **Leer antes de continuar la revisión.** |
| `AVATAR_3D_DECISION_TECNICA.md` | ADR del avatar 3D (Fase 9 — aprobado, diferido). El MVP usa avatar 2D animado en modo voz. |
| `MODEL_TRAINING.md` | **Índice navegable** de los 23 docs del repo público externo [`Gemma4-Mabel`](https://github.com/ZyFalo/Gemma4-Mabel) — fine-tuning, evaluación, hosting Modal. NO duplica contenido; mapa con URLs raw directas. |
| [`COMO_CONECTAR_OTRO_MODELO.md`](COMO_CONECTAR_OTRO_MODELO.md) | **Guía para poner otro modelo a correr sobre la plataforma** (2026-10-17): qué es una ficha de motor, cómo añadir una (ejemplo completo con Ollama), cómo probarla con el banco de prompts, qué mirar del filtro de identidad y de los topes, y qué tiene que decir el consentimiento si el motor manda los mensajes a un tercero. |
| [`COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`](COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md) | **Guía para poner la plataforma al servicio de otra universidad** (2026-10-18): los dos archivos donde vive todo lo propio de la institución (`backend/app/core/institucion.py` y `frontend/src/constants/institucion.ts`), los pasos en orden, qué es de la universidad, qué del producto y qué de Colombia (leyes, líneas nacionales, `es-CO`), el color, el prompt fijo de Mabel v1 y los dominios de correo. |

### Operaciones (deploy, dev, testing)

| Archivo | Propósito |
|---|---|
| `DEPLOY_RUNBOOK.md` | Guía paso a paso de despliegue Railway + Modal.com: primer deploy, env vars, cron service, troubleshooting, rollback, monitoreo. |
| `LOCAL_DEV_SETUP.md` | Setup local en macOS/Linux: pre-requisitos, `.env`, Postgres Docker, backend + frontend, voz opcional, troubleshooting frecuente. |
| `TESTING_STRATEGY.md` | Estado honesto (sin tests automatizados al 2026-05-24) + priorización + setup recomendado + criterios de cobertura + tests manuales obligatorios pre-deploy. |

### Forward-looking (Fase 10 pendiente; la 9, cerrada por diseño)

| Archivo | Propósito |
|---|---|
| `FASE_9_AVATAR_3D_SPEC.md` | Spec ejecutiva de Fase 9 (Avatar 3D + Lip Sync). **Cerrada como decisión de diseño el 2026-10-13** (decisión 3): el 2D por capas es el definitivo y esto queda como trabajo futuro de la tesis. |
| `FASE_10_PWA_TESTING_SPEC.md` | Spec ejecutiva de Fase 10 (PWA + Tests + Instrumentos + Polish): 4 componentes, 14 criterios, ~9-10 semanas. |

### Gobernanza, decisiones e historia

| Archivo | Propósito |
|---|---|
| `DECISIONES.md` | Registro completo de decisiones técnicas y de producto: D-01 a D-15 (Notion), decisiones PO 2026-02-23, y decisiones post-implementación (brand-skin, lazy session, swap LLM, etc.). |
| `FASES_IMPLEMENTACION.md` | Estado real de las 10 fases del proyecto al 2026-05-24. Reemplaza el "Flujo de Implementación" de Notion que quedó congelado en marzo. |
| `AGENTES.md` | Sistema de 15 agentes especializados: roles, responsabilidades, permisos. Consolidado y actualizado al estado real (Mabel-Gemma4, Railway, cron L2). Los archivos `.claude/agents/AGENT_*.md` son stubs para Claude Code; el detalle vive aquí. |

### Privacidad, ética y auditoría

| Archivo | Propósito |
|---|---|
| `DATA_RETENTION_POLICY.md` | Política de retención completa (Ley 1581/2012), incluyendo el cron L2 de redacción de `message_id` implementado 2026-05-24. |
| `AUDITORIA_MANUALES_2026-05-24.md` | Auditoría de los manuales de tesis (`.docx`) vs el código real. 48 hallazgos catalogados (mentiras / imprecisiones / gaps). |
| [`AUDITORIA_CODIGO_2026-09-20.md`](AUDITORIA_CODIGO_2026-09-20.md) | Auditoría estructural del monorepo (6 ejes: arquitectura, consistencia, código muerto, rendimiento, seguridad/privacidad, calidad verificable). Dirigida al agente desarrollador: hallazgos priorizados, lo que NO hay que optimizar, y plan de trabajo. **Bloque rojo: 4 arreglos antes de admitir un estudiante más.** |
| [`AUDITORIA_CODIGO_2026-09-24.md`](AUDITORIA_CODIGO_2026-09-24.md) | Segunda ronda de la auditoría estructural, sobre `ce56fbc` (= producción). **Estado vigente de cada hallazgo de la ronda 1**, hallazgos nuevos, notas por eje y plan por tandas. Bloque rojo: re-identificación por grupo, CI de backend roto desde el 15-sep, puertas de identidad y consentimiento sin prueba, `meta.model` que miente, el pool retenido y la regla de identidad que no llega al fine-tune. |
| [`AUDITORIA_CODIGO_2026-09-27.md`](AUDITORIA_CODIGO_2026-09-27.md) | Tercera ronda, sobre `35d052a` (= producción). **Estado vigente de cada hallazgo** tras desplegar ① a ⑧, notas por eje (salud media 7,1/10; organización 8/10) y lo que hay que hacer antes del 8 de octubre. Bloque rojo: un reporte revela al administrador la identidad y el historial de crisis del estudiante (R3-1), las notas del revisor le llegan en claro (R3-2) y la premisa corregida de la correlación por horas (R3-3). |
| [`PLAN_DE_MITIGACION_2026-09-24.md`](PLAN_DE_MITIGACION_2026-09-24.md) | Complejidad de mitigar cada hallazgo de las dos rondas (80 puntos): horas, riesgo de regresión, cómo se valida, prioridad frente al estudio y las decisiones del PO del 25-sep. Índice hallazgo → cambio de OpenSpec. |
| [`PLAN_DE_CIERRE_2026-10-13.md`](PLAN_DE_CIERRE_2026-10-13.md) | **Qué falta para dar la app por terminada y en qué orden.** Las 31 decisiones del PO del 13 de octubre, los riesgos que aceptó, los bloques de trabajo (privacidad, seguridad del estudiante, motor, interfaz y las dos tandas de estructura interna), lo que le toca hacer al PO (Bienestar, consentimiento, copias de Railway, despliegue del modelo nuevo) y el estado de cada bloque. |
| [`ACEPTACION_MABEL_GEMMA4_2026-09-26.md`](ACEPTACION_MABEL_GEMMA4_2026-09-26.md) | La aceptación del modelo del estudio por el camino de producción (banco de prompts en modo producción, A/B del razonamiento oculto): identidad, derivación, números fuera de la lista y bucles, revisados a mano. Falla la derivación en T1-T2 con las dos opciones, y con el razonamiento del servidor, la identidad y los bucles; una degeneración llena el contexto y deja la conversación inservible. Decisiones pendientes del PO. |
| [`CAPACIDAD_MODAL_2026-09-26.md`](CAPACIDAD_MODAL_2026-09-26.md) | Cuántas generaciones atiende a la vez Mabel-Gemma4 en Modal y con qué latencia (1, 5, 10 y 15 simultáneas), lo que sirve llama-server (4 ranuras, sin penalización por repetición, imagen sin fijar) y el razonamiento oculto que el chat espera sin verlo. Lo que queda para la decisión del PO antes del estudio. |

---

## Convenciones de mantenimiento

### Regla de oro
> **Cualquier PR que modifique código que afecte arquitectura, schema, deploy, flujo de usuario o decisiones, debe incluir el update del `docs/*.md` correspondiente.** Se verifica vía code-review skill antes de cada commit grande.

### Estructura interna de cada doc
Cada archivo en `docs/` sigue este patrón mínimo:

```markdown
# <Título>

> **Estado**: ✅ alineado al <fecha> · <commit hash o referencia>
> **Fuente de verdad**: este archivo + <referencia al código si aplica>

## <Secciones>
...

## Referencias
- Código: `<paths relevantes>`
- Decisiones relacionadas: `DECISIONES.md` D-XX
- Histórico: commit `<hash>` "<mensaje>"
```

### Cómo encontrar lo más reciente

- **Último commit que tocó docs**: `git log --oneline -- docs/`
- **Estado de una página específica**: el bloque "Estado" al inicio de cada `.md`
- **Cambios estructurales del repo**: `git log --oneline --all | head -30`

### Verificación automatizada

`scripts/verify_docs.py` audita los docs en busca de:
- Dead pointers (paths citados que no existen). Una ruta incompleta (`admin/metrics_router.py`) existe si algún archivo del repositorio acaba en ella, alineada con los directorios
- Refs `archivo:linea` fuera de rango
- Hashes de commit que no están publicados: cuentan los alcanzables desde HEAD o desde una rama remota, no los que solo existen en esta copia (un identificador de revisión de Alembic no es un commit)
- YAML frontmatter inválido en `.claude/agents/AGENT_*.md`
- Numbering gaps (secciones §9.1, §9.2, §9.4 sin §9.3)
- Cross-doc refs `§N.M` a secciones que no existen
- Excepciones que ya no hacen falta (ver abajo)

**Bloquea el CI** (job `documentacion`, desde 2026-10-17): cualquier violación pone el job en rojo, así que una cita muerta no llega a `master`. Da 0 violaciones sobre el repositorio de hoy. Necesita PyYAML (`pip install --require-hashes -r backend/requirements-dev.lock`); sin él sale con 2, un error del entorno. También sale con 2 si un patrón de documentos (`docs/*.md`, `CLAUDE.md`, `.claude/agents/AGENT_*.md`) no encuentra ninguno —un `docs/` movido, una raíz mal calculada—: sin documentos no hay veredicto, y un 0 ahí sería un falso «todo bien».

```bash
# Verificar todos los docs (sale con 1 si hay violaciones):
python scripts/verify_docs.py

# Lo mismo sin fallar, para ver el recuento:
python scripts/verify_docs.py --report-only

# Verificar solo lo staged en git:
python scripts/verify_docs.py --staged
```

**Cómo se declara una cita deliberada.** A veces un documento cita a propósito un archivo que no existe: uno retirado («la página `X.tsx` se retiró») o uno planeado. **Es la única forma de que el verificador lo acepte**: no adivina la intención por las palabras de la línea («pendiente», «eliminar», «borrado»…), así que escribir «pendiente» al lado de una ruta muerta no la esconde. Se añade una línea a `scripts/verify_docs_excepciones.txt`:

```
documento | ruta tal como el documento la escribe | motivo
docs/ADMIN_PANEL.md | frontend/src/pages/admin/EmpathyRatings.tsx | Página retirada el 2026-09-13; la sección 7 dice qué se retiró.
```

El motivo es obligatorio. La excepción **caduca sola**: si el archivo vuelve a existir, o el documento deja de citarlo, la línea pasa a ser una violación («excepcion-obsoleta») hasta que se quite. Así la lista no crece en silencio. Antes de declarar nada, comprobar que no baste con corregir el documento: una ruta mal escrita se corrige, no se declara.

**Archivar un cambio de OpenSpec** mueve `openspec/changes/<cambio>/` a `openspec/changes/archive/<fecha>-<cambio>/`. Las citas a la ruta vieja pasan a ser violaciones: se corrigen en el mismo commit del archivado.

Pre-commit hook (la parte de documentos es informativa: usa `--report-only`, y el que bloquea es el CI; la búsqueda de secretos **sí bloquea**, ver `docs/LOCAL_DEV_SETUP.md` §8.bis):
```bash
bash scripts/install_pre_commit_hook.sh
```

### Cuándo crear un nuevo archivo en `docs/` vs editar uno existente

- **Crear nuevo**: cuando el tema es independiente y supera ~200 líneas (ej: una nueva fase implementada, una nueva integración mayor).
- **Editar existente**: cuando es una extensión natural de un doc ya presente (ej: añadir una decisión nueva → `DECISIONES.md`).
- **Cuando dudes**: edita un doc existente. Es más fácil dividir después que consolidar dispersión.

---

## Mapa rápido de "necesito saber X, dónde miro"

| Necesito saber... | Voy a... |
|---|---|
| Qué hace el proyecto en general | `CLAUDE.md` |
| Qué falta y por dónde empiezo si heredo el proyecto | `COMO_RETOMAR_EL_PROYECTO.md` |
| Qué versión de React/Python/Postgres usamos | `TECH_STACK.md` |
| Cómo está estructurada la BD | `DB_SCHEMA.md` |
| Qué endpoint usar para X | `API_REFERENCE.md` |
| Qué servicio backend hace qué | `BACKEND_SERVICES.md` |
| Qué componente frontend usar | `FRONTEND_COMPONENTS.md` |
| Cómo correr localmente | `LOCAL_DEV_SETUP.md` |
| Cómo desplegar a producción | `DEPLOY_RUNBOOK.md` |
| Qué hay (o falta) de testing | `TESTING_STRATEGY.md` |
| Cómo se entrenó el LLM (dataset, hyperparams, eval, Modal) | `MODEL_TRAINING.md` → repo externo `Gemma4-Mabel` |
| Cómo conectar otro modelo (una versión nueva de Mabel, Ollama, vLLM, otra API) | `COMO_CONECTAR_OTRO_MODELO.md` + las fichas de `backend/app/services/llm/motores.py` |
| Cómo adaptar la plataforma a otra universidad (nombre, escudo, color, dominios de correo, líneas de respaldo) | `COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` + `backend/app/core/institucion.py` y `frontend/src/constants/institucion.ts` |
| Por qué decidimos X (D-XX / PO-N / DT-XX) | `DECISIONES.md` + `AGENTES.md` §9 |
| En qué fase está la implementación | `FASES_IMPLEMENTACION.md` |
| Qué pantallas tiene la app | `INTERFACES_MVP.md` |
| Cómo funciona el panel admin | `ADMIN_PANEL.md` |
| Cómo se cumple la Ley 1581 (privacidad) | `DATA_RETENTION_POLICY.md` |
| Cómo funciona el cron L2 de retención | `DATA_RETENTION_POLICY.md` §10 + `backend/scripts/redact_old_message_ids.py` |
| Cómo está organizado el equipo de agentes IA | `AGENTES.md` |
| Qué dice la auditoría sobre los manuales de tesis | `AUDITORIA_MANUALES_2026-05-24.md` |
| Qué deuda estructural arrastra el código y en qué orden atacarla | `AUDITORIA_CODIGO_2026-09-27.md` (estado vigente) + las rondas del 20 y del 24 (detalle histórico) |
| Cuánto cuesta arreglar cada hallazgo y qué entra antes del estudio | `PLAN_DE_MITIGACION_2026-09-24.md` |
| Qué falta para terminar la app, qué decidió el PO y qué bloque va ahora | `PLAN_DE_CIERRE_2026-10-13.md` |
| Cuál es el avatar planeado vs el actual | `AVATAR_3D_DECISION_TECNICA.md` (ADR completo) + `FASE_9_AVATAR_3D_SPEC.md` (ejecutiva) + `FRONTEND_COMPONENTS.md` (2D actual `LayeredMabelAvatar`) |
| Qué falta para terminar el MVP | `FASE_10_PWA_TESTING_SPEC.md` (la fase 9 se cerró por diseño: el 2D es el definitivo) |
