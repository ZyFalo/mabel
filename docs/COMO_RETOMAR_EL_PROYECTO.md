# Cómo retomar el proyecto

> Estado al **2026-11-02**, al terminar el plan de cierre. Esta guía no repite lo que ya está escrito: dice por dónde empezar y enlaza el detalle de cada punto.

## 1. Dónde está hoy

- **En producción** corre la versión **1.1.0** en `soymabel.com` (rama `master`). El motor activo es Mabel-Gemma4 v1, servido en Modal. Qué se desplegó y por qué: [`PLAN_DE_CIERRE_2026-10-13.md`](PLAN_DE_CIERRE_2026-10-13.md), §7 (estado) y §2 (decisiones, hasta la 87).
- **`master` es la única rama** desde el 2026-12-03, por decisión del equipo de desarrollo: `release/testing`, `feat/*` y `wip/*` ya estaban integradas en ella y se borraron, en GitHub y en local. **Cada push a `master` despliega en producción**, así que lo nuevo se valida en local antes de subirlo. La 1.1.0 trae los refactors de arquitectura y estilo (⑨ ⑩ ⑪ ⑯); la fase de pulido llegó a `master` el 2026-12-03 sin cambiar la versión, y con ella dejó de aplicar la congelación de las decisiones 88 y 89.
- **El piloto no ha empezado.** Lo que falta antes de invitar a los estudiantes está en la sección 2 y lo hace el PO.

## 2. Antes del piloto

1. **Revisión clínica** (decisión 84). Dar de alta a la persona de Bienestar desde Usuarios → «Dar de alta a revisión clínica». El consentimiento 3.4 promete que Bienestar revisa los eventos de riesgo y recibe un aviso cada mañana, y sin esa cuenta nadie los ve.
2. **Limpieza de los datos de prueba.** Es lo último antes de invitar: [`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §7.ter, con `backend/scripts/limpieza_de_datos_de_prueba.sql`, primero en ensayo. La base no tiene copias (decisión 85), así que lo que borra no vuelve.
3. **La sesión guiada** (decisión 86). Abrir Mabel en cualquier pantalla del estudiante unos diez minutos antes, para despertar el modelo: un arranque en frío medido el 2026-11-02 tardó 484 s. Con el modelo despierto, 30 estudiantes a la vez no dieron errores ([`CAPACIDAD_MODAL_2026-09-26.md`](CAPACIDAD_MODAL_2026-09-26.md), repetición del 2026-11-02).
4. **La encuesta final** está en Google Forms, fuera de la aplicación (decisión 70). El guion que la crea vive con los documentos de la tesis.
5. **La línea de Bienestar** (decisión 81). Hasta que Bienestar dé su número y su horario, el panel SOS usa el respaldo nacional (106, 123 y 155). Cuando lo dé, se carga desde Configuración o con `backend/scripts/lineas_de_crisis_de_produccion.sql`.

## 3. Durante y después del piloto

- **Una semana después del primer despliegue con las cabeceras, si no hubo incidencias**, subir HSTS a un año. Es un commit, con su marcha atrás descrita: [`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §3.9.
- **Cada mañana del piloto**, la persona de revisión clínica recibe el resumen de eventos sin revisar ([`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §5.bis). El panel es la fuente: un día sin correo no garantiza un día sin eventos.
- **Al cerrar**, las cifras de la aplicación para la tesis se sacan una sola vez y en solo lectura, con `backend/scripts/cifras_de_seguridad_de_la_tesis.py`, `backend/scripts/checkins_de_la_tesis.py` y `backend/scripts/medir_latencias_del_estudio.py`. Los criterios de éxito están en `CLAUDE.md`. La encuesta se analiza fuera de la aplicación.

## 4. Dónde vive cada cosa

| Qué | Dónde |
|---|---|
| Código | Este repositorio, privado en GitHub. `master` es la única rama y es producción: cada push despliega |
| Modelo | El repositorio externo `ZyFalo/Gemma4-Mabel`, servido en Modal: app `mabel-api`, una T4, hasta 2 contenedores y 32 entradas a la vez ([`MODEL_TRAINING.md`](MODEL_TRAINING.md)) |
| Aplicación y base | Railway, proyecto `mabel-app`: `mabel-umb` (el web), `Postgres` (18.6), `cron-redact` (03:00 UTC) y `cron-resumen` (12:00 UTC). Los dos crons se configuraron a mano, porque Railway ya no aplica `railway.cron.toml` ni `railway.resumen-diario.toml` a un servicio nuevo ([`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §5 y §5.bis) |
| Dominio y correo | `soymabel.com`, detrás de Cloudflare. El correo saliente va por Resend, con el dominio verificado |
| Tesis y manuales | Fuera del repositorio, en la carpeta de documentos del equipo, junto con sus generadores |

## 5. El primer día con el código

- **Entorno local**: [`LOCAL_DEV_SETUP.md`](LOCAL_DEV_SETUP.md).
- **Pruebas y CI**: [`TESTING_STRATEGY.md`](TESTING_STRATEGY.md). Las e2e corren a demanda, nunca en cada push (§4.4 y §5).
- **Desplegar**: Railway despliega solo cada push a `master`, así que se sube únicamente lo validado en local. Si Railway no despliega: [`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §6.0.
- **Entregar el repositorio** a otra persona: se clona, no se copia la carpeta ([`DEPLOY_RUNBOOK.md`](DEPLOY_RUNBOOK.md) §8.bis).
- **Cambiar de modelo**: [`COMO_CONECTAR_OTRO_MODELO.md`](COMO_CONECTAR_OTRO_MODELO.md). **Llevarlo a otra universidad**: [`COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md`](COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md).

## 6. Lo que no se ve en el código

- **Las decisiones del PO y su porqué** están en [`PLAN_DE_CIERRE_2026-10-13.md`](PLAN_DE_CIERRE_2026-10-13.md) §2, y las anteriores al cierre en [`DECISIONES.md`](DECISIONES.md). Antes de «arreglar» algo que parece raro, búscalo ahí: casi todo tiene una razón medida.
- **Los riesgos aceptados** están en el mismo plan, §3, para que nadie los tome por descuidos. Los que más pesan durante el piloto:
  - la base no tiene copias (decisión 85);
  - el servidor del modelo responde sin clave (decisión 9);
  - los límites de uso viven en la memoria de un solo proceso, así que no se puede subir `WEB_CONCURRENCY` ni añadir réplicas.
- **Producción se toca con cuidado.** El desarrollador lee la base con un usuario de solo lectura. Toda escritura la hace el PO, con un SQL revisado y con su ensayo primero.
