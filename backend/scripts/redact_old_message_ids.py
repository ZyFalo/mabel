"""Redact `message_id` from old safety_events payloads (L2 retention).

Para qué existe
---------------
`safety_events.payload` guarda contexto forense del evento (incluyendo
`message_id` para poder mostrar el turno exacto en el panel admin). El
mensaje en sí (tabla `messages`) puede ser borrado por el estudiante en
cualquier momento, pero el `message_id` referenciado en el payload del
safety_event sigue ahí como huella correlacionable.

Política L2 (ver `docs/DATA_RETENTION_POLICY.md`): después de 30 días,
el `message_id` se redacta del payload. El evento se conserva (cuenta
para métricas de safety) pero deja de ser correlacionable con un
mensaje específico, lo que cumple el principio de minimización del Art.
4 de Ley 1581/2012 sin perder señal estadística.

Qué hace (y qué NO hace)
------------------------
- HACE: UPDATE safety_events SET payload = payload - 'message_id'
        WHERE created_at < NOW() - INTERVAL '30 days'
              AND payload ? 'message_id'.
- NO HACE: borrar el safety_event, borrar el message, tocar otros
  campos del payload (severity, matched_keywords, etc.).

Idempotente: la cláusula `payload ? 'message_id'` evita actualizar
filas ya redactadas, así re-correr el cron es no-op (no costo de I/O
ni filas afectadas).

Las notas de revisión (SEG-09b, desde el 2026-10-17)
----------------------------------------------------
En la misma transacción retira el TEXTO de cada nota de revisión que
cumple 180 días desde su propia fecha (decisión 18 del PO, 2026-10-13),
en sus dos copias:

- `note` de cada entrada de `safety_events.payload.admin_notes`, contando
  desde su `at`. La fecha vive dentro del JSON, y una ilegible tiene que
  dejarse tal cual y contarse, sin tumbar la corrida.
- `notes` de cada fila `review_safety_event` de `audit_logs`, contando
  desde su `created_at`.

Las dos se leen con `SELECT … FOR UPDATE`, solo las vencidas, y se
reescriben en Python con las funciones de `app/core/notas_de_revision.py`,
que definen qué es retirar una nota también para los caminos de borrado de
una cuenta: así «una nota con texto» significa lo mismo en todas partes.
Las fechas de las entradas las filtra el SQL con un cast protegido
(`pg_input_is_valid`, ver `NOTE_CANDIDATES_SQL`), y lo que no sabe leer lo
decide Python. Así cada corrida lee y bloquea solo lo que va a tocar: las
notas que vencieron desde la anterior, y las fechas ilegibles, si las hay.

Conserva la fecha, el estado, el rol y el autor de cada entrada, y deja
la marca `note_purged_at`. No borra entradas: quién revisó y cuándo es
el rastro de la revisión. Una línea de registro por copia. Idempotente:
lo ya retirado no tiene texto y no se vuelve a tocar.

Operación
---------
- Cadencia: diaria, 03:00 UTC, vía Railway cron service (ver
  `railway.cron.toml`).
- Ejecución manual local:
    cd backend && source .venv/bin/activate
    python -m scripts.redact_old_message_ids
  (Usar la forma `-m` y NO `python scripts/redact_old_message_ids.py`:
  esta última no agrega `backend/` a sys.path, así que `from
  app.core.config import settings` falla con ModuleNotFoundError.
  El `-m` lo resuelve gracias a `backend/scripts/__init__.py`.)
- Exit codes: 0 OK, 1 error de conexión/SQL.
- Logs: stdout (Railway los captura), tres líneas con conteo: la de
  `[redact_message_ids]` y las dos de `[redact_review_notes]`, una por
  copia de las notas.

Diseño
------
- Engine propio (no toca el del FastAPI app) → seguro para procesos
  cron que terminan; libera el pool cleanly con `engine.dispose()`.
- `text()` SQL directo (no ORM): la operación es batch, no necesita
  hidratar 50k objetos `SafetyEvent` para luego decir "borrales este
  key". Una sola query lo resuelve.
- Async porque `settings.DATABASE_URL` ya está coercido a
  `postgresql+asyncpg://` por `_coerce_async_pg_url`; usar sync
  requeriría coercer al revés y duplicar lógica.
"""

from __future__ import annotations

import asyncio
import sys
from datetime import UTC, datetime, timedelta

from sqlalchemy import bindparam, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.notas_de_revision import (
    detalle_sin_texto,
    entrada_con_texto,
    entrada_sin_texto,
    sello,
    tiene_texto,
)

# Ventana de retención en días. NO mover sin actualizar a la vez
# `docs/DATA_RETENTION_POLICY.md` y `docs/ADMIN_PANEL.md` (L2).
RETENTION_DAYS = 30

# Plazo del TEXTO de una nota de revisión, contado desde la fecha de la
# propia nota (SEG-09b; decisión 18 del PO, 2026-10-13). NO mover sin
# actualizar a la vez `docs/DATA_RETENTION_POLICY.md` §10,
# `docs/ADMIN_PANEL.md` y el aviso del campo de notas, que lo dice en
# pantalla: `frontend/src/constants/notasDeRevision.ts` lleva el mismo
# número y una prueba de vitest lo compara con este.
NOTE_RETENTION_DAYS = 180

# Operador JSONB `-` con string elimina la clave del objeto. No usar `#-`
# (que toma un path array) porque `message_id` siempre es top-level del
# payload. Si en el futuro se anida (p.ej. payload.context.message_id),
# cambiar a `#-` y revisitar la política.
#
# `make_interval(days => :days)` con bind integer es preferible a
# `(:days || ' days')::interval`: la versión anterior dependía de que
# asyncpg infiriera TEXT del parámetro y de string-concat server-side,
# frágil ante un cambio de tipo o un type coercion de SQLAlchemy. La
# nueva versión usa el constructor canónico de PostgreSQL y un int
# explícito.
REDACT_SQL = text(
    """
    UPDATE safety_events
    SET    payload = payload - 'message_id'
    WHERE  created_at < NOW() - make_interval(days => :days)
      AND  payload ? 'message_id'
    """
)

# Los eventos con alguna entrada de `admin_notes` que todavía tiene texto y
# que ya venció, o cuya fecha el SQL no sabe leer. `FOR UPDATE`: entre la
# lectura y la escritura, nadie añade una nota que este UPDATE borraría al
# reescribir el `payload` entero.
#
# El plazo se filtra AQUÍ, y no en Python (revisión de código del
# 2026-10-17): se leían y se bloqueaban todos los eventos con alguna nota con
# texto, así que el trabajo y los cerrojos crecían con cada nota de los
# últimos seis meses, y un PATCH del revisor sobre cualquiera de esos eventos
# esperaba al commit del cron, que corre a diario y en cada despliegue.
#
# El SQL solo compara las fechas con el formato exacto que escribe
# `update_status` («2026-10-14T15:00:00Z»), y con un cast protegido:
# `pg_input_is_valid` (PostgreSQL 16 o posterior; producción tiene la 18)
# dice si el texto es una fecha antes de convertirlo, y el CASE solo
# convierte entonces. Un día imposible con ese formato («2026-02-30…»)
# tumbaría la consulta entera con un cast a secas. Lo que no sabe leer
# —ilegible, u otro formato ISO— pasa a Python (`ELSE TRUE`), que lo retira,
# lo cuenta o lo deja: el SQL nunca deja fuera una nota que Python habría
# tocado.
NOTE_CANDIDATES_SQL = text(
    """
    SELECT id, payload
    FROM   safety_events
    WHERE  jsonb_typeof(payload->'admin_notes') = 'array'
      AND  EXISTS (
             SELECT 1
             FROM   jsonb_array_elements(payload->'admin_notes') AS entrada
             WHERE  jsonb_typeof(entrada) = 'object'
               AND  (entrada->>'note' IS NOT NULL
                     OR entrada->>'notes' IS NOT NULL)
               AND  CASE
                      WHEN entrada->>'at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$'
                           AND pg_input_is_valid(entrada->>'at', 'timestamptz')
                      THEN CAST(entrada->>'at' AS timestamptz) < :limite
                      ELSE TRUE
                    END
           )
    FOR UPDATE
    """
)

UPDATE_PAYLOAD_SQL = text(
    "UPDATE safety_events SET payload = :payload WHERE id = :id"
).bindparams(bindparam("payload", type_=JSONB))

# La copia de la bitácora, vencida por su `created_at`. Se reescribe en
# Python con las mismas funciones que la del evento, para que «una nota
# con texto» signifique lo mismo en las dos copias; una revisión sin
# nota (`notes` null o en blanco) no se toca.
AUDIT_CANDIDATES_SQL = text(
    """
    SELECT id, detail
    FROM   audit_logs
    WHERE  action = 'review_safety_event'
      AND  created_at < :limite
      AND  detail->>'notes' IS NOT NULL
    FOR UPDATE
    """
)

UPDATE_DETAIL_SQL = text(
    "UPDATE audit_logs SET detail = :detail WHERE id = :id"
).bindparams(bindparam("detail", type_=JSONB))

# Connect timeout corto: si la BD está en restart/maintenance, asyncpg
# por defecto puede colgar ~60s antes de fallar. En un cron que corre
# 1×/día, queremos fallar rápido y visible (Railway logs) en lugar de
# bloquear el container. command_timeout=30s cubre el UPDATE (queries
# >1s aquí son síntoma de un problema mayor, no de carga normal).
_CONNECT_ARGS = {"timeout": 10, "command_timeout": 30}


def _written_at(value: object) -> datetime | None:
    """La fecha de una nota (`at`), o None si no se puede leer."""
    if not isinstance(value, str):
        return None
    try:
        written = datetime.fromisoformat(value)
    except ValueError:
        return None
    # `at` se escribe siempre en UTC, con «Z». Una sin zona se toma por
    # UTC, como en el resto del código.
    return written if written.tzinfo else written.replace(tzinfo=UTC)


async def _redact_review_notes(conn, now: datetime) -> None:
    """Retira el texto de las notas de revisión vencidas, en sus dos copias."""
    limit = now - timedelta(days=NOTE_RETENTION_DAYS)
    stamp = sello(now)

    notes = events = unreadable = 0
    for event_id, payload in (
        await conn.execute(NOTE_CANDIDATES_SQL, {"limite": limit})
    ).all():
        entries = []
        for entry in payload["admin_notes"]:
            if entrada_con_texto(entry):
                written = _written_at(entry.get("at"))
                if written is None:
                    # Se deja como está y se cuenta: una fecha ilegible
                    # no puede parar la retención de todas las demás.
                    unreadable += 1
                elif written < limit:
                    entry = entrada_sin_texto(entry, stamp)
                    notes += 1
            entries.append(entry)
        if entries != payload["admin_notes"]:
            await conn.execute(
                UPDATE_PAYLOAD_SQL,
                {"id": event_id, "payload": {**payload, "admin_notes": entries}},
            )
            events += 1
    print(
        f"[redact_review_notes] removed the text of {notes} review notes "
        f"from {events} safety_events (notes older than "
        f"{NOTE_RETENTION_DAYS} days; {unreadable} with an unreadable date "
        f"left as they were)"
    )

    rows = 0
    for row_id, detail in (
        await conn.execute(AUDIT_CANDIDATES_SQL, {"limite": limit})
    ).all():
        if tiene_texto(detail.get("notes")):
            await conn.execute(
                UPDATE_DETAIL_SQL,
                {"id": row_id, "detail": detalle_sin_texto(detail, stamp)},
            )
            rows += 1
    print(
        f"[redact_review_notes] removed the text of {rows} review notes "
        f"from audit_logs (review_safety_event rows older than "
        f"{NOTE_RETENTION_DAYS} days)"
    )


async def redact_old_message_ids() -> int:
    # IMPORTANTE: no importes modelos ORM (`app.models.*`) en este
    # script. Mantenerlo en `text()` SQL puro evita arrancar el
    # mapper registry de SQLAlchemy (~200ms × N runs) y reduce la
    # superficie de fallo si la BD aún no tiene una tabla referenciada
    # por un mapper (escenario día-0 race).
    engine = create_async_engine(
        settings.DATABASE_URL, future=True, connect_args=_CONNECT_ARGS
    )
    try:
        async with engine.begin() as conn:
            result = await conn.execute(REDACT_SQL, {"days": RETENTION_DAYS})
            affected = result.rowcount or 0
            print(
                f"[redact_message_ids] redacted message_id from {affected} "
                f"safety_events older than {RETENTION_DAYS} days"
            )
            # La misma transacción: se aplican las dos retenciones, o
            # ninguna.
            await _redact_review_notes(conn, datetime.now(UTC))
        return 0
    except Exception as exc:  # noqa: BLE001 — cron debe devolver exit code limpio
        print(f"[redact_message_ids] ERROR: {exc!r}", file=sys.stderr)
        return 1
    finally:
        await engine.dispose()


def main() -> None:
    sys.exit(asyncio.run(redact_old_message_ids()))


if __name__ == "__main__":
    main()
