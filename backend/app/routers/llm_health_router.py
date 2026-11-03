"""Health/warm-up endpoint para el provider LLM activo.

Sirve para que el frontend dispare una llamada ligera al provider al
montar el chat, el modo voz o el home. Si el motor activo está cold
en su infraestructura (Modal scale-to-zero, etc), este ping empieza
el warmup en paralelo a que el usuario lea la pantalla, sin que vea
el avatar congelado esperando su primera frase.

Provider-aware (2026-05-26): la URL del ping NO viene de la env var
fija `LLM_BASE_URL` — se resuelve consultando `system_config.
llm_provider_active`, que el admin puede cambiar en caliente desde
/admin/config. Desde el 2026-10-17 (cambio `motores-declarados`), a dónde
sondear y con qué clave lo declara la ficha del motor activo (`motores.py`).

Estados posibles (idénticos para ambos providers):
  - warm  → endpoint /models respondió 200, modelo listo
  - cold  → endpoint /models respondió 503 (worker arrancando — Modal)
  - down  → cualquier otro error o timeout

Performance (CR-B1+B3, review 2026-05-26):
  - La conexión de BD se suelta con un `commit()` ANTES del httpx (~15s en
    cold start) para no holdearla durante 30+ pollers concurrentes. Hasta
    el 2026-09-26 esto solo lo decía el comentario (PER2-02).
  - El resultado se cachea server-side con TTL 15s — el endpoint es
    global (no depende del user), así que un solo ping por TTL window
    sirve a todos los usuarios y previene rate-limit 429 de Gemini
    free tier (60 req/min) cuando muchos estudiantes pollean a la vez.
"""

import asyncio
import logging
import time
from typing import TypedDict

import httpx
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.middleware.auth import get_current_user, is_admin
from app.models.user import User
from app.schemas.salud import SaludDelModelo
from app.services.llm import resolve_active_provider
from app.services.llm.motores import MOTOR_POR_DEFECTO, ficha

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/llm", tags=["llm"])


# CR-B3 (review 2026-05-26): cache de proceso por provider con TTL.
# El endpoint es idéntico para todos los usuarios (no depende del user),
# así que un solo ping por provider por TTL window basta para todos.
# Sin este cache, 30 estudiantes × polling 30s amplifican a 60 req/min
# hacia Gemini /models — free tier (60 req/min) entra a 429 y todos
# los chips muestran 'down' falso.
_CACHE_TTL_SECONDS = 15.0


class _HealthCacheEntry(TypedDict):
    payload: dict
    fetched_at: float


_health_cache: dict[str, _HealthCacheEntry] = {}


def _health_target_for(provider: str) -> tuple[str, str]:
    """Devuelve (url, authorization_header_value) para sondear el motor `provider`.

    Los dos salen de su ficha (`motores.py`): la dirección del sondeo (la lista de
    modelos, `/models`, que no gasta fichas) y la clave, la misma que usa su
    adaptador. Hasta el 2026-10-17 esto estaba escrito aquí por motor, y el sondeo
    de Gemini probaba una clave de respaldo que su adaptador no miraba (CR-B2,
    review 2026-05-26: muchos deploys legacy solo tienen `LLM_API_KEY`).
    """
    motor = ficha(provider) or MOTOR_POR_DEFECTO
    key = motor.clave_efectiva()
    return motor.direccion_del_sondeo() or "", f"Bearer {key}" if key else ""


async def _do_ping(provider: str) -> dict:
    """Hace el ping HTTP al endpoint del provider y devuelve el payload
    de status/elapsed/etc. Aislado del manejo de cache y de la session
    BD para que sea testeable y para que el endpoint pueda liberar la
    session antes de entrar aquí (CR-B1)."""
    motor = ficha(provider) or MOTOR_POR_DEFECTO
    if motor.lo_que_falta() is not None:
        # Sin dirección no hay a quién preguntar (2026-10-18): se dice sin salir a
        # la red. El chip queda en «no disponible», como el chat.
        return {"status": "down", "reason": "sin_configurar", **_motor(provider)}
    url, auth_header = _health_target_for(provider)
    started = asyncio.get_event_loop().time()
    try:
        # timeout 15s: NO bajar de 12s. El cold start de Modal devuelve
        # 503 con body 'Loading model' DENTRO de ~2-5s (no espera los
        # 90s de carga completa). Pero proxies/redes pueden tardar
        # varios segundos en establecer la conexión inicial. Con
        # timeout=5s, el health check fallaba con TimeoutException
        # durante el cold start mismo, devolvía 'down' en vez de 'cold'
        # y el banner UX nunca aparecía (audit 2026-05-23). Gemini
        # responde típicamente <1s, así que el timeout amplio no
        # introduce penalty real en ese provider.
        async with httpx.AsyncClient(timeout=15.0) as client:
            r = await client.get(
                url,
                headers={"Authorization": auth_header} if auth_header else {},
            )
        elapsed_ms = int((asyncio.get_event_loop().time() - started) * 1000)
        if r.status_code == 200:
            return {"status": "warm", "elapsed_ms": elapsed_ms, **_motor(provider)}
        if r.status_code == 503:
            # Modal está calentando el worker. Gemini no devuelve 503
            # en este endpoint — la rama queda inactiva ahí, sin daño.
            return {"status": "cold", "elapsed_ms": elapsed_ms, **_motor(provider)}
        logger.warning(
            "LLM health upstream (%s) returned %d (%s)",
            provider,
            r.status_code,
            r.text[:200],
        )
        return {
            "status": "down",
            "elapsed_ms": elapsed_ms,
            "http_status": r.status_code,
            **_motor(provider),
        }
    except httpx.TimeoutException:
        return {"status": "down", "reason": "timeout", **_motor(provider)}
    except Exception as e:  # noqa: BLE001
        logger.exception("LLM health check failed for provider %s", provider)
        return {
            "status": "down",
            "reason": type(e).__name__,
            "detail": str(e)[:200],
            **_motor(provider),
        }


def _motor(provider: str) -> dict:
    """El id del motor y el nombre que declara su ficha, para el administrador.

    El chip del Resumen pinta `provider_label` tal cual: el cliente no conoce
    ningún motor (cambio `motores-declarados`).
    """
    motor = ficha(provider) or MOTOR_POR_DEFECTO
    return {"provider": provider, "provider_label": motor.nombre}


# Lo que nombra al motor: solo para quien pasa la guarda de administrador.
_SOLO_PARA_ADMINISTRADOR = frozenset({"provider", "provider_label"})


def _visible_para(user: User, payload: dict) -> dict:
    """Quita el nombre del motor a quien no sea administrador.

    `CLAUDE.md` es explícito: Mabel IA es la única identidad, y la del
    proveedor no se expone. Este endpoint devolvía `"provider": "gemini"`
    a cualquier estudiante autenticado, y la cabecera del chat lo pintaba
    tal cual —«Motor activo: Gemini (Google)»— en el desplegable de estado.
    Detectado probando producción el 2026-09-15.

    Para el administrador sí es información operativa legítima: el panel
    permite cambiar de motor en caliente y necesita ver cuál está activo.

    Nota: esto no oculta nada que el estudiante no sepa —el consentimiento
    v3.0 declara la transferencia a Google—; separa el dato legal, que se
    firma una vez y por escrito, de la marca de un tercero asomando en la
    superficie de conversación.
    """
    if is_admin(user):
        return payload
    return {k: v for k, v in payload.items() if k not in _SOLO_PARA_ADMINISTRADOR}


# El contrato tiene claves que pueden faltar (cada camino del sondeo trae las suyas, y
# el motor solo llega al administrador): `response_model_exclude_unset`, para que el
# estudiante no reciba `"provider": null` (`schemas/salud.py`).
@router.get("/health", response_model=SaludDelModelo, response_model_exclude_unset=True)
async def llm_health(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict:
    """Ping no-bloqueante al endpoint `/models` del provider LLM activo.

    Devuelve estado + latencia + provider. NO consume tokens. Diseñado
    para pre-warming: invocar al montar Chat, Voice, Home, CheckIn,
    Admin Dashboard, y al recuperar el foco si lleva >5 min.

    Performance (CR-B1+B3): resolver provider DESDE BD primero, soltar
    inmediatamente la conexión con un `commit()` (R2-5), y luego hacer httpx
    contra el provider externo o servir resultado cacheado. Sin esto,
    bajo carga concurrente de pollers, el pool de Postgres se agota
    durante cold starts de Modal (15s × N usuarios = exhaustion).
    """
    # PASO 1: resolver provider activo y SOLTAR la conexión.
    # La sesión de la dependencia vive hasta que termina la respuesta, y la
    # transacción que abrieron las lecturas —el usuario en
    # `get_current_user`, el proveedor aquí— retiene una conexión del pool
    # hasta el siguiente `commit()`. Este comentario prometía «0 conexiones»
    # durante el ping sin que ninguna línea lo cumpliera: la ronda 2 de la
    # auditoría midió 12 retenidas con la caché vencida y el pool entero en
    # el primer minuto de un arranque en frío de Modal (PER2-02). Confirmar
    # solo lecturas no escribe nada; suelta la conexión antes del ping y de
    # la caché por igual (`tests/test_conexion_libre_durante_el_modelo.py`).
    provider = await resolve_active_provider(db)
    await db.commit()

    # PASO 2: cache server-side por provider con TTL.
    # Si hay entrada fresca, servir sin tocar el provider externo.
    now = time.monotonic()
    cached = _health_cache.get(provider)
    if cached is not None and (now - cached["fetched_at"]) < _CACHE_TTL_SECONDS:
        # Devolvemos COPIA para que callers que mutaran el dict no
        # contaminen la entrada del cache (defensa cheap).
        return _visible_para(current_user, {**cached["payload"], "cached": True})

    # PASO 3: cache miss — hacer ping real y poblar cache.
    payload = await _do_ping(provider)
    _health_cache[provider] = {"payload": payload, "fetched_at": now}
    return _visible_para(current_user, payload)
