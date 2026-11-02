from pathlib import Path

from pydantic_settings import BaseSettings

from app.core.institucion import INSTITUCION

# Resolve .env from project root (parent of backend/)
_env_file = Path(__file__).resolve().parents[3] / ".env"

# La versión de la app, la misma que `frontend/package.json` (decisión 26 del
# PO, 2026-10-17). La declaran FastAPI y `/api/v1/health` (`app/main.py`); el
# panel la pinta con el código corto del despliegue al lado. Es una constante
# y no un campo de `Settings` a propósito: no es configuración del despliegue,
# y no puede cambiarla una variable de entorno. `tests/test_version_de_la_app.py`
# falla si los dos lados no dicen lo mismo.
APP_VERSION = "1.0.0"


class Settings(BaseSettings):
    DATABASE_URL: str
    # JWT_SECRET tiene default "" para que procesos auxiliares (cron de
    # retención, scripts de mantenimiento) puedan importar `settings`
    # sin necesitar la variable. El web service la requiere y la valida
    # en su lifespan (`app/main.py`), abortando boot si está vacía.
    # Antes era `str` sin default → cron crasheaba al import con
    # ValidationError aunque no usa JWT. Audit 2026-05-24.
    JWT_SECRET: str = ""
    # Clave con la que se firman los seudónimos de las exportaciones CSV.
    # Vacía = se usa `JWT_SECRET` como respaldo, que es lo que hay hoy en
    # todos los despliegues. Conviene darle valor propio: `JWT_SECRET` es un
    # secreto de autenticación con su propia rotación, y rotarlo cambiaría en
    # silencio todos los seudónimos ya exportados. Ver
    # `app/core/anonimizacion.py`.
    EXPORT_PSEUDONYM_KEY: str = ""
    # --- LLM: el motor que responde lo decide el panel -------------------
    # Cada motor es una ficha declarada en `app/services/llm/motores.py`, y el
    # activo es `system_config.llm_provider_active`. `LLM_PROVIDER` solo cuenta
    # sin base de datos o con un valor desconocido en ella: el id de una ficha o
    # uno de sus alias (`openai_compat`, `gemini_native`). Vacía, el motor por
    # defecto del registro, que es lo mismo que daba `openai_compat`.
    LLM_PROVIDER: str = ""
    # `LLM_FLAVOR` se retiró el 2026-09-26 (cambio `limpieza-previa`): nada la
    # leía desde que el prompt lo decide el proveedor activo. Un `.env` que la
    # conserve no arranca (`extra_forbidden`); basta con borrar la línea.
    # Las cuatro de abajo las lee la ficha de Mabel-Gemma4 v1, y las tres de
    # `GEMINI_*` la de Gemini (`motores.py`, `DelEntorno`). En producción,
    # `LLM_BASE_URL` apunta a Modal, `LLM_MODEL` es el alias del fine-tune y
    # `LLM_TIMEOUT_MS` vale 180000 (`docs/DEPLOY_RUNBOOK.md` §3.4).
    # Sin `LLM_BASE_URL`, la ficha de Mabel queda sin configurar: no se usa, el
    # arranque lo avisa y el panel no deja elegirla. Hasta el 2026-10-18 apuntaba
    # por defecto al endpoint compatible de Gemini, que rechaza con un 400 los
    # ajustes del fine-tune, y un clon nuevo fallaba en cada mensaje. Con solo una
    # clave de Gemini: `GEMINI_API_KEY` y `LLM_PROVIDER=gemini` (docs/LOCAL_DEV_SETUP.md).
    LLM_BASE_URL: str = ""
    LLM_API_KEY: str = ""
    # El alias del fine-tune en el servidor de Modal.
    LLM_MODEL: str = "mabel-gemma4-e4b-Q4_K_M"
    LLM_TIMEOUT_MS: int = 30000
    # --- Legacy Gemini-native config (kept for the fallback adapter) -----
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.5-flash"
    GEMINI_TIMEOUT_MS: int = 30000
    CORS_ORIGINS: str = "http://localhost:5173"
    # --- Dominio canónico -----------------------------------------------
    # Host público definitivo (sin esquema ni puerto), p. ej. `soymabel.com`.
    # Vacío = redirección desactivada, que es lo que queremos en local y en
    # los tests: nadie desarrolla contra un host canónico.
    CANONICAL_HOST: str = ""
    # Hosts que deben redirigir al canónico (CSV), p. ej. el subdominio
    # `*.up.railway.app` que quedó publicado antes de tener dominio propio.
    #
    # Es una lista explícita y no un "todo lo que no sea el canónico" a
    # propósito: Railway sondea el servicio por su host interno, y una
    # regla que redirigiera cualquier host desconocido convertiría ese
    # sondeo en un 301 y el healthcheck se daría por fallido.
    REDIRECT_HOSTS: str = ""
    CONTEXT_WINDOW_SIZE: int = 20
    # Dominios de correo que pueden auto-registrarse como estudiantes (D-24).
    # CSV para admitir más de uno sin tocar código. El admin se siembra por
    # env vars y no pasa por este filtro. El valor por defecto es el de la
    # institución (`app/core/institucion.py`), no una cadena escrita aquí.
    INSTITUTIONAL_EMAIL_DOMAINS: str = ",".join(INSTITUCION.dominios_de_correo)

    # --- Correo saliente (Resend) ----------------------------------------
    # Vacío = no se envía nada y el flujo NO se rompe: los tokens de
    # recuperación se siguen creando, simplemente no los recibe nadie, que
    # es exactamente lo que pasaba antes de cablear esto. Opcional a
    # propósito para que el entorno local, el cron y la suite no necesiten
    # una clave real.
    RESEND_API_KEY: str = ""
    # Remitente. El dominio tiene que estar verificado en Resend
    # (soymabel.com lo está desde 2026-09-19); si no, la API responde 403 y
    # el correo no sale.
    EMAIL_FROM: str = "Mabel IA <no-reply@soymabel.com>"
    # A dónde va la respuesta si un estudiante le da a «Responder». Vacío =
    # sin Reply-To, que hoy es lo correcto: nadie recibe en @soymabel.com.
    EMAIL_REPLY_TO: str = ""
    EMAIL_TIMEOUT_MS: int = 10000

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",")]

    @property
    def redirect_hosts_list(self) -> list[str]:
        """Hosts a redirigir, normalizados: sin espacios, sin puerto, en minúsculas."""
        return [h.strip().lower().split(":")[0] for h in self.REDIRECT_HOSTS.split(",") if h.strip()]

    @property
    def institutional_email_domains_list(self) -> list[str]:
        return [d.strip().lower() for d in self.INSTITUTIONAL_EMAIL_DOMAINS.split(",") if d.strip()]

    @property
    def public_base_url(self) -> str:
        """Base de las URL que viajan por correo.

        `CANONICAL_HOST` es el host pelado (`soymabel.com`), sin esquema ni
        barra. Vacío significa que no hay dominio canónico configurado —el
        caso de local y de la suite—, y ahí los enlaces apuntan al servidor
        de Vite, que es donde vive el front.

        Importa que esto sea una sola fuente: un enlace de recuperación
        apuntando al host equivocado es un enlace que el estudiante no
        puede usar, y no hay forma de que se entere de por qué.
        """
        if self.CANONICAL_HOST:
            return "https://" + self.CANONICAL_HOST.strip().strip("/")
        return "http://localhost:5173"

    @property
    def effective_llm_api_key(self) -> str:
        """
        Resolve the LLM API key with fallback to GEMINI_API_KEY.

        Why this exists: legacy .env files only define GEMINI_API_KEY (the
        repo lived on Gemini-native for months before the OpenAI-compat
        migration). Without this fallback, anyone pulling the new branch
        without updating their .env would boot AsyncOpenAI with api_key=''
        and every chat request would 401.

        Preference order: LLM_API_KEY → GEMINI_API_KEY → empty.
        Consumers should always read this property, NEVER `LLM_API_KEY`
        directly.
        """
        if self.LLM_API_KEY:
            return self.LLM_API_KEY
        return self.GEMINI_API_KEY

    model_config = {"env_file": str(_env_file), "env_file_encoding": "utf-8"}


def _coerce_async_pg_url(url: str) -> str:
    """Railway's Postgres plugin injects DATABASE_URL as `postgres://` or
    `postgresql://`. SQLAlchemy + asyncpg need the explicit driver
    suffix (`postgresql+asyncpg://`), otherwise the engine boots with
    the sync psycopg2 driver and async sessions fail at startup.
    """
    if url.startswith("postgres://"):
        return "postgresql+asyncpg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+asyncpg" not in url:
        return "postgresql+asyncpg://" + url[len("postgresql://") :]
    return url


settings = Settings()
settings.DATABASE_URL = _coerce_async_pg_url(settings.DATABASE_URL)
