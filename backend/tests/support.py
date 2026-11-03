"""Dobles en memoria del acceso a datos, compartidos por las baterías de
privacidad y roles.

Por qué viven aquí y no en `conftest.py`: `conftest.py` es el harness del
servicio de guardrails —fixtures de pytest atadas a `GuardrailsService`—
y esto es otra cosa: clases planas que cada test instancia a mano para
sustituir a `AsyncSession`. Mezclarlas escondería que son dos dobles con
contratos distintos.

Decisión de diseño heredada de `conftest.py`: **sin base de datos**. Los
servicios de administración que se prueban aquí (`AdminUsersService`)
hablan con `AsyncSession` a través de una superficie pequeña y estable:

    execute(stmt) -> Result   # siempre `select(User).where(User.id ...)`
    add(obj)                  # filas de audit_logs
    flush() / commit() / rollback()
    refresh(obj)
    delete(obj)

`FakeAsyncSession` replica esa superficie y, además, **guarda el rastro**:
qué se añadió, qué se borró y cuántos commits hubo. Eso es lo que permite
afirmar la regla que de verdad importa —«una cuenta de personal no se
toca»— comprobando no solo la excepción sino que el objeto siguió intacto
y que no se escribió ninguna fila de auditoría.

Aviso de contrato: si `AdminUsersService` empieza a emitir consultas de
otra forma (un `select` con JOIN, un `update()` masivo), este doble deja de
representar a la sesión real y los tests mienten. El filtro por ids que
implementa `execute` cubre exactamente las dos formas que hoy usa el
servicio: `User.id == x` y `User.id.in_([...])`.

Las consultas sobre `audit_logs` son otra cosa (2026-09-22): desde que los
dos caminos de borrado limpian la bitácora (`audit_service.anonimizar_bitacora`),
este doble sirve también esas filas —las de `bitacora` y las añadidas en la
sesión— y EVALÚA el WHERE real contra cada una con `cumple_el_where`. Si el
WHERE usa algo que el evaluador no conoce, falla con `NotImplementedError` en
vez de mentir. Y `delete` de un `User` emula el `ON DELETE SET NULL` de
`audit_logs.actor_id`, para que una limpieza escrita después del DELETE no
encuentre nada, igual que en Postgres.

Lo mismo, desde el 2026-10-17, con `sessions` y `safety_events` (cambio
`sesion-y-cabeceras`): el evento del panel de ayuda busca la conversación de
quien lo envía, y los dos caminos de borrado retiran las notas clínicas de los
eventos de la cuenta. Se sirven con `cumple_el_where`, que para eso sabe
también `IS NULL`, `!=` e `IN`. Y borrar un `User` pone a NULL el `user_id` de
sus eventos, como el `ON DELETE SET NULL` de `safety_events.user_id`. Y con
`message_reports` (`reportes`), para revisar un reporte desde el panel
(`test_mutaciones_del_panel_dejan_rastro.py`).

Y desde el 2026-10-18 (tercera revisión de código), `consents` y
`consent_versions`, con el `ORDER BY` y el `LIMIT` de la consulta además del
WHERE (`_ordenar`): «el último consentimiento» se elige ordenando, y la puerta
del estudiante (`require_consent`) decide con él. Solo ordena por columnas; dos
filas que empatan en todas las claves salen en el orden en que el doble las
tiene, porque la base no promete ninguno, y por eso las pruebas de un empate
prueban los dos órdenes de inserción. Una consulta de una sola columna
(`select(Consent.scope)`) devuelve esa columna.

Estas emulaciones (la cascada y los dos `SET NULL`) son una afirmación sobre
PostgreSQL que ningún doble puede comprobar, y las vigila
`tests/postgres/test_restricciones_en_postgres.py::test_borrar_un_estudiante_hace_lo_que_emulan_los_dobles`:
borra un estudiante de verdad y mira qué se va y qué queda. Si esa prueba falla,
estos dobles dejaron de representar a la base (cambio `ci-completo`, Q-3).

Desde el 2026-09-26 (R2-5) sabe además si tiene una **transacción abierta**,
que en la sesión real es una conexión del pool retenida hasta el siguiente
`commit()` o `rollback()`. La abren las lecturas y las escrituras (`execute`,
`flush` y `refresh`, que en la real es un SELECT) y la cierran `commit()` y
`rollback()`. Con eso se comprueba que el chat no retiene una conexión mientras
el modelo genera (`tests/test_conexion_libre_durante_el_modelo.py`).

Nota sobre el entorno: importar `app.models.*` arrastra `app.core.config`,
que exige `DATABASE_URL`. Es el mismo `.env` de la raíz que ya necesitan
`uvicorn` y `alembic`; no se abre ninguna conexión —SQLAlchemy crea el
engine de forma perezosa— y ninguna prueba toca Postgres.
"""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from types import SimpleNamespace
from typing import Any

from sqlalchemy import Table
from sqlalchemy.sql import operators
from sqlalchemy.sql.dml import Update
from sqlalchemy.sql.elements import BinaryExpression, BindParameter, BooleanClauseList, Grouping, Null, UnaryExpression

from app.models.audit_log import AuditLog
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.models.message_report import MessageReport
from app.models.password_reset_token import PasswordResetToken
from app.models.safety_event import SafetyEvent
from app.models.session import Session
from app.models.user import User


def make_user(
    role: str = "student",
    *,
    user_id: uuid.UUID | None = None,
    email: str | None = None,
    display_name: str | None = "Persona de prueba",
    disabled_at: datetime | None = None,
    deleted_at: datetime | None = None,
    disabled_reason: str | None = None,
    cohort: str | None = None,
    token_version: int = 0,
) -> User:
    """Construir un `User` real (el modelo ORM) sin sesión ni base de datos.

    Se usa el modelo de verdad y no un stub propio a propósito: si alguien
    renombra `users.role` o `users.disabled_at`, estos tests tienen que
    romperse, que es justo lo que un stub paralelo impediría.

    Los `server_default` de la tabla no se aplican fuera de un INSERT, así
    que todo lo que el servicio lee se pasa explícito. `deleted_at` se
    añadió el 2026-09-19 por eso mismo: `AuthService.forgot_password` lo
    lee para tratar una cuenta eliminada como inexistente, y sin él esa
    rama no se podía ejercitar. `display_name` admite `None` porque la
    columna es nullable y un correo que salude «Hola, None» es un defecto
    que hay que poder reproducir. `token_version` (migración 015) por la
    misma razón: sin él valdría `None`, y el middleware rechazaría todo token.
    """
    uid = user_id or uuid.uuid4()
    return User(
        id=uid,
        email=email or f"{uid.hex[:8]}@academia.umb.edu.co",
        hashed_password="$2b$12$no-es-un-hash-real",
        display_name=display_name,
        role=role,
        disabled_at=disabled_at,
        deleted_at=deleted_at,
        disabled_reason=disabled_reason,
        cohort=cohort,
        token_version=token_version,
    )


def peticion(host: str = "100.64.0.7") -> SimpleNamespace:
    """Lo que las rutas leen de `Request`: la IP del cliente y las cabeceras.

    Una sola definición para todas las baterías. Estaba copiada cuatro veces
    y las copias ya divergían (una con `headers`, las otras sin él): el día
    que una ruta lea `request.headers`, unas baterías fallarían con
    `AttributeError` y otras no. La IP por defecto es de la red del proxy
    (100.64.0.0/10), que es lo único que ve el backend en producción.
    """
    return SimpleNamespace(client=SimpleNamespace(host=host), headers={})


def _bound_uuids(stmt: Any) -> list[uuid.UUID]:
    """Sacar los UUID que el `select` lleva atados.

    `select(User).where(User.id == x)` compila con `{'id_1': UUID(...)}` y
    `select(User).where(User.id.in_([a, b]))` con `{'id_1': [UUID, UUID]}`.
    Leer los parámetros compilados evita tener que interpretar el árbol de
    la cláusula WHERE y funciona igual para las dos formas.
    """
    found: list[uuid.UUID] = []
    for value in stmt.compile().params.values():
        if isinstance(value, uuid.UUID):
            found.append(value)
        elif isinstance(value, list | tuple):
            found.extend(v for v in value if isinstance(v, uuid.UUID))
    return found


def _bound_emails(stmt: Any) -> set[str]:
    """Correos que el `select` lleva atados, en minúsculas.

    Compañera de `_bound_uuids`. Se reconoce un correo por la arroba: es
    burdo, pero este doble solo sirve a consultas sobre `users` y evita
    tener que interpretar el árbol del WHERE.
    """
    encontrados: set[str] = set()
    for value in stmt.compile().params.values():
        if isinstance(value, str) and "@" in value:
            encontrados.add(value.lower())
    return encontrados


def _valor_en_la_fila(expr: Any, fila: Any) -> Any:
    """El valor de un lado de una comparación, para esta fila."""
    if isinstance(expr, BindParameter):
        return expr.value
    if isinstance(expr, Null):
        return None
    if isinstance(expr, BinaryExpression) and getattr(expr.operator, "opstring", None) == "->>":
        contenido = _valor_en_la_fila(expr.left, fila)
        valor = contenido.get(_valor_en_la_fila(expr.right, fila)) if isinstance(contenido, dict) else None
        return None if valor is None else str(valor)  # `->>` devuelve texto
    if isinstance(getattr(expr, "table", None), type(AuditLog.__table__)):
        return getattr(fila, expr.key)
    raise NotImplementedError(f"el doble no sabe evaluar {type(expr).__name__}: actualízalo")


def cumple_el_where(expr: Any, fila: Any) -> bool:
    """¿Cumple esta fila el WHERE? Resuelve `=`, `!=`, `IN`, `IS [NOT] NULL`, `AND`, `OR` y el `->>` de JSONB.

    Con la semántica de SQL: `NULL = x`, `NULL != x` y `NULL IN (…)` no son
    verdaderos. Hasta el 2026-09-22 el doble de la bitácora adivinaba el WHERE
    por sus parámetros, y eso dejaba pasar un criterio aflojado —«cualquier
    fila cuyo destino sea la cuenta»— que borraría la IP de los administradores.
    """
    if expr is None:
        return True
    if isinstance(expr, Grouping):
        return cumple_el_where(expr.element, fila)
    if isinstance(expr, BooleanClauseList) and expr.operator in (operators.or_, operators.and_):
        resultados = [cumple_el_where(c, fila) for c in expr.clauses]
        return any(resultados) if expr.operator is operators.or_ else all(resultados)
    if isinstance(expr, BinaryExpression) and expr.operator in (operators.is_, operators.is_not):
        if not isinstance(expr.right, Null):
            raise NotImplementedError("el doble solo sabe evaluar `IS [NOT] NULL`: actualízalo")
        es_nulo = _valor_en_la_fila(expr.left, fila) is None
        return es_nulo if expr.operator is operators.is_ else not es_nulo
    if isinstance(expr, BinaryExpression) and expr.operator in (operators.eq, operators.ne):
        izquierda, derecha = _valor_en_la_fila(expr.left, fila), _valor_en_la_fila(expr.right, fila)
        if izquierda is None or derecha is None:
            return False
        return izquierda == derecha if expr.operator is operators.eq else izquierda != derecha
    if isinstance(expr, BinaryExpression) and expr.operator is operators.in_op:
        izquierda = _valor_en_la_fila(expr.left, fila)
        return izquierda is not None and izquierda in _valor_en_la_fila(expr.right, fila)
    raise NotImplementedError(f"el doble no sabe evaluar {type(expr).__name__}: actualízalo")


def _valor_nuevo(expr: Any, fila: Any) -> Any:
    """Lo que un `SET` deja en la fila: un valor, o la columna más algo (`token_version + 1`)."""
    if isinstance(expr, BindParameter):
        return expr.value
    if isinstance(expr, BinaryExpression) and expr.operator is operators.add:
        return _valor_en_la_fila(expr.left, fila) + _valor_en_la_fila(expr.right, fila)
    raise NotImplementedError(f"el doble no sabe aplicar un SET con {type(expr).__name__}: actualízalo")


def _entidad(stmt: Any) -> Any:
    """La entidad de un `select`, o `None` si la sentencia no la declara."""
    descripciones = getattr(stmt, "column_descriptions", None)
    return descripciones[0]["entity"] if descripciones else None


def _ordenar(stmt: Any, filas: list[Any]) -> list[Any]:
    """Las filas en el orden del `ORDER BY`, como las ordenaría PostgreSQL.

    Solo sabe ordenar por columnas, ascendente o descendente, con los NULL al final
    en ascendente y al principio en descendente; con otra cosa falla en vez de
    mentir. Dos filas que empatan en todas las claves quedan en el orden en que el
    doble las tiene (la ordenación es estable): la base no promete ninguno.
    """
    for clausula in reversed(stmt._order_by_clauses):
        descendente = False
        if isinstance(clausula, UnaryExpression):
            if clausula.modifier not in (operators.desc_op, operators.asc_op):
                raise NotImplementedError(f"el doble no sabe ordenar por {clausula}: actualízalo")
            descendente = clausula.modifier is operators.desc_op
            clausula = clausula.element
        if not isinstance(getattr(clausula, "table", None), Table):
            raise NotImplementedError(f"el doble solo ordena por columnas, no por {clausula}: actualízalo")
        filas = sorted(
            filas,
            key=lambda fila, clave=clausula.key: (getattr(fila, clave) is None, getattr(fila, clave)),
            reverse=descendente,
        )
    return filas


def _limitar(stmt: Any, filas: list[Any]) -> list[Any]:
    """Las filas que deja pasar el `LIMIT` de la sentencia."""
    return filas if stmt._limit is None else filas[: stmt._limit]


def _proyectar(stmt: Any, filas: list[Any]) -> list[Any]:
    """Lo que devuelve el `select`: la fila entera, o la columna que pide si pide solo una."""
    descripciones = stmt.column_descriptions
    if len(descripciones) == 1 and descripciones[0]["expr"] is descripciones[0]["entity"]:
        return filas
    if len(descripciones) == 1:
        return [getattr(fila, descripciones[0]["name"]) for fila in filas]
    raise NotImplementedError("el doble solo devuelve la fila entera o una columna: actualízalo")


class FakeResult:
    """Doble de `Result` con lo justo que consume el servicio."""

    def __init__(self, rows: list[Any]) -> None:
        self._rows = list(rows)

    def scalar_one_or_none(self) -> Any:
        if not self._rows:
            return None
        if len(self._rows) > 1:
            # La sesión real levantaría `MultipleResultsFound`. Que aquí
            # salte un fallo ruidoso es mejor que devolver el primero y
            # dejar pasar un test sobre una premisa falsa.
            raise AssertionError(f"scalar_one_or_none() con {len(self._rows)} filas")
        return self._rows[0]

    def scalars(self) -> FakeResult:
        return self

    def first(self) -> Any:
        """La primera fila, o `None`: a diferencia de `scalar_one_or_none()`, admite varias."""
        return self._rows[0] if self._rows else None

    def all(self) -> list[Any]:
        return list(self._rows)


class FakeAsyncSession:
    """Doble de `AsyncSession` que además registra el rastro de escritura.

    `users` son las filas que «existen» en la tabla. Un id que no esté aquí
    se comporta como inexistente, que es como se prueban los caminos
    `USER_NOT_FOUND` y `not_found`.

    Desde el 2026-10-17 (SEG-07, versión de sesión) también sirve los enlaces
    de recuperación (`enlaces`, más los que se añadan en la sesión) y APLICA
    los `UPDATE` de `users` y de `password_reset_tokens`: evalúa su WHERE
    contra cada fila, escribe sus `SET` —un valor, o la columna más algo,
    como `token_version + 1`— y devuelve su `RETURNING`. Es lo que deja
    probar `UserRepository.update_password` de verdad sin base: si el
    `UPDATE` deja de subir la versión, el token viejo sigue pasando el
    middleware y la prueba lo ve. Los `UPDATE` de otras tablas siguen por el
    camino de antes.
    """

    def __init__(
        self,
        users: list[User] | None = None,
        bitacora: list[AuditLog] | None = None,
        enlaces: list[PasswordResetToken] | None = None,
        *,
        eventos: list[SafetyEvent] | None = None,
        sesiones: list[Session] | None = None,
        consentimientos: list[Consent] | None = None,
        versiones: list[ConsentVersion] | None = None,
        reportes: list[MessageReport] | None = None,
    ) -> None:
        self.users: dict[uuid.UUID, User] = {u.id: u for u in (users or [])}
        # Filas de `audit_logs` que «ya existían» antes de la prueba.
        self.bitacora: list[AuditLog] = list(bitacora or [])
        # Filas de `password_reset_tokens` que «ya existían».
        self.enlaces: list[PasswordResetToken] = list(enlaces or [])
        # Y de `safety_events`, `sessions` y `message_reports`, servidas igual que la bitácora.
        self.eventos: list[SafetyEvent] = list(eventos or [])
        self.sesiones: list[Session] = list(sesiones or [])
        # Y de `consents` y `consent_versions`, en el orden en que se dan: es el que
        # tienen dos filas empatadas en el `ORDER BY` (`_ordenar`).
        self.consentimientos: list[Consent] = list(consentimientos or [])
        self.versiones: list[ConsentVersion] = list(versiones or [])
        self.reportes: list[MessageReport] = list(reportes or [])
        self.added: list[Any] = []
        self.deleted: list[Any] = []
        self.statements: list[Any] = []
        self.commit_count = 0
        self.flush_count = 0
        self.transaccion_abierta = False

    async def execute(self, stmt: Any) -> FakeResult:
        self.statements.append(stmt)
        self.transaccion_abierta = True
        # Por el nombre: el `update(User)` del ORM lleva una copia anotada de la
        # tabla, no el mismo objeto que `User.__table__`.
        if isinstance(stmt, Update) and stmt.table.name in (User.__tablename__, PasswordResetToken.__tablename__):
            return self._actualizar(stmt)
        entidad = _entidad(stmt)
        if entidad is AuditLog:
            # Las que ya había y las añadidas en esta sesión: la real hace
            # autoflush antes de consultar, así que también las ve.
            filas = self.bitacora + self.audit_rows
            return FakeResult([f for f in filas if cumple_el_where(stmt.whereclause, f)])
        if entidad is PasswordResetToken:
            return FakeResult([f for f in self.todos_los_enlaces if cumple_el_where(stmt.whereclause, f)])
        if entidad is SafetyEvent:
            filas = self.eventos + [obj for obj in self.added if isinstance(obj, SafetyEvent)]
            # Proyecta como la base: `select(SafetyEvent.payload)` (la segunda capa,
            # decisión 83) devuelve el `payload`, no la fila.
            return FakeResult(_proyectar(stmt, [f for f in filas if cumple_el_where(stmt.whereclause, f)]))
        if entidad is Session:
            return FakeResult([f for f in self.sesiones if cumple_el_where(stmt.whereclause, f)])
        if entidad in (Consent, ConsentVersion):
            if stmt._distinct:
                # El `DISTINCT ON` del panel: el doble no lo emula, y sin él devolvería
                # todas las filas en vez de una por persona.
                raise NotImplementedError("el doble no sabe aplicar DISTINCT: actualízalo")
            filas = self.consentimientos if entidad is Consent else self.versiones
            filas = [f for f in filas if cumple_el_where(stmt.whereclause, f)]
            return FakeResult(_proyectar(stmt, _limitar(stmt, _ordenar(stmt, filas))))
        if entidad is MessageReport:
            return FakeResult([f for f in self.reportes if cumple_el_where(stmt.whereclause, f)])
        wanted = _bound_uuids(stmt)
        correos = _bound_emails(stmt)

        # El CORREO manda cuando está presente, y el orden importa. La
        # consulta de duplicados de `change_user_email` es
        # `where(func.lower(User.email) == x, User.id != user_id)` y compila
        # con DOS parámetros: el correo y el UUID del `!=`. Mirando primero
        # los UUID, este doble entraba por la rama de ids y devolvía al
        # propio usuario, que el servicio leía como «ese correo ya lo tiene
        # otro»: cinco pruebas rojas por un defecto del instrumento, no del
        # código. El UUID de esa consulta sirve para EXCLUIR, no para
        # seleccionar, así que aquí se usa como filtro negativo.
        if correos:
            filas = [u for u in self.users.values() if (u.email or "").lower() in correos]
            if wanted:
                filas = [u for u in filas if u.id not in set(wanted)]
            return FakeResult(filas)

        if wanted:
            return FakeResult([self.users[uid] for uid in wanted if uid in self.users])

        # Sin nada atado se devuelve la tabla entera, que es lo que esperan
        # los listados. Ojo: es también la rama que hace que una consulta
        # filtrada por algo que este doble no sepa leer parezca devolver
        # todo. Si añades una consulta nueva, comprueba que cae donde crees.
        return FakeResult(list(self.users.values()))

    def _actualizar(self, stmt: Update) -> FakeResult:
        """Aplica un `UPDATE` a las filas que cumplen su WHERE, como la base.

        Cada `SET` se calcula con los valores de antes de la sentencia, que es
        la semántica de SQL. Solo admite un `RETURNING` de una columna, que es
        lo que se usa hoy.
        """
        filas = list(self.users.values()) if stmt.table.name == User.__tablename__ else self.todos_los_enlaces
        tocadas = [f for f in filas if cumple_el_where(stmt.whereclause, f)]
        for fila in tocadas:
            nuevos = {
                columna if isinstance(columna, str) else columna.key: _valor_nuevo(expr, fila)
                for columna, expr in stmt._values.items()
            }
            for clave, valor in nuevos.items():
                setattr(fila, clave, valor)
        devueltas = stmt._returning
        if not devueltas:
            return FakeResult([])
        if len(devueltas) != 1:
            raise NotImplementedError("el doble solo devuelve un RETURNING de una columna: actualízalo")
        return FakeResult([getattr(f, devueltas[0].key) for f in tocadas])

    def add(self, obj: Any) -> None:
        self.added.append(obj)

    async def flush(self) -> None:
        self.flush_count += 1
        self.transaccion_abierta = True

    async def commit(self) -> None:
        self.commit_count += 1
        self.transaccion_abierta = False

    async def rollback(self) -> None:
        self.transaccion_abierta = False

    async def refresh(self, obj: Any) -> None:
        # La sesión real relee la fila; aquí el objeto ya es el que el test
        # tiene en la mano, así que no hay nada que recargar. Pero releer es un
        # SELECT: abre la transacción igual que `execute`.
        self.transaccion_abierta = True
        return None

    async def delete(self, obj: Any) -> None:
        self.deleted.append(obj)
        # `audit_logs.actor_id` es ON DELETE SET NULL. Sin emularlo, una
        # limpieza escrita DESPUÉS del DELETE pasaría aquí y en producción no
        # encontraría ni una fila que limpiar.
        if isinstance(obj, User):
            for fila in self.bitacora + self.audit_rows:
                if fila.actor_id == obj.id:
                    fila.actor_id = None
            # Y `safety_events.user_id`, también ON DELETE SET NULL (D-14): lo
            # que tenga que leer los eventos de la cuenta va antes del DELETE.
            for evento in self.eventos:
                if evento.user_id == obj.id:
                    evento.user_id = None

    # ----- ayudas para afirmar sobre el rastro ---------------------------

    @property
    def audit_rows(self) -> list[AuditLog]:
        return [obj for obj in self.added if isinstance(obj, AuditLog)]

    @property
    def todos_los_enlaces(self) -> list[PasswordResetToken]:
        """Los enlaces que ya había y los añadidos en la sesión, como los vería la base."""
        return self.enlaces + [obj for obj in self.added if isinstance(obj, PasswordResetToken)]

    @property
    def audit_actions(self) -> list[str]:
        return [row.action for row in self.audit_rows]

    @property
    def deleted_ids(self) -> list[uuid.UUID]:
        return [obj.id for obj in self.deleted]


class CapturingSession:
    """Sesión que solo captura el `select` y devuelve filas preparadas.

    Para `ResearchEligibilityRepository.eligible_user_ids`, que no lee objetos ORM sino
    tuplas: `result.all()` devuelve `[(uuid,), ...]`. Guardar la sentencia
    permite compilarla y afirmar sobre el SQL que de verdad se emite.
    """

    def __init__(self, rows: list[tuple] | None = None) -> None:
        self.rows = list(rows or [])
        self.statement: Any = None

    async def execute(self, stmt: Any) -> FakeResult:
        self.statement = stmt
        return FakeResult(self.rows)


# ----- streams de eventos (SSE) ----------------------------------------------


def evento_del_chat(evento: Any) -> dict:
    """Un evento del servicio del chat como lo lee el cliente: el JSON que el router pone tras `data: `.

    Desde A-1 (`contratos-en-las-fronteras`), `ChatService.send_message` emite modelos
    (`schemas/chat.py`) y solo el router los serializa (`serializar_evento`). Las pruebas
    que recorren el generador del servicio los leen por aquí, con el mismo serializador.
    """
    from app.routers.session_router import serializar_evento

    return json.loads(serializar_evento(evento))


async def eventos_del_chat(generador: Any) -> list[dict]:
    """Todos los eventos de un generador del servicio del chat, en orden (`evento_del_chat`)."""
    return [evento_del_chat(evento) async for evento in generador]


def eventos_del_flujo(cuerpo: str) -> list[dict]:
    """Los objetos JSON de las líneas `data:` de un stream de eventos, en orden.

    Los latidos (`: keepalive`) se descartan, igual que los descarta el cliente.
    """
    return [json.loads(linea[len("data: ") :]) for linea in cuerpo.splitlines() if linea.startswith("data: ")]


def evento_del_saludo(cuerpo: str) -> dict:
    """El único evento del stream del saludo: un `GreetingResponse` (`{"greeting": …}`), o el fallo si no llegó.

    Desde el cambio `saludo-con-latido`, `POST /sessions/{id}/greeting` responde
    un stream con latidos y un solo evento; si el saludo no llega, ese evento es
    `{"error": …}` (`FalloDelSaludo`, tercera y cuarta revisión). Dos eventos, o ninguno,
    son un defecto del contrato, no algo que esta función deba tapar.
    """
    eventos = eventos_del_flujo(cuerpo)
    assert len(eventos) == 1, f"el stream del saludo tiene que traer un solo evento y trajo {len(eventos)}: {cuerpo!r}"
    return eventos[0]


async def leer_flujo(respuesta: Any) -> str:
    """El cuerpo entero del `StreamingResponse` que devuelve la función de una ruta.

    Para las pruebas que llaman a la función del router sin pasar por HTTP:
    recorrer el cuerpo es lo que hace correr el stream, como lo haría Starlette.
    """
    partes: list[str] = []
    async for trozo in respuesta.body_iterator:
        partes.append(trozo if isinstance(trozo, str) else bytes(trozo).decode())
    return "".join(partes)
