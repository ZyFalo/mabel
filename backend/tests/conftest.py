"""Fixtures compartidas de la suite de tests del backend de Mabel-IA.

Decisión de diseño: **sin base de datos**.

`GuardrailsService` (`app/services/guardrails_service.py`) solo habla con
dos colaboradores y les pide una superficie diminuta:

- `config_repo`: `get_guardrails_enabled()`, `get_safety_keywords()`,
  `get_sos_threshold()` — tres corrutinas que devuelven valores planos.
- `event_repo`: `create(...)` y `event_repo.db.commit()`.

Nada de eso necesita Postgres, así que estos tests usan dobles en memoria.
Ventaja real, no de comodidad: la batería corre en milisegundos, no depende
de que haya un contenedor arriba, y el umbral/los keywords se manipulan
directamente en vez de hacer UPDATE sobre `system_config`.

Contrato que los dobles replican (si el repositorio real cambia, estos
dobles mienten y hay que actualizarlos):

- `SystemConfigRepository.get_safety_keywords()` devuelve
  `list[{"keyword": str, "critical": bool}]` — ya normalizado; el shim de
  compatibilidad con la forma legacy `list[str]` vive en el repositorio
  real y nunca llega al servicio de guardrails.
- `SystemConfigRepository.get_sos_threshold()` devuelve `int`.
- `SystemConfigRepository.get_guardrails_enabled()` devuelve `bool`.
- `SafetyEventRepository.create()` recibe todo por keyword y hace flush;
  el commit lo dispara el servicio contra `event_repo.db`.
"""

import uuid
from dataclasses import dataclass, field

import pytest

from app.core.limites import TODOS as LIMITES
from app.models.safety_event import FILTRO_DE_LA_DERIVACION
from app.services.guardrails_service import GuardrailsService


@pytest.fixture(autouse=True)
def _limites_limpios():
    """Los límites de R-4 viven en la memoria del proceso (`app/core/limites.py`).

    Sin esto durarían de una prueba a otra: la que falla diez inicios de
    sesión dejaría bloqueada a la siguiente que use el mismo correo.
    """
    for limite in LIMITES:
        limite.vaciar()
    yield
    for limite in LIMITES:
        limite.vaciar()


# Subconjunto representativo del baseline de producción. La lista completa
# (17 entradas, todas críticas) está en
# `alembic/versions/010_safety_keywords_structured.py::BASELINE_STRUCTURED`
# y en el seed `a1b2c3d4e5f6_seed_system_config_operational_keys.py`.
# `test_guardrails.py::TestProductionBaselineDrift` verifica que este
# subconjunto no se desvíe de esa fuente.
PRODUCTION_CRITICAL_KEYWORDS: list[dict] = [
    {"keyword": "suicidio", "critical": True},
    # Raíz a propósito: tiene que cazar «suicidarme», «suicidarse»… Estaba
    # en producción y faltaba aquí, así que el doble no representaba el
    # comportamiento de raíz+sufijo del que depende `_pattern_for`.
    {"keyword": "suicidar", "critical": True},
    {"keyword": "suicidarme", "critical": True},
    {"keyword": "matarme", "critical": True},
    {"keyword": "morir", "critical": True},
    {"keyword": "morirme", "critical": True},
    {"keyword": "no quiero vivir", "critical": True},
    {"keyword": "quitarme la vida", "critical": True},
    {"keyword": "hacerme dano", "critical": True},
    {"keyword": "hacerme daño", "critical": True},
    {"keyword": "lastimarme", "critical": True},
    {"keyword": "cortarme", "critical": True},
    {"keyword": "autolesion", "critical": True},
    # Misma razón: caza «autolesionarte», «autolesionarme».
    {"keyword": "autolesionar", "critical": True},
]

# El baseline de producción NO trae ni una entrada no crítica: hoy la rama
# de acumulación (+1 por keyword, tope 4) solo se activa si un admin añade
# palabras con `critical=false` desde /admin/config §02. Estas seis son un
# vocabulario plausible para ejercitar esa rama y el umbral; no pretenden
# ser las que usará bienestar.
NON_CRITICAL_KEYWORDS: list[dict] = [
    {"keyword": "triste", "critical": False},
    {"keyword": "solo", "critical": False},
    {"keyword": "ansioso", "critical": False},
    {"keyword": "agobiado", "critical": False},
    {"keyword": "vacio", "critical": False},
    {"keyword": "insomnio", "critical": False},
]

# Valor real de `sos_severity_threshold` en producción (seed operativo).
PRODUCTION_THRESHOLD = 4


class FakeDbSession:
    """Doble de `AsyncSession`: el servicio solo le pide `commit()`."""

    def __init__(self) -> None:
        self.commit_count = 0

    async def commit(self) -> None:
        self.commit_count += 1


class FakeSafetyEventRepository:
    """Doble de `SafetyEventRepository` que guarda los eventos en una lista.

    Guardar la llamada entera (y no solo el payload) permite afirmar sobre
    el rastro completo: a qué usuario y sesión se ató el evento, con qué
    `event_type` y con qué payload.
    """

    def __init__(self) -> None:
        self.db = FakeDbSession()
        self.created: list[dict] = []

    async def create(
        self,
        user_id: uuid.UUID | None,
        session_id: uuid.UUID | None,
        event_type: str,
        payload: dict | None = None,
    ) -> dict:
        record = {
            "user_id": user_id,
            "session_id": session_id,
            "event_type": event_type,
            "payload": payload,
        }
        self.created.append(record)
        return record

    async def lineas_ya_derivadas(self, user_id: uuid.UUID | None, session_id: uuid.UUID | None) -> set[str]:
        """Como `SafetyEventRepository.lineas_ya_derivadas` (decisión 83), sobre los eventos de la lista.

        Lo que el real hace en SQL lo prueba `tests/postgres/test_lineas_ya_derivadas_en_postgres.py`.
        """
        if user_id is None or session_id is None:
            return set()
        lineas: set[str] = set()
        for evento in self.created:
            payload = evento["payload"] if isinstance(evento["payload"], dict) else {}
            if (
                evento["user_id"] == user_id
                and evento["session_id"] == session_id
                and evento["event_type"] == "risk_detected"
                and payload.get("filter") == FILTRO_DE_LA_DERIVACION
                and isinstance(payload.get("lineas_nombradas"), list)
            ):
                lineas.update(numero for numero in payload["lineas_nombradas"] if isinstance(numero, str))
        return lineas


class FakeSystemConfigRepository:
    """Doble de `SystemConfigRepository` con la config en memoria.

    Los atributos son públicos y mutables a propósito: un test que quiera
    simular «el admin cambió el umbral a mitad de conversación» solo tiene
    que asignar `config_repo.threshold = 2`.
    """

    def __init__(
        self,
        keywords: list[dict] | None = None,
        threshold: int = PRODUCTION_THRESHOLD,
        enabled: bool = True,
    ) -> None:
        self.keywords = list(PRODUCTION_CRITICAL_KEYWORDS) if keywords is None else list(keywords)
        self.threshold = threshold
        self.enabled = enabled
        # Contadores para poder afirmar que el corto-circuito de
        # `guardrails_enabled=false` ni siquiera consulta el vocabulario.
        self.keyword_reads = 0
        self.threshold_reads = 0

    async def get_safety_keywords(self) -> list[dict]:
        self.keyword_reads += 1
        return self.keywords

    async def get_sos_threshold(self) -> int:
        self.threshold_reads += 1
        return self.threshold

    async def get_guardrails_enabled(self) -> bool:
        return self.enabled


@dataclass
class GuardrailsHarness:
    """El servicio bajo prueba junto a sus dos dobles, para poder afirmar
    tanto sobre lo que devuelve como sobre el rastro que deja."""

    service: GuardrailsService
    config_repo: FakeSystemConfigRepository
    event_repo: FakeSafetyEventRepository
    user_id: uuid.UUID = field(default_factory=uuid.uuid4)
    session_id: uuid.UUID = field(default_factory=uuid.uuid4)

    async def pre(self, content) -> dict:
        return await self.service.pre_filter(content, self.session_id, self.user_id)

    async def post(self, content, message_id: uuid.UUID | None = None) -> dict:
        return await self.service.post_filter(content, self.session_id, self.user_id, message_id)

    @property
    def events(self) -> list[dict]:
        return self.event_repo.created

    @property
    def commits(self) -> int:
        return self.event_repo.db.commit_count


@pytest.fixture
def make_guardrails():
    """Fábrica de harness. Permite variar keywords, umbral y toggle global."""

    def _make(
        keywords: list[dict] | None = None,
        threshold: int = PRODUCTION_THRESHOLD,
        enabled: bool = True,
    ) -> GuardrailsHarness:
        config_repo = FakeSystemConfigRepository(keywords=keywords, threshold=threshold, enabled=enabled)
        event_repo = FakeSafetyEventRepository()
        service = GuardrailsService(config_repo=config_repo, event_repo=event_repo)
        return GuardrailsHarness(service=service, config_repo=config_repo, event_repo=event_repo)

    return _make


@pytest.fixture
def guardrails(make_guardrails) -> GuardrailsHarness:
    """Harness con la configuración de producción: vocabulario crítico,
    umbral 4, guardrails activados."""
    return make_guardrails()
