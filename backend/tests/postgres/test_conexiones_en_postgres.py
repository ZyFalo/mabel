"""Ninguna conexión del pool queda en una transacción mientras el modelo genera, contra PostgreSQL (③, decisión 9).

Qué protege. Una transacción abierta es una conexión del pool retenida: la
sesión de SQLAlchemy la toma en la primera lectura y no la devuelve hasta el
siguiente `commit()`. El chat leía la sesión, las preferencias, el contexto y
las líneas de crisis y se quedaba esperando al modelo —segundos en caliente,
hasta minuto y medio en frío— con la conexión `idle in transaction`. Con el
pool de producción (5 + 10) la 16.ª petición simultánea moría a los 30 s, y con
ella el inicio de sesión y `/llm/health` (R2-5, `docs/AUDITORIA_CODIGO_2026-09-24.md` §3).

`test_conexion_libre_durante_el_modelo.py` lo prueba sin base, con una sesión
falsa que sabe si tiene una transacción abierta. Esta prueba es su contraparte
contra PostgreSQL, y es la que `capacidad-bajo-carga` dejó prometida («cuando
llegue Q-3»): lo que la sesión falsa no puede saber es cuándo cierra de verdad
la sesión real de la dependencia `get_db`, y eso lo decide FastAPI, no el
servicio. Una subida de FastAPI o de SQLAlchemy puede cambiarlo, y es el riesgo
que ③ solo pudo descartar midiendo (`backend/scripts/medir_pool_bajo_carga.py`,
20 peticiones con un modelo de 30 s: demasiado largo y dependiente del reloj
para cada push). Aquí, la versión corta y determinista.

Cómo lo mira. Monta la app real a nivel ASGI, con el motor y el pool reales de
`app.core.database` y `get_db` sin sustituir; solo el proveedor del modelo es
falso, y se queda esperando un evento. Lanza cinco mensajes a la vez de cinco
estudiantes. Cuando los cinco están generando, pregunta a `pg_stat_activity`:
ninguna conexión puede estar `idle in transaction`. Después suelta el evento y
exige que los cinco terminen. Con historial y sin él: sin él no hay ningún
`commit()` antes del modelo salvo el que lo suelta.

Qué exige del entorno. `DATABASE_URL` tiene que apuntar a la misma base que
`PRUEBAS_POSTGRES_URL`: el motor de la aplicación se crea al importarla, con la
primera. En el job `postgres` del CI lo hace; en local, `docs/LOCAL_DEV_SETUP.md`
§9.bis. Si no, la prueba se salta —y con `PRUEBAS_POSTGRES_OBLIGATORIAS=1`, falla—.
Y ver el estado de las sesiones ajenas en `pg_stat_activity` exige ser
superusuario o `pg_monitor`: el usuario del servicio del CI y el de desarrollo lo
son. Con otro rol las ve vacías, y es el tropiezo que tuvo ③ en producción con el
usuario `readonly`. Por eso la prueba comprueba antes que las ve.

Cambio `ci-completo` (decisión 6 de su diseño).
"""

from __future__ import annotations

import asyncio
import json
import time
import uuid
from datetime import UTC, datetime

import pytest
from fastapi import Depends, Request
from sqlalchemy import delete, text
from sqlalchemy.engine import make_url

from app.core import database
from app.core.config import _coerce_async_pg_url, settings
from app.main import app
from app.middleware.auth import require_consent
from app.models.preference import Preference
from app.models.session import Session
from app.models.user import User
from app.repositories.message_repository import MessageRepository
from app.repositories.preference_repository import PreferenceRepository
from app.repositories.safety_event_repository import SafetyEventRepository
from app.repositories.session_repository import SessionRepository
from app.repositories.system_config_repository import SystemConfigRepository
from app.routers import session_router
from app.services.chat_service import ChatService
from app.services.guardrails_service import GuardrailsService
from tests.postgres.conftest import URL, obligatorias

pytestmark = pytest.mark.postgres

ESTUDIANTES = 5
LIMITE_S = 20
MENSAJE = "Hoy tuve un día largo en la universidad y quería contártelo."
RESPUESTA = [
    "Te escucho. Un día largo en la universidad cansa más de lo que parece, ",
    "sobre todo cuando se juntan las clases, los trabajos y el trayecto de vuelta. ",
    "¿Qué fue lo que más te pesó hoy?",
]


def _misma_base(a: str, b: str) -> bool:
    ua, ub = make_url(_coerce_async_pg_url(a)), make_url(_coerce_async_pg_url(b))
    return (ua.host, ua.port, ua.database) == (ub.host, ub.port, ub.database)


@pytest.fixture
def motor_de_la_app():
    """El motor real de `app.core.database`, sin ninguna conexión heredada de otra prueba.

    Se crea al importar la aplicación y `pytest-asyncio` da un bucle de eventos
    a cada prueba: una conexión del pool creada en el bucle de la prueba anterior
    no sirve en este. Por eso se vacía el pool al empezar y al terminar.
    """
    if not _misma_base(settings.DATABASE_URL, URL):
        motivo = (
            "DATABASE_URL no apunta a la misma base que PRUEBAS_POSTGRES_URL: el motor de la aplicación, "
            "que es lo que se prueba, se crea con la primera"
        )
        if obligatorias():
            pytest.fail(motivo)
        pytest.skip(motivo)
    return database.engine


class ProveedorEnEspera:
    """Un modelo que se queda esperando a que la prueba lo suelte, y anota cuántos están dentro."""

    model_name = "modelo-en-espera"

    def __init__(self) -> None:
        self.generando = 0
        self.soltar = asyncio.Event()

    async def generate_stream(self, messages, system_prompt, config=None, usage_sink=None):
        self.generando += 1
        await self.soltar.wait()
        for trozo in RESPUESTA:
            yield trozo


class ClienteAsgi:
    """Lo que uvicorn le da a la app: el cuerpo de la petición y, al final, que el cliente cerró."""

    def __init__(self, cuerpo: bytes) -> None:
        self._cuerpo = cuerpo
        self._entregado = False
        self.cerro = asyncio.Event()
        self.enviado: list[dict] = []

    async def receive(self) -> dict:
        if not self._entregado:
            self._entregado = True
            return {"type": "http.request", "body": self._cuerpo, "more_body": False}
        await self.cerro.wait()
        return {"type": "http.disconnect"}

    async def send(self, mensaje: dict) -> None:
        self.enviado.append(mensaje)

    @property
    def estado(self) -> int | None:
        return next((m["status"] for m in self.enviado if m["type"] == "http.response.start"), None)

    @property
    def texto(self) -> str:
        return b"".join(m.get("body", b"") for m in self.enviado if m["type"] == "http.response.body").decode()


def peticion(sesion_id: uuid.UUID, usuario_id: uuid.UUID, cuerpo: bytes) -> dict:
    ruta = f"/api/v1/sessions/{sesion_id}/messages"
    return {
        "type": "http",
        "asgi": {"version": "3.0", "spec_version": "2.3"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": ruta,
        "raw_path": ruta.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": [
            (b"host", b"prueba"),
            (b"content-type", b"application/json"),
            (b"content-length", str(len(cuerpo)).encode()),
            # Quién escribe: lo lee `estudiante_de_la_prueba`, que sustituye a la autenticación.
            (b"x-prueba-usuario", str(usuario_id).encode()),
        ],
        "client": ("127.0.0.1", 50000),
        "server": ("prueba", 80),
    }


async def _hasta(condicion, limite_s: float, que: str) -> None:
    fin = time.monotonic() + limite_s
    while not condicion():
        assert time.monotonic() < fin, f"pasaron {limite_s} s sin que {que}"
        await asyncio.sleep(0.02)


async def _en_transaccion(fabrica) -> list[dict]:
    """Las conexiones de esta base en `idle in transaction`, sin la de la propia consulta."""
    async with fabrica() as db:
        filas = await db.execute(
            text(
                "SELECT pid, state, left(query, 120) AS ultima_consulta FROM pg_stat_activity "
                "WHERE datname = current_database() AND pid <> pg_backend_pid() "
                "AND state = 'idle in transaction'"
            )
        )
        return [dict(f._mapping) for f in filas]


@pytest.mark.parametrize("save_history", [True, False], ids=["con-historial", "sin-historial"])
async def test_ninguna_conexion_queda_en_transaccion_mientras_el_modelo_genera(fabrica, motor_de_la_app, save_history):
    marca = uuid.uuid4().hex[:8]
    usuarios = [uuid.uuid4() for _ in range(ESTUDIANTES)]
    sesiones = [uuid.uuid4() for _ in range(ESTUDIANTES)]
    async with fabrica() as db:
        for i, (usuario_id, sesion_id) in enumerate(zip(usuarios, sesiones, strict=True)):
            db.add(
                User(
                    id=usuario_id,
                    email=f"conexiones.{marca}.{i}@academia.umb.edu.co",
                    hashed_password="x",
                    role="student",
                )
            )
            await db.flush()
            db.add(
                Session(id=sesion_id, user_id=usuario_id, started_at=datetime.now(UTC), topic_hint="Una conversación")
            )
            db.add(Preference(user_id=usuario_id, save_history=save_history))
        await db.commit()

    # Sin esto la prueba no probaría nada: con otro rol `pg_stat_activity` oculta el estado de las demás.
    async with fabrica() as db:
        puede_verlas = (
            await db.execute(
                text(
                    "SELECT rolsuper OR pg_has_role(current_user, 'pg_monitor', 'member') "
                    "FROM pg_roles WHERE rolname = current_user"
                )
            )
        ).scalar_one()
    assert puede_verlas, (
        "el usuario de la prueba no puede ver el estado de las demás sesiones (hace falta superusuario o pg_monitor)"
    )

    proveedor = ProveedorEnEspera()
    por_id = dict(zip(usuarios, sesiones, strict=True))

    async def servicio_con_el_modelo_falso(db=Depends(database.get_db)) -> ChatService:
        config_repo = SystemConfigRepository(db)
        return ChatService(
            session_repo=SessionRepository(db),
            message_repo=MessageRepository(db),
            preference_repo=PreferenceRepository(db),
            llm=proveedor,
            guardrails=GuardrailsService(config_repo=config_repo, event_repo=SafetyEventRepository(db)),
            provider_name="mabel_gemma4",
            config_repo=config_repo,
        )

    async def estudiante_de_la_prueba(request: Request) -> User:
        # Sustituye a la autenticación y al consentimiento: lo que se mide es la
        # sesión de base de datos (`get_db`), que sigue siendo la real.
        return User(id=uuid.UUID(request.headers["x-prueba-usuario"]), email="x@academia.umb.edu.co", role="student")

    app.dependency_overrides[session_router._get_chat_service] = servicio_con_el_modelo_falso
    app.dependency_overrides[require_consent] = estudiante_de_la_prueba
    clientes: list[ClienteAsgi] = []
    tareas: list[asyncio.Task] = []
    await motor_de_la_app.dispose()
    try:
        for usuario_id in usuarios:
            cuerpo = json.dumps({"content": MENSAJE}).encode()
            cliente = ClienteAsgi(cuerpo)
            clientes.append(cliente)

            tareas.append(
                asyncio.create_task(
                    app(peticion(por_id[usuario_id], usuario_id, cuerpo), cliente.receive, cliente.send)
                )
            )

        await _hasta(
            lambda: proveedor.generando == ESTUDIANTES, LIMITE_S, f"los {ESTUDIANTES} mensajes estuvieran generando"
        )

        retenidas = await _en_transaccion(fabrica)
        assert not retenidas, (
            f"{len(retenidas)} conexiones del backend quedaron `idle in transaction` mientras el modelo generaba "
            f"({'con' if save_history else 'sin'} historial): cada una es una conexión del pool que no sirve a nadie. "
            f"Última consulta de cada una: {[r['ultima_consulta'] for r in retenidas]}"
        )

        proveedor.soltar.set()
        await asyncio.wait_for(asyncio.gather(*tareas), timeout=LIMITE_S)
        for cliente in clientes:
            cliente.cerro.set()
            assert cliente.estado == 200, f"un mensaje terminó con {cliente.estado}"
            assert '"done": true' in cliente.texto, f"un mensaje no llegó a su evento final:\n{cliente.texto[-300:]}"
    finally:
        proveedor.soltar.set()
        for tarea in tareas:
            tarea.cancel()
        await asyncio.gather(*tareas, return_exceptions=True)
        app.dependency_overrides.pop(session_router._get_chat_service, None)
        app.dependency_overrides.pop(require_consent, None)
        await motor_de_la_app.dispose()
        async with fabrica() as db:
            await db.execute(delete(User).where(User.id.in_(usuarios)))
            await db.commit()
