"""Mide las exportaciones del panel y el listado de usuarios (E-4, cambio `rendimiento`).

Por qué existe
--------------
La auditoría del 2026-09-24 (E-4) midió que las exportaciones de la bitácora, de
los reportes y de la cola de crisis recorrían la tabla con `OFFSET` y un
`COUNT(*)` por página, y que `/admin/users` hacía 3 + 2N consultas por página.
Este guion lo mide, antes y después del arreglo, en vez de suponerlo: el tiempo
y el número de sentencias de cada escenario, y la suma de verificación del CSV
que sale, que tiene que ser la misma antes y después con los mismos datos.

No es una prueba del CI (no tiene PostgreSQL, Q-3). Lo que sí fija el CI, o las
pruebas contra PostgreSQL con `PRUEBAS_POSTGRES_URL`, es el comportamiento:
`tests/test_exportaciones_sin_offset.py` y `tests/postgres/`.

Qué hace
--------
1. Borra y vuelve a crear las tablas de los modelos (`create_all`, los mismos
   índices que declaran) en la base que le digas, y la llena con datos
   deterministas —hasta los identificadores, que salen de `md5`, para que dos
   corridas con los mismos argumentos den los mismos archivos— todos en el pasado
   (de enero a abril de 2026):
   - `--filas` filas en la bitácora (en grupos de 50 con la misma `created_at`,
     como las acciones en bloque), en los eventos de seguridad (en grupos de 10,
     con estados y gravedades repartidos, y alguna gravedad ilegible) y en los
     reportes (cada uno con su mensaje, en grupos de 25);
   - `--usuarios` estudiantes, repartidos en los cuatro estados de
     consentimiento, con y sin conversaciones.
2. Mide el listado de usuarios (páginas de 20 y de 100, sin filtro y con el de
   consentimiento) y las tres exportaciones, llamando a los routers reales con
   una sesión de verdad. Cuenta las sentencias con el evento
   `before_cursor_execute` del motor.
3. Imprime una tabla y, con `--salida`, la guarda en JSON.

Los CSV se piden con «hasta» el 2026-06-30: así la fila `export_data` que cada
exportación escribe (y que es de hoy) no entra en el archivo, y su suma de
verificación no depende de cuándo se corrió.

Seguridad
---------
- Solo contra un PostgreSQL local y una base desechable: la URL sale de
  `PRUEBAS_POSTGRES_URL`, y se niega si el servidor no es local o si el nombre
  de la base no lleva «prueba» o «test». **Borra todas las tablas de esa base.**
- No lee el `.env` ni imprime la URL.

Uso
---
    cd backend
    createdb mabel_medicion_prueba     # o con psql; el guion no la crea
    PRUEBAS_POSTGRES_URL=postgresql+asyncpg://…/mabel_medicion_prueba \\
      DATABASE_URL=postgresql+asyncpg://x:x@localhost:5432/x JWT_SECRET=x \\
      .venv/bin/python -m scripts.medir_exportaciones --filas 10000 50000 --salida /tmp/despues.json

`DATABASE_URL` y `JWT_SECRET` solo hacen falta para que `app.core.config` se
importe; el guion no los usa.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import statistics
import sys
import time
import uuid
from datetime import date
from pathlib import Path
from types import SimpleNamespace

RAIZ_BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ_BACKEND))

from sqlalchemy import event, text  # noqa: E402
from sqlalchemy.engine import make_url  # noqa: E402
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine  # noqa: E402

import app.models  # noqa: E402,F401  (registra todas las tablas en Base.metadata)
from app.core.config import _coerce_async_pg_url, settings  # noqa: E402
from app.models.base import Base  # noqa: E402
from app.models.user import User  # noqa: E402
from app.routers.admin import audit_logs_router, reports_router, safety_events_router  # noqa: E402
from app.services.admin.users_service import AdminUsersService  # noqa: E402

_HOSTS_LOCALES = {"localhost", "127.0.0.1", "::1"}
HASTA = date(2026, 6, 30)
CLAVE_DE_MEDICION = "clave-de-medicion-no-real"


def url_de_medicion() -> str:
    """La URL de la base desechable. Para en seco si no es seguro medir."""
    url = os.environ.get("PRUEBAS_POSTGRES_URL", "")
    if not url:
        raise SystemExit("Falta PRUEBAS_POSTGRES_URL: una base local y desechable (con «prueba» en el nombre).")
    destino = make_url(_coerce_async_pg_url(url))
    if destino.host not in _HOSTS_LOCALES:
        raise SystemExit("La medición solo corre contra un PostgreSQL local.")
    nombre = destino.database or ""
    if "prueba" not in nombre and "test" not in nombre:
        raise SystemExit("PRUEBAS_POSTGRES_URL tiene que apuntar a una base desechable (con «prueba» o «test»).")
    return _coerce_async_pg_url(url)


# ─────────────────────────────────────────────────────────────────────
# Los datos
# ─────────────────────────────────────────────────────────────────────

_SEMBRAR = [
    # Versiones de consentimiento: una archivada y la activa.
    """
    INSERT INTO consent_versions (id, version, title, body, status)
    VALUES (gen_random_uuid(), 'v-vieja', 't', 'b', 'archived'),
           (gen_random_uuid(), 'v-activa', 't', 'b', 'active')
    """,
    # Una cuenta de administrador (el actor de las filas `export_data`) y los estudiantes.
    """
    INSERT INTO users (id, email, hashed_password, role)
    VALUES (md5('admin')::uuid, 'admin@medicion.local', 'x', 'admin')
    """,
    """
    INSERT INTO users (id, email, hashed_password, role, created_at)
    SELECT md5('u' || g)::uuid, 'u' || g || '@academia.umb.edu.co', 'x', 'student',
           timestamptz '2026-01-01 00:00+00' + (g % 500) * interval '1 hour'
    FROM generate_series(1, :usuarios) g
    """,
    # Consentimiento: 0 sin consentimiento, 1 vigente, 2 revocado, 3 de la versión vieja;
    # y cada quinto, además, uno anterior de la vieja (el último manda).
    """
    INSERT INTO consents (id, user_id, scope, accepted_at, revoked_at, consent_version_id)
    SELECT gen_random_uuid(), u.id, 'solo_uso',
           timestamptz '2026-02-01 00:00+00' + (u.n % 90) * interval '1 hour',
           CASE WHEN u.n % 4 = 2 THEN timestamptz '2026-03-01 00:00+00' END,
           CASE WHEN u.n % 4 = 3 THEN (SELECT id FROM consent_versions WHERE version = 'v-vieja')
                ELSE (SELECT id FROM consent_versions WHERE version = 'v-activa') END
    FROM (SELECT id, row_number() OVER (ORDER BY email) AS n FROM users WHERE role = 'student') u
    WHERE u.n % 4 <> 0
    """,
    """
    INSERT INTO consents (id, user_id, scope, accepted_at, consent_version_id)
    SELECT gen_random_uuid(), u.id, 'solo_uso', timestamptz '2026-01-15 00:00+00',
           (SELECT id FROM consent_versions WHERE version = 'v-vieja')
    FROM (SELECT id, row_number() OVER (ORDER BY email) AS n FROM users WHERE role = 'student') u
    WHERE u.n % 4 IN (1, 2) AND u.n % 5 = 0
    """,
    # Conversaciones: dos de cada tres estudiantes, de 1 a 7, todas terminadas.
    """
    INSERT INTO sessions (id, user_id, started_at, ended_at)
    SELECT gen_random_uuid(), u.id, c.inicio, c.inicio + interval '10 minutes'
    FROM (SELECT id, row_number() OVER (ORDER BY email) AS n FROM users WHERE role = 'student') u,
         LATERAL generate_series(1, 1 + u.n % 7) s,
         LATERAL (SELECT timestamptz '2026-02-01 00:00+00' + (u.n % 60) * interval '1 day'
                         + s * interval '1 hour' AS inicio) c
    WHERE u.n % 3 <> 0
    """,
    # Bitácora: grupos de 50 con la misma marca de tiempo.
    """
    INSERT INTO audit_logs (id, actor_id, actor_role, action, target_type, target_id, detail, ip_address, created_at)
    SELECT md5('a' || g)::uuid,
           CASE WHEN g % 7 = 0 THEN NULL ELSE (SELECT id FROM users WHERE email = 'admin@medicion.local') END,
           CASE g % 3 WHEN 0 THEN 'admin' WHEN 1 THEN 'student' ELSE 'system' END,
           'accion-' || (g % 9), 'user', md5('t' || g)::uuid, '{"k": 1}'::jsonb,
           CASE WHEN g % 4 = 0 THEN NULL ELSE '10.0.0.' || (g % 250) END,
           timestamptz '2026-03-01 00:00+00' + (g / 50) * interval '1 minute'
    FROM generate_series(1, :filas) g
    """,
    # Eventos de seguridad: grupos de 10, estados y gravedades repartidos, alguna ilegible.
    """
    INSERT INTO safety_events (id, user_id, event_type, payload, status, created_at)
    SELECT md5('e' || g)::uuid, NULL,
           CASE g % 3 WHEN 0 THEN 'risk_detected' WHEN 1 THEN 'sos_opened' ELSE 'user_report' END,
           CASE WHEN g % 11 = 0 THEN '{"severity": "no es un numero"}'::jsonb
                WHEN g % 13 = 0 THEN NULL
                ELSE jsonb_build_object('severity', 1 + g % 5) END,
           CASE g % 3 WHEN 0 THEN 'active' WHEN 1 THEN 'reviewed' ELSE 'resolved' END,
           timestamptz '2026-03-01 00:00+00' + (g / 10) * interval '1 minute'
    FROM generate_series(1, :filas) g
    """,
    # Reportes: cada uno con su mensaje, en grupos de 25.
    """
    CREATE TEMP TABLE _mensajes AS
    SELECT g, md5('m' || g)::uuid AS id FROM generate_series(1, :filas) g
    """,
    """
    INSERT INTO messages (id, session_id, role, content, created_at)
    SELECT m.id, s.id, 'assistant', 'x', timestamptz '2026-03-01 00:00+00'
    FROM _mensajes m
    JOIN (SELECT id, row_number() OVER (ORDER BY id) AS n FROM sessions) s
      ON s.n = 1 + (m.g % (SELECT count(*) FROM sessions))
    """,
    """
    INSERT INTO message_reports (id, message_id, reporter_id, reason, status, severity, created_at, updated_at)
    SELECT md5('r' || m.g)::uuid, m.id, u.id,
           (ARRAY['hallucination','harmful','privacy','low_empathy','other'])[1 + m.g % 5],
           (ARRAY['open','triaged','resolved','dismissed'])[1 + m.g % 4],
           CASE WHEN m.g % 6 = 0 THEN NULL ELSE 1 + m.g % 5 END,
           timestamptz '2026-03-01 00:00+00' + (m.g / 25) * interval '1 minute',
           timestamptz '2026-04-01 00:00+00'
    FROM _mensajes m
    JOIN (SELECT id, row_number() OVER (ORDER BY email) AS n FROM users WHERE role = 'student') u
      ON u.n = 1 + (m.g % :usuarios)
    """,
    "DROP TABLE _mensajes",
]


async def preparar(motor, filas: int, usuarios: int) -> None:
    async with motor.begin() as conexion:
        await conexion.run_sync(Base.metadata.drop_all)
        await conexion.run_sync(Base.metadata.create_all)
    async with motor.begin() as conexion:
        for sentencia in _SEMBRAR:
            # Son enteros que escribe quien lanza el guion: no hay nada que escapar.
            await conexion.execute(text(sentencia.replace(":filas", str(filas)).replace(":usuarios", str(usuarios))))
    async with motor.connect() as conexion:
        conexion = await conexion.execution_options(isolation_level="AUTOCOMMIT")
        await conexion.execute(text("VACUUM ANALYZE"))


# ─────────────────────────────────────────────────────────────────────
# Las mediciones
# ─────────────────────────────────────────────────────────────────────


class Cuenta:
    """Cuenta las sentencias que el motor ejecuta mientras está activa."""

    def __init__(self, motor) -> None:
        self.sentencias: list[str] = []
        self._motor = motor.sync_engine
        event.listen(self._motor, "before_cursor_execute", self._anotar)

    def _anotar(self, conexion, cursor, sentencia, parametros, contexto, many) -> None:
        self.sentencias.append(sentencia.lstrip().split(None, 1)[0].upper())

    def reiniciar(self) -> None:
        self.sentencias = []

    @property
    def consultas(self) -> int:
        return sum(1 for s in self.sentencias if s == "SELECT")

    def cerrar(self) -> None:
        event.remove(self._motor, "before_cursor_execute", self._anotar)


def _peticion() -> SimpleNamespace:
    return SimpleNamespace(client=None)


async def _bytes_del_csv(respuesta) -> bytes:
    return "".join([trozo async for trozo in respuesta.body_iterator]).encode("utf-8")


async def _exportar(nombre: str, sesion: AsyncSession, admin: User):
    if nombre == "bitacora":
        return await audit_logs_router.export_admin_logs_csv(
            request=_peticion(),
            actor_id=None,
            actor_role=None,
            action=None,
            from_=None,
            to=HASTA,
            current_user=admin,
            db=sesion,
        )
    if nombre == "reportes":
        return await reports_router.export_reports_csv(
            request=_peticion(),
            reason=None,
            severity=None,
            status_filter=None,
            from_=None,
            to=HASTA,
            current_user=admin,
            db=sesion,
        )
    return await safety_events_router.export_safety_events_csv(
        request=_peticion(),
        event_type=None,
        severity=None,
        status_filter=None,
        from_=None,
        to=HASTA,
        current_user=admin,
        db=sesion,
    )


async def medir_exportacion(fabrica, cuenta: Cuenta, nombre: str, repeticiones: int) -> dict:
    tiempos, sentencias, consultas, suma, filas = [], 0, 0, "", 0
    for _ in range(repeticiones):
        async with fabrica() as sesion:
            admin = await sesion.get(User, await _id_admin(sesion))
            cuenta.reiniciar()
            inicio = time.perf_counter()
            respuesta = await _exportar(nombre, sesion, admin)
            contenido = await _bytes_del_csv(respuesta)
            tiempos.append(time.perf_counter() - inicio)
            sentencias, consultas = len(cuenta.sentencias), cuenta.consultas
            suma = hashlib.sha256(contenido).hexdigest()
            filas = contenido.count(b"\r\n") - 1
    return {
        "escenario": f"exportar/{nombre}",
        "segundos": round(statistics.median(tiempos), 3),
        "consultas": consultas,
        "sentencias": sentencias,
        "filas": filas,
        "sha256": suma,
    }


async def _id_admin(sesion: AsyncSession) -> uuid.UUID:
    return (await sesion.execute(text("select id from users where email = 'admin@medicion.local'"))).scalar_one()


async def medir_listado(fabrica, cuenta: Cuenta, tamano: int, con_filtro: bool, repeticiones: int) -> dict:
    tiempos, sentencias, consultas, items, total = [], 0, 0, 0, 0
    for _ in range(repeticiones):
        async with fabrica() as sesion:
            cuenta.reiniciar()
            inicio = time.perf_counter()
            lista, total = await AdminUsersService(sesion).list_users(
                consent_status="ok" if con_filtro else None, page=1, page_size=tamano
            )
            tiempos.append(time.perf_counter() - inicio)
            sentencias, consultas, items = len(cuenta.sentencias), cuenta.consultas, len(lista)
    return {
        "escenario": f"usuarios/pagina-{tamano}/{'con' if con_filtro else 'sin'}-filtro",
        "segundos": round(statistics.median(tiempos), 3),
        "consultas": consultas,
        "sentencias": sentencias,
        "filas": items,
        "total": total,
    }


async def medir(filas: int, usuarios: int, repeticiones: int) -> list[dict]:
    motor = create_async_engine(url_de_medicion())
    # Como `app/core/database.py`: lo leído sigue valiendo tras el `commit()`.
    fabrica = async_sessionmaker(motor, expire_on_commit=False)
    settings.EXPORT_PSEUDONYM_KEY = CLAVE_DE_MEDICION
    try:
        await preparar(motor, filas, usuarios)
        cuenta = Cuenta(motor)
        resultados = []
        for tamano in (20, 100):
            for con_filtro in (False, True):
                resultados.append(await medir_listado(fabrica, cuenta, tamano, con_filtro, repeticiones))
        for nombre in ("bitacora", "reportes", "cola"):
            resultados.append(await medir_exportacion(fabrica, cuenta, nombre, repeticiones))
        cuenta.cerrar()
        return resultados
    finally:
        await motor.dispose()


def imprimir(filas: int, usuarios: int, resultados: list[dict]) -> None:
    print(f"\n{filas} filas por tabla, {usuarios} estudiantes")
    print(f"{'escenario':<36}{'segundos':>10}{'SELECT':>9}{'sentencias':>12}{'filas':>9}  sha256")
    for r in resultados:
        suma = r.get("sha256", "")[:12]
        columnas = f"{r['segundos']:>10.3f}{r['consultas']:>9}{r['sentencias']:>12}{r['filas']:>9}"
        print(f"{r['escenario']:<36}{columnas}  {suma}")


def main() -> None:
    analizador = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    analizador.add_argument(
        "--filas", type=int, nargs="+", default=[10000], help="filas por tabla; una pasada por cada valor"
    )
    analizador.add_argument("--usuarios", type=int, default=1000)
    analizador.add_argument("--repeticiones", type=int, default=3, help="se informa la mediana")
    analizador.add_argument("--salida", type=Path, help="guarda los resultados en JSON")
    argumentos = analizador.parse_args()

    todo = {}
    for filas in argumentos.filas:
        resultados = asyncio.run(medir(filas, argumentos.usuarios, argumentos.repeticiones))
        imprimir(filas, argumentos.usuarios, resultados)
        todo[str(filas)] = resultados
    if argumentos.salida:
        argumentos.salida.write_text(json.dumps(todo, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
