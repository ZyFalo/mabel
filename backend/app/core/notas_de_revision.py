"""Qué es retirar el texto de una nota de revisión (SEG-09b, 2026-10-17), en un solo sitio.

Cada nota con que se revisa un evento de seguridad vive en dos copias:

- la entrada de `safety_events.payload.admin_notes`, `{at, status, note,
  by_role, by_id}`, que escribe `SafetyEventRepository.update_status`;
- la fila `review_safety_event` de la bitácora, con la nota en `details.notes`
  (`AdminSafetyEventsService.update_event_status`).

Retirarla es quitar el texto de las dos y conservar todo lo demás —cuándo,
qué estado, qué rol y quién—, más una marca con la fecha de la retirada. Sin la
marca, el panel no distinguiría una nota retirada de un cambio de estado sin
nota.

La retiran el cron L2 (`scripts/redact_old_message_ids.py`), a los 180 días de
cada nota, y los dos caminos de borrado de una cuenta, las de revisión clínica
(`services/notas_de_revision.py`). Este módulo no importa modelos del ORM: el
cron no los carga.

Las claves están en inglés, como el resto del `payload`.
"""

from __future__ import annotations

from datetime import UTC, datetime

# `note` es la que se escribe; `notes`, la de entradas antiguas, que el lector
# también tolera (`safety_events_service._extract_notes_history`).
CLAVES_DEL_TEXTO = ("note", "notes")

# La marca de una nota retirada, con la fecha de la retirada.
MARCA_DE_RETIRADA = "note_purged_at"

# El formato de `at`, el que escribe `update_status`. La marca usa el mismo.
FORMATO_DE_LA_FECHA = "%Y-%m-%dT%H:%M:%SZ"


def sello(instante: datetime) -> str:
    """`instante` en UTC, con el formato de las notas."""
    return instante.astimezone(UTC).strftime(FORMATO_DE_LA_FECHA)


def tiene_texto(valor: object) -> bool:
    """¿Hay texto que retirar? Un vacío o solo espacios no lo es."""
    if valor is None:
        return False
    if isinstance(valor, str):
        return bool(valor.strip())
    return True


def entrada_con_texto(entrada: object) -> bool:
    """Una entrada de `admin_notes` que todavía tiene su texto."""
    return isinstance(entrada, dict) and any(tiene_texto(entrada.get(clave)) for clave in CLAVES_DEL_TEXTO)


def es_de_revision_clinica(rol: str | None) -> bool:
    """¿La escribió revisión clínica? La misma regla para las dos copias de una nota.

    `rol` es quien la escribió, como lo guarda cada copia: `by_role` en la
    entrada de `admin_notes` y `actor_role` en la fila `review_safety_event`.
    Hasta la revisión del 2026-10-17 eran dos reglas, y una nota anterior a la
    migración 014 (2026-09-14) perdía el texto en una copia y lo conservaba en la
    otra: su entrada no lleva `by_role` y contaba como clínica, y su fila dice
    `actor_role='admin'`. Antes de la 014 no existía otro rol que el
    administrador, así que es suya, y espera a su plazo en las dos copias.

    La vista del administrador sigue ocultándole el texto de esas entradas
    antiguas (`safety_events_service._notas_para_el_administrador`): ocultar es
    lo prudente al mostrar, y no cambia qué se retira.
    """
    return rol == "clinical_reviewer"


def entrada_sin_texto(entrada: dict, cuando: str) -> dict:
    """La entrada sin su texto, con la marca. Una copia: no toca la que recibe."""
    retirada = {clave: valor for clave, valor in entrada.items() if clave not in CLAVES_DEL_TEXTO}
    retirada[MARCA_DE_RETIRADA] = cuando
    return retirada


def detalle_sin_texto(detalle: dict, cuando: str) -> dict:
    """Los `details` de una fila `review_safety_event` sin la nota, con la marca.

    `notes` se queda, en `null`, como en una revisión sin nota: toda fila de esa
    acción la lleva. La marca es lo que dice que hubo una.
    """
    return {**detalle, "notes": None, MARCA_DE_RETIRADA: cuando}
