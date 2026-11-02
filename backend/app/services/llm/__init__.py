"""La fábrica de motores: qué ficha está activa y con qué adaptador se le habla.

Los motores son fichas declaradas en `motores.py` (cambio `motores-declarados`,
2026-10-17). Aquí solo se decide cuál responde y se construye su adaptador; nada de
este archivo sabe qué motores existen.

El motor activo se determina, en orden de precedencia:

1. **BD** — `system_config.llm_provider_active`, con el id de una ficha (o uno de
   sus alias). Editable en caliente desde el panel admin (`/admin/config`) sin
   redeploy. Cada request lee la key vía `SystemConfigRepository`, que
   ya tiene cache per-instance (un solo SELECT por request, no por
   turno). El costo es despreciable y NO requiere cache de proceso —
   evita el problema clásico multi-worker donde invalidar el cache
   solo afecta al worker actual y los demás siguen sirviendo el
   provider viejo hasta el TTL (CR-03, review 2026-05-25).

2. **Env var `LLM_PROVIDER`** (fallback) — usado por scripts offline
   (`smoke_tokens_capture.py`) y como bootstrap si la BD no está
   disponible al primer arranque. Vacía, el motor por defecto del registro.

3. **El motor por defecto** del registro (`MOTOR_POR_DEFECTO`).

Esta factory devuelve una tupla `(adapter, provider_name)`: el nombre es el id de
la ficha, y viaja junto al adapter para que el `ChatService` tome de la misma ficha
lo que le toca (el prompt, si se le puede anexar algo, la ventana y el título) sin
volver a leer la BD.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING

from app.core.config import settings
from app.services.llm.motores import (
    MOTOR_POR_DEFECTO,
    Adaptador,
    FichaDeMotor,
    MotorSinConfigurar,
    ficha,
    ids_declarados,
)
from app.services.llm.provider import LLMProvider

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


logger = logging.getLogger(__name__)


async def resolve_active_provider(db: AsyncSession | None) -> str:
    """Devuelve el id de la ficha activa leyendo BD (si hay) con fallback a env.

    Función pública compartida — llamada tanto por `get_llm_provider()`
    (factory del chat) como por `routers/llm_health_router.py` (health
    endpoint) y el panel. Tener una sola implementación evita drift entre lo
    que reporta el chip de estado y lo que realmente rutea el chat.
    CR-B5 (review 2026-05-26): antes existía una copia duplicada en
    el router con normalización casi idéntica pero independiente.

    Si el valor almacenado no es el id ni un alias de ninguna ficha, loguea
    warning y cae al fallback (CR-B6 review 2026-05-26: antes el
    valor desconocido se colapsaba silenciosamente al motor por defecto sin
    señal — un admin con typo en SQL directo nunca se enteraba).

    Lo mismo si nombra una ficha que este servidor no tiene configurada
    (`FichaDeMotor.lo_que_falta`, 2026-10-18): la migración 013 siembra la de
    Mabel, y en un clon con solo la clave de Gemini, sin `LLM_BASE_URL`, el
    motor lo dice `LLM_PROVIDER`. En producción la ficha guardada está
    configurada y el entorno no pinta nada.
    """
    if db is None:
        return _provider_from_env()

    try:
        from app.repositories.system_config_repository import SystemConfigRepository

        repo = SystemConfigRepository(db)
        raw = await repo.get_value("llm_provider_active")
        if isinstance(raw, str) and raw.strip():
            encontrada = ficha(raw)
            if encontrada is not None and encontrada.lo_que_falta() is None:
                return encontrada.id
            if encontrada is not None:
                _avisar_una_vez("llm_provider_active", encontrada)
            else:
                # Valor desconocido: NO silenciar. El admin debería saber.
                logger.warning(
                    "llm_provider_active unknown value %r (expected one of %r), falling back to env LLM_PROVIDER",
                    raw.strip().lower(),
                    ids_declarados(),
                )
    except Exception:  # noqa: BLE001 — cualquier fallo de BD cae a env
        # No tumbar el chat si la lectura de config falla. Log mínimo
        # para no contaminar el response stream del LLM.
        logger.warning("llm_provider_active read failed, falling back to env LLM_PROVIDER")
    return _provider_from_env()


# Backward-compat alias (algunos imports legacy podrían usar el nombre
# privado). El símbolo público canónico es `resolve_active_provider`.
_resolve_active_provider = resolve_active_provider


def _provider_from_env() -> str:
    """El id de la ficha que nombra `LLM_PROVIDER` (bootstrap / fallback).

    Acepta el id o un alias de una ficha. Vacía, el motor por defecto. Un valor que
    no es de ninguna ficha también cae al motor por defecto, ahora con un aviso: hasta
    el 2026-10-17 caía en silencio. Una ficha sin configurar, también, con su aviso.
    El motor por defecto se devuelve aunque esté sin configurar: no responde, y lo
    dicen el arranque, el panel y el chat, en vez de cambiar de motor en silencio.
    """
    crudo = settings.LLM_PROVIDER
    encontrada = ficha(crudo)
    if encontrada is not None and encontrada.lo_que_falta() is None:
        return encontrada.id
    if encontrada is not None:
        _avisar_una_vez("LLM_PROVIDER", encontrada)
    elif crudo and crudo.strip():
        logger.warning(
            "LLM_PROVIDER %r is not a declared engine (expected one of %r), using the default one",
            crudo,
            ids_declarados(),
        )
    return MOTOR_POR_DEFECTO.id


# Cada aviso de una ficha sin configurar, una vez por proceso: la resolución corre
# en cada mensaje.
_YA_AVISADOS: set[tuple[str, str, str]] = set()


def _avisar_una_vez(origen: str, motor: FichaDeMotor) -> None:
    falta = motor.lo_que_falta() or ""
    if (origen, motor.id, falta) in _YA_AVISADOS:
        return
    _YA_AVISADOS.add((origen, motor.id, falta))
    logger.warning(
        "%s names engine %r, which this server has not configured (missing %s): falling back (docs/LOCAL_DEV_SETUP.md)",
        origen,
        motor.id,
        falta,
    )


class AdaptadorSinConfigurar:
    """El adaptador de un motor al que le falta algo en este servidor: no llama a nadie.

    Cualquier llamada lanza `MotorSinConfigurar` diciendo qué falta, y el chat lo
    traduce a un aviso para el administrador. Sin esto, el cliente de OpenAI sin
    dirección no llegaría a ninguna parte, o iría a la API de OpenAI.
    """

    def __init__(self, motor: FichaDeMotor) -> None:
        self.ficha = motor
        self._model = motor.modelo_efectivo()

    @property
    def model_name(self) -> str:
        return self._model

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        raise MotorSinConfigurar(
            f"El motor «{self.ficha.nombre}» no está configurado en este servidor: falta "
            f"{self.ficha.lo_que_falta()} (docs/LOCAL_DEV_SETUP.md)."
        )
        yield  # pragma: no cover — lo hace generador asíncrono, como los demás adaptadores


async def ficha_activa(db: AsyncSession | None = None) -> FichaDeMotor:
    """La ficha del motor que responde ahora."""
    return ficha(await resolve_active_provider(db)) or MOTOR_POR_DEFECTO


def construir_adaptador(motor: FichaDeMotor) -> LLMProvider:
    """El adaptador que declara la ficha, construido con ella.

    A una ficha sin configurar (`lo_que_falta`), uno que no llama a nadie.
    """
    if motor.lo_que_falta() is not None:
        return AdaptadorSinConfigurar(motor)
    if motor.adaptador is Adaptador.SDK_DE_GEMINI:
        from app.services.llm.gemini_adapter import GeminiAdapter

        return GeminiAdapter(motor)
    from app.services.llm.openai_adapter import OpenAICompatAdapter

    return OpenAICompatAdapter(motor)


async def get_llm_provider(
    db: AsyncSession | None = None,
) -> tuple[LLMProvider, str]:
    """Devuelve (adapter, provider_name) según la key BD o env fallback.

    `provider_name` es el id de la ficha activa, y se propaga al `ChatService` para
    que tome de esa misma ficha lo suyo sin re-leer la BD (ver
    `ChatService.__init__`).
    """
    motor = await ficha_activa(db)
    return construir_adaptador(motor), motor.id
