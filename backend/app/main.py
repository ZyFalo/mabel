import logging
import mimetypes
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlunsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings
from app.middleware.cabeceras_de_seguridad import CabecerasDeSeguridadMiddleware
from app.middleware.tope_del_cuerpo import KIB, MIB, TopeDelCuerpoMiddleware, TopeDeRuta

# Admin routers (Fase 8)
from app.routers.admin.audit_logs_router import router as admin_audit_logs_router
from app.routers.admin.config_router import router as admin_config_router
from app.routers.admin.metrics_router import router as admin_metrics_router
from app.routers.admin.reports_router import router as admin_reports_router
from app.routers.admin.safety_events_router import router as admin_safety_events_router
from app.routers.admin.study_imports_router import router as admin_study_imports_router
from app.routers.admin.users_router import router as admin_users_router
from app.routers.auth_router import router as auth_router
from app.routers.consent_router import router as consent_router
from app.routers.data_control_router import router as data_control_router
from app.routers.llm_health_router import router as llm_health_router
from app.routers.preference_router import router as preference_router
from app.routers.report_router import router as report_router
from app.routers.safety_event_router import router as safety_event_router
from app.routers.session_router import router as session_router
from app.routers.system_config_router import router as system_config_router
from app.routers.users_router import router as users_router
from app.services.admin.config_service import mark_process_started
from app.services.admin.study_import_service import MAX_UPLOAD_BYTES

# Se ejecuta DESPUÉS de los imports, y no entre ellos, porque estar en
# medio empujaba a `E402` a los 17 imports siguientes: el aviso tapaba
# cualquier desorden real de imports en este archivo. El efecto es el
# mismo: se registra al importar el módulo, mucho antes de servir nada.
# CR-05 (review 2026-05-25): Python 3.11 stdlib NO registra
# `.webmanifest` → vite-plugin-pwa emite `/manifest.webmanifest` y sin
# este registro `FileResponse` lo sirve con `application/octet-stream`,
# lo que Firefox rechaza con "Manifest fetched but mime type incorrect"
# y la PWA no se ofrece para instalar.
mimetypes.add_type("application/manifest+json", ".webmanifest")

logger = logging.getLogger(__name__)


def _avisar_si_hay_varios_procesos() -> None:
    """Avisa si `WEB_CONCURRENCY` pide más de un proceso (ARQ2-04a, 2026-09-26).

    Los límites de R-4 y el desbloqueo al recuperar la contraseña viven en la
    memoria del proceso (`app/core/limites.py`). El `Dockerfile` arranca
    uvicorn sin `--workers`, y en ese caso uvicorn toma `WEB_CONCURRENCY` como
    número de workers: basta definir la variable en Railway para multiplicar
    los límites sin que nada falle. Es un aviso y no un error porque un cambio
    de variable no puede tumbar el servicio durante el estudio.

    No ve lo que no pasa por la variable: un `--workers` explícito ni las
    réplicas de Railway. Por eso `docs/DEPLOY_RUNBOOK.md` §3.4 lo dice también.
    """
    try:
        procesos = int(os.environ.get("WEB_CONCURRENCY", "1"))
    except ValueError:
        # Con un valor que no es un número, uvicorn no arranca, salvo que le
        # pasen `--workers`, y entonces lo ignora: nada que avisar.
        return
    if procesos > 1:
        logger.warning(
            "WEB_CONCURRENCY=%d: uvicorn arranca %d procesos. Los límites de intentos (R-4) y el desbloqueo al "
            "recuperar la contraseña viven en la memoria de cada proceso: cada uno cuenta por su lado, el "
            "límite real se multiplica por %d y recuperar la contraseña solo desbloquea en el proceso que "
            "atendió esa petición. Producción debe correr un solo proceso: quita la variable "
            "(docs/DEPLOY_RUNBOOK.md §3.4).",
            procesos,
            procesos,
            procesos,
        )


def _avisar_de_los_motores_sin_configurar() -> None:
    """Avisa de cada motor declarado al que este servidor no le da lo que necesita (2026-10-18).

    Hoy, la ficha de Mabel sin `LLM_BASE_URL`, que por defecto va vacía: un clon
    nuevo arranca así. Ese motor no responde ni se puede elegir; si la base lo
    tiene activo, responde el que diga `LLM_PROVIDER`. Es un aviso y no un error:
    con otro motor configurado, la plataforma funciona.
    """
    from app.services.llm.motores import fichas_sin_configurar

    for motor, falta in fichas_sin_configurar():
        logger.warning(
            "El motor «%s» (%s) no está configurado en este servidor: falta %s. No responderá ni se "
            "podrá elegir en el panel; si la base lo tiene activo, responde el de LLM_PROVIDER. Cómo "
            "levantarlo, también con solo una clave de Gemini: docs/LOCAL_DEV_SETUP.md.",
            motor.nombre,
            motor.id,
            falta,
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    """FastAPI startup/shutdown hook.

    Owns process-boot anchors that must NOT be tied to module import
    time (e.g. `_PROCESS_START_TS` for the admin uptime tile in
    `/admin/config` §05). The lifespan fires exactly once per worker
    boot — survives test re-imports and tooling that might otherwise
    rebind module-level singletons.

    Validamos aquí (no en config.py) que `JWT_SECRET` esté presente:
    el web emite y verifica JWTs, así que arrancar sin el secreto es
    una falla de seguridad. Procesos auxiliares (cron de retención)
    importan `settings` sin necesitar JWT y deben poder hacerlo —
    por eso config.py le da default vacío.
    """
    if not settings.JWT_SECRET:
        raise RuntimeError(
            "JWT_SECRET no está configurado. El web service no puede "
            "arrancar sin el secreto de firma de JWTs. Configúralo en "
            ".env (local) o en las variables del servicio en Railway."
        )
    _avisar_si_hay_varios_procesos()
    _avisar_de_los_motores_sin_configurar()
    mark_process_started()
    yield


app = FastAPI(title="Mabel IA", version="0.1.0", lifespan=lifespan)

# Tope al cuerpo de las peticiones (D16 de `sesion-y-cabeceras`). El que rige es
# `TOPE_POR_DEFECTO` (128 KiB) salvo en estas dos rutas, que reciben más a
# propósito; cada número está medido en `openspec/changes/sesion-y-cabeceras/
# design.md` (D16) y lo vigilan `tests/test_tope_del_cuerpo.py` (que el mayor
# cuerpo legítimo de cada una cabe, y que cada patrón sigue apuntando a una ruta
# que existe: un renombrado no puede dejar a la ruta con el tope pequeño).
TOPES_DEL_CUERPO = (
    # El chat sin historial manda el hilo como `contexto`: hasta 40 turnos de 8000
    # unidades (`chatStore.ts`), 970 570 bytes en el peor caso (texto BMP no
    # latino, 3 bytes por unidad). 1 MiB los cubre, y a los 50 turnos del esquema
    # en español (809 700 bytes) también.
    TopeDeRuta(
        "POST",
        re.compile(r"^/api/v1/sessions/[^/]+/messages$"),
        MIB,
        "La solicitud es demasiado grande.",
    ),
    # El CSV de la importación de instrumentos, más lo que añade el multipart
    # (unos cientos de bytes de fronteras y cabeceras; 64 KiB de margen). Lo que
    # pasa de `MAX_UPLOAD_BYTES` pero cabe aquí lo rechaza la ruta con su aviso.
    TopeDeRuta(
        "POST",
        re.compile(r"^/api/v1/admin/study-imports$"),
        MAX_UPLOAD_BYTES + 64 * KIB,
        f"El archivo pesa más de {MAX_UPLOAD_BYTES // KIB} KB. Se esperaba un CSV con las respuestas del estudio.",
    ),
)

# Va por dentro de CORS (se registra antes) para que el 413 lleve sus cabeceras y
# el navegador del desarrollo, que habla con el 8000 desde el 5173, pueda leerlo.
app.add_middleware(TopeDelCuerpoMiddleware, topes=TOPES_DEL_CUERPO)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Ruta que Railway sondea para decidir si el contenedor está vivo. Queda
# fuera de la redirección canónica: el sondeo llega con el host interno y
# devolverle un 301 haría que el deploy se diera por fallido.
_HEALTH_PATH = "/api/v1/health"


def redirect_to_canonical_host(request: Request) -> RedirectResponse | None:
    """Lleva al dominio canónico lo que entre por un host antiguo.

    El subdominio `*.up.railway.app` siguió publicado después de montar
    `soymabel.com`, y dos hosts sirviendo lo mismo no es solo contenido
    duplicado: son dos orígenes distintos para el navegador, cada uno con
    su `localStorage`, su service worker y su sesión. Un estudiante que
    entrara por el viejo tendría una instalación paralela de la PWA que
    no comparte nada con la buena.

    Devuelve la redirección, o `None` si la petición sigue su camino. La
    aplica `CanonicalHostMiddleware`, justo debajo.
    """
    if settings.CANONICAL_HOST and settings.redirect_hosts_list:
        # El header `Host` puede traer puerto («ejemplo.com:443»).
        host = (request.headers.get("host") or "").split(":")[0].lower()
        if host in settings.redirect_hosts_list and request.url.path != _HEALTH_PATH:
            destino = urlunsplit(("https", settings.CANONICAL_HOST, request.url.path, request.url.query, ""))
            # 308 y no 301 fuera de GET/HEAD: los navegadores degradan el
            # 301 a GET y perderían el cuerpo. Una PWA vieja enviando un
            # mensaje por POST acabaría en un GET vacío contra el dominio
            # nuevo, y el estudiante vería fallar su mensaje sin motivo.
            codigo = 301 if request.method in ("GET", "HEAD") else 308
            return RedirectResponse(destino, status_code=codigo)
    return None


class CanonicalHostMiddleware:
    """La redirección al dominio canónico, como middleware ASGI puro.

    Hasta el 2026-09-26 era un `@app.middleware("http")`. En Starlette eso es
    un `BaseHTTPMiddleware`, que le pasa a la ruta un `receive` envuelto: bajo
    él, `request.is_disconnected()` devolvía siempre `False`, aunque el
    cliente se hubiera ido. El saludo sin historial lo pregunta para no marcar
    como dado un saludo que nadie recibió (el proxy corta a los 125 s un
    saludo en frío), así que en producción lo marcaba siempre (validación de
    `flujo-del-estudiante`, C1/P1). Un middleware ASGI puro no toca ni el
    `receive` ni el `send`: si no redirige, la petición sigue tal cual.

    Hace lo mismo que antes, con la misma función: las mismas redirecciones y
    la misma excepción para el sondeo de Railway. Solo mira las peticiones
    HTTP; el arranque (`lifespan`) y los websockets pasan de largo, como con
    el middleware anterior. Lo fijan `tests/test_redireccion_canonica.py`
    (escritas antes del cambio) y `tests/test_saludo_con_la_pila_real.py`.

    Se registra *después* del middleware de CORS a propósito: Starlette
    envuelve en orden inverso al de registro, así que este queda por fuera y
    responde antes de que nada más toque la petición, que es lo que se quiere
    de una redirección.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            redireccion = redirect_to_canonical_host(Request(scope))
            if redireccion is not None:
                await redireccion(scope, receive, send)
                return
        await self.app(scope, receive, send)


app.add_middleware(CanonicalHostMiddleware)

# El último que se registra es el más externo: envuelve también la redirección
# canónica, el CORS y los errores que responde una ruta (D8 de `sesion-y-cabeceras`).
# Va después de CORS y de la redirección a propósito; `tests/test_cabeceras_de_seguridad.py`
# lo vigila. Cualquier middleware nuevo se registra ANTES de este.
app.add_middleware(CabecerasDeSeguridadMiddleware)


app.include_router(auth_router, prefix="/api/v1")
app.include_router(consent_router, prefix="/api/v1")
app.include_router(users_router, prefix="/api/v1")
app.include_router(preference_router, prefix="/api/v1")
app.include_router(session_router, prefix="/api/v1")
app.include_router(report_router, prefix="/api/v1")
app.include_router(safety_event_router, prefix="/api/v1")
app.include_router(system_config_router, prefix="/api/v1")
app.include_router(data_control_router, prefix="/api/v1")
app.include_router(llm_health_router, prefix="/api/v1")

# Admin routers (grouped at the end)
app.include_router(admin_users_router, prefix="/api/v1")
app.include_router(admin_reports_router, prefix="/api/v1")
app.include_router(admin_safety_events_router, prefix="/api/v1")
app.include_router(admin_metrics_router, prefix="/api/v1")
app.include_router(admin_config_router, prefix="/api/v1")
app.include_router(admin_audit_logs_router, prefix="/api/v1")
app.include_router(admin_study_imports_router, prefix="/api/v1")


@app.get("/api/v1/health")
async def health_check():
    return {"status": "ok", "version": "0.1.0"}


# ---------------------------------------------------------------------------
# Frontend SPA — sirve el build de Vite cuando existe (deploy en Railway).
# En dev local el frontend corre aparte en :5173, asi que si no hay carpeta
# `static/` simplemente no montamos nada y los browsers ven el 404 esperado.
# ---------------------------------------------------------------------------

_FRONTEND_DIR = (Path(__file__).resolve().parent.parent / "static").resolve()

if _FRONTEND_DIR.is_dir():
    # /assets/* y demas archivos de Vite con sus hashes
    _ASSETS_DIR = _FRONTEND_DIR / "assets"
    if _ASSETS_DIR.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_ASSETS_DIR)), name="assets")

    _INDEX_FILE = _FRONTEND_DIR / "index.html"

    # Solo registramos el catch-all si el build esta completo. Sin esto, un
    # static/ parcial (sin index.html) provocaria 500 silencioso en cada
    # request al SPA porque FileResponse rompe sobre archivo inexistente.
    if _INDEX_FILE.is_file():
        # CR-05 (review 2026-05-25): el service worker (`sw.js`) y los
        # artefactos PWA (`manifest.webmanifest`, `workbox-*.js`,
        # `registerSW.js`) DEBEN servirse con `Cache-Control: no-cache`.
        # Sin esto el browser aplica heuristic caching (~10% del
        # Last-Modified delta) y pinea a usuarios en una versión vieja
        # del SW indefinidamente — `registerType: 'autoUpdate'` solo
        # dispara cuando el browser re-fetcha `sw.js`.
        _NO_CACHE_PATTERNS = (
            "sw.js",
            "manifest.webmanifest",
            "registerSW.js",
        )

        def _spa_file_response(path: Path) -> FileResponse:
            name = path.name
            if name in _NO_CACHE_PATTERNS or name.startswith("workbox-"):
                return FileResponse(
                    path,
                    headers={
                        "Cache-Control": "no-cache, no-store, must-revalidate",
                    },
                )
            return FileResponse(path)

        @app.get("/{full_path:path}", include_in_schema=False)
        async def spa_fallback(full_path: str):
            """Catch-all para React Router. SEGURIDAD: resolvemos la ruta
            destino y verificamos que quede DENTRO de `_FRONTEND_DIR`
            antes de servirla; sin esta validacion, un GET con `../`
            permitiria leer cualquier archivo legible del container
            (config.py con JWT_SECRET, .env files leakeados al build,
            todo el codigo fuente).
            """
            if full_path.startswith("api/"):
                raise HTTPException(status_code=404)
            if not full_path:
                return _spa_file_response(_INDEX_FILE)
            candidate = (_FRONTEND_DIR / full_path).resolve()
            try:
                candidate.relative_to(_FRONTEND_DIR)
            except ValueError:
                # Intento de path traversal: caemos al SPA en vez de 403
                # para no filtrar la existencia del filtro.
                return _spa_file_response(_INDEX_FILE)
            if candidate.is_file():
                return _spa_file_response(candidate)
            # Si piden un artefacto PWA CONOCIDO y NO existe, devolver
            # 404 explícito en lugar de servir index.html (que falla la
            # registración SW silenciosamente con un misleading parse
            # error en console). CR-A3 (review 2026-05-26): restringimos
            # el 404 a los nombres específicos del build PWA — antes
            # incluía cualquier `.js`/`.json`/`.map`/`.webmanifest` lo
            # que podría romper React Router deep links si la app
            # añadiera rutas que terminan en esos sufijos (p.ej.
            # `/datasets/empathy.json` para descargas, o un futuro
            # `/sessions/{id}.json` API alterno).
            if candidate.name in _NO_CACHE_PATTERNS or candidate.name.startswith("workbox-"):
                raise HTTPException(status_code=404)
            return _spa_file_response(_INDEX_FILE)
