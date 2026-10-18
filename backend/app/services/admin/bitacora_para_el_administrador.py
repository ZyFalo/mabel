"""Lo que el administrador técnico puede ver de cada fila de la bitácora.

R-1 de la auditoría del 2026-09-20. `GET /admin/logs` devolvía `details`
íntegro, y por ahí viajaban dos cosas que el panel le niega al administrador
en todas las demás pantallas:

- **A quién miró la revisión clínica (D-29).** La lectura de la cola escribe
  `student_ids` y `event_ids`; con los UUID que `GET /admin/users` le da, el
  administrador reconstruía «esta persona ↔ este evento de riesgo» dentro de
  rutas que tiene permitidas, y sin dejar rastro. Lo mismo el `target_id` de
  cada ficha que el revisor abre: dice qué estudiantes están en la cola de
  crisis. Y el de las sesiones que valora, oculta o borra un estudiante,
  que la cola de crisis permite casar con cada evento por el prefijo de su
  sesión (ocultos desde el mismo día, por decisión del PO).
- **Correos en claro (D-04).** El registro, el login fallido y la
  recuperación de contraseña los escribían tal cual.

El CSV de la bitácora oculta el mismo destino —por eso la regla vive en
`destino_para_el_administrador`, aparte— y firma sus seudónimos en su propio
espacio (`anonimizacion.BITACORA`): lleva el `id` de cada fila en claro, y
cruzarlo con este listado daba la tabla seudónimo ↔ UUID de todo el que
aparece en él.

Se filtra AL LEER, así que cubre también las filas antiguas. Desde el mismo
día esos correos se escriben ya enmascarados, y las filas viejas de
producción se enmascaran en la base con
`backend/scripts/enmascarar_correos_de_la_bitacora.sql`.

- **El texto de las notas de la revisión clínica (R3-2, 2026-10-13).** Cada
  revisión de un evento deja una fila `review_safety_event` con la nota en
  `details.notes`. Quien atiende a una persona la nombra al anotar, así que
  por aquí el administrador leía el nombre junto al evento. Ahora sabe si
  hubo nota (`notes_present`), no qué dice. La que escribió un administrador
  al marcar él un evento sí se entrega: es suya.

Lo que el administrador SÍ conserva, porque es lo que necesita para
supervisar el uso del privilegio: cuántas personas y cuántos eventos vio el
revisor, con qué filtros y cuándo, cuántas fichas abrió y qué eventos revisó.
"""

from __future__ import annotations

import re
import uuid
from typing import Any, NamedTuple

from app.core.enmascarado import mask_email
from app.core.notas_de_revision import MARCA_DE_RETIRADA, tiene_texto

# Una cadena que es, entera, una dirección de correo. Anclada a los dos
# extremos a propósito: un texto que MENCIONA un correo —la nota de una
# revisión, por ejemplo— no se toca, porque lo escribió una persona y
# enmascararlo a medias sería peor que dejarlo.
_CORREO = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_UUID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", re.IGNORECASE)


def _sin_correos(valor: Any, clave: str | None = None) -> Any:
    """Enmascara cualquier correo, a cualquier profundidad de `details`."""
    if isinstance(valor, str):
        # Lo que ya viene enmascarado se deja: volver a pasarlo por
        # `mask_email` convertiría `***@dominio` en `****@dominio`.
        if "***@" in valor:
            return valor
        # Lo que se tecleó en el campo del correo se enmascara SIEMPRE, tenga
        # forma de correo o no. En producción, 3 de los 41 logins fallidos
        # antiguos guardan en `email` algo que no lo es —sin arroba, o con un
        # espacio— (medido el 2026-09-22), y lo que alguien teclea ahí por
        # error dice tanto como un correo.
        if clave == "email" or _CORREO.match(valor):
            return mask_email(valor)
        # El filtro «Actor» de las exportaciones antiguas guardaba lo
        # tecleado: un correo, o un trozo como «ana.perez», que identifica
        # igual. Un UUID se deja; lo demás, fuera.
        if clave == "actor_id" and not _UUID.match(valor):
            return mask_email(valor)
        return valor
    if isinstance(valor, list):
        return [_sin_correos(v) for v in valor]
    if isinstance(valor, dict):
        return {k: _sin_correos(v, k) for k, v in valor.items()}
    return valor


class FilaParaElAdministrador(NamedTuple):
    """Lo que sale hacia el panel de una fila de `audit_logs`."""

    target_id: uuid.UUID | None
    details: dict | None
    # Campo propio y no una marca dentro de `details`: una clave de más en
    # `details` podía chocar con una real, y el JSON crudo del panel la
    # enseñaba como si fuera un dato de la fila.
    target_hidden: bool


def destino_para_el_administrador(
    *,
    actor_role: str | None,
    actor_id: uuid.UUID | None,
    target_type: str | None,
    target_id: uuid.UUID | None,
) -> tuple[uuid.UUID | None, bool]:
    """El destino que puede ver el administrador, y si se le ocultó.

    La ficha que abre la revisión clínica tiene de destino a un estudiante
    de la cola de crisis: el administrador sabe que se abrió una, no de
    quién. Lo usan el listado y el CSV, que tienen que ocultar lo mismo.

    Lo que el revisor hace sobre SU PROPIA cuenta —iniciar sesión, pedir una
    contraseña nueva— no se oculta: su destino es él mismo, que no es ningún
    estudiante, y ocultarlo pintaría «user:oculto» en cada inicio de sesión,
    como si hubiera mirado a alguien.

    Y las sesiones de los estudiantes (2026-09-22, decisión del PO): valorar,
    ocultar o borrar una sesión deja una fila con la sesión de destino y al
    estudiante de actor, y la cola de crisis enseña al administrador los ocho
    primeros caracteres de la sesión de cada evento. Cruzando los dos salía
    estudiante ↔ evento de crisis sin exportar nada. El administrador sigue
    viendo qué hizo y cuándo; qué sesión, no.
    """
    if target_id is None:
        return None, False
    if actor_role == "clinical_reviewer" and target_type == "user" and target_id != actor_id:
        return None, True
    if actor_role == "student" and target_type == "session":
        return None, True
    return target_id, False


def fila_para_el_administrador(
    *,
    actor_role: str | None,
    actor_id: uuid.UUID | None,
    target_type: str | None,
    target_id: uuid.UUID | None,
    detail: dict | None,
) -> FilaParaElAdministrador:
    """El `target_id` y los `details` que puede ver el administrador.

    No toca la fila: construye copias. `detail` es el JSONB de un objeto del
    ORM, y mutarlo aquí lo marcaría como sucio en la sesión.
    """
    destino, oculto = destino_para_el_administrador(
        actor_role=actor_role, actor_id=actor_id, target_type=target_type, target_id=target_id
    )
    detalles = dict(detail) if detail else detail
    if not detalles:
        return FilaParaElAdministrador(destino, detalles, oculto)

    if "student_ids" in detalles:
        ids = detalles.pop("student_ids")
        detalles["student_count"] = len(ids) if isinstance(ids, list) else None
    # `count` ya dice cuántos eventos vio; cuáles, no.
    detalles.pop("event_ids", None)

    # La nota de una revisión de evento, salvo la que escribió un administrador.
    # Por el destino y no por la acción: esta función no recibe la acción, y
    # `safety_event` con `notes` solo lo escribe `review_safety_event`.
    #
    # Una nota retirada (SEG-09b) también es una nota: `notes_present` sigue en
    # verdadero y la marca no sale. Su texto se retira al borrarse la cuenta del
    # estudiante, y si la fila cambiara, comparar dos lecturas diría qué eventos
    # eran de esa cuenta (`eventos-sueltos`).
    if target_type == "safety_event" and "notes" in detalles and actor_role != "admin":
        nota = detalles.pop("notes")
        retirada = detalles.pop(MARCA_DE_RETIRADA, None)
        detalles["notes_present"] = tiene_texto(nota) or retirada is not None

    return FilaParaElAdministrador(destino, _sin_correos(detalles), oculto)
