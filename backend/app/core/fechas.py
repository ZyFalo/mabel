"""El día en que ocurrió algo, visto desde Bogotá.

La base guarda instantes (TIMESTAMPTZ) y los devuelve en UTC. El «día» que le
importa a quien usa el panel es el de Colombia: un evento de las 21:00 de un
lunes en Bogotá es del martes en UTC, y contarlo como del martes mueve cinco
horas de actividad al día siguiente.

En `app/` la zona es una sola, la de aquí: `metrics_service.py` y
`study_import_service.py` la toman de este módulo, y el día por el que se
ordena en SQL (`dia_de_bogota_sql`) también. Lo que `metrics_service.py`
conserva son sus otras funciones de fecha (`_bogota_date_str`,
`_bogota_date_of`, `_bogota_week_trunc`), anteriores a este módulo; traerlas
aquí es de `archivos-grandes`. `scripts/medir_latencias_del_estudio.py` tiene
su propia constante a propósito: no importa nada de `app/`.
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import func

ZONA_DE_BOGOTA = "America/Bogota"
BOGOTA = ZoneInfo(ZONA_DE_BOGOTA)


def dia_de_bogota(instante: datetime | None) -> date | None:
    """La fecha de calendario de `instante` en Bogotá, sin hora.

    Un instante sin zona se toma por UTC, que es como llegan los que no pasan
    por asyncpg (los que construye una prueba, o un valor por defecto de Python).
    """
    if instante is None:
        return None
    if instante.tzinfo is None:
        instante = instante.replace(tzinfo=UTC)
    return instante.astimezone(BOGOTA).date()


def dia_de_bogota_sql(columna):
    """El día de Bogotá de una columna de instantes, en SQL.

    `date_trunc('day', columna AT TIME ZONE 'America/Bogota')`: una medianoche
    local, sin zona. Sirve para ordenar y agrupar por día, no para mostrarla.
    Es lo mismo que `dia_de_bogota`, calculado por la base: la cola, el Resumen
    y los CSV ordenan con esta expresión y muestran con aquella función, y las
    dos tienen que cortar el día en el mismo sitio.
    """
    return func.date_trunc("day", func.timezone(ZONA_DE_BOGOTA, columna))
