"""Los check-ins de la tesis, una sola vez, al cerrar el estudio.

Para qué existe
---------------
Desde el 2026-10-17 el panel no muestra el check-in (cambio
`alcances-del-admin`, decisión 35 del PO). El administrador llegaba a lo que
un estudiante con nombre había respondido antes de conversar por tres caminos:
un grupo de una sola persona, el CSV de Bienestar unido al de Uso, cuyas horas
casan con la «última sesión» de Usuarios, y la media de un día con un solo
check-in. Ninguna cifra filtrada por la investigación lo evitaba del todo:
cambia cuando alguien entra o sale de ella, y comparar dos lecturas da sus
valores.

Los check-ins de la tesis salen de aquí, y una sola vez, al cierre. El PO
aceptó al decidirlo que la tesis pierde el cruce entre uso y ánimo por
participante.

Qué saca
--------
Un CSV por la salida estándar, con una fila por check-in de quien entra en la
investigación en el momento de lanzarlo
(`ResearchEligibilityRepository.eligible_user_ids`, que además exige rol de
estudiante):

    participante, orden, animo, energia, agobio, compania,
    calidad_del_sueno, horas_de_sueno, preocupaciones, editado, tardio

- `participante`: P01, P02… sorteado en cada ejecución con
  `secrets.SystemRandom`. Ni el orden de las cuentas ni el de su registro
  sirven para casarlo con Usuarios, y dos ejecuciones no se cruzan entre sí.
- `orden`: 1 para el primer check-in de esa persona, 2 para el segundo… No
  hay fechas: para ver cómo evoluciona cada participante basta el orden, y una
  fecha volvería a casar con las sesiones de Uso.
- `animo`: la carita que eligió, de 1 (Muy mal) a 5 (Excelente). El
  formulario guarda 0, 2, 5, 8 o 10; los límites son los que usaba el Resumen.
- `energia`, `agobio` y `compania`: de 1 a 4, como en el formulario.
- `calidad_del_sueno`: mal, regular, bien o muy_bien. `horas_de_sueno`, las
  que escribió.
- `preocupaciones`: las categorías marcadas, unidas con `|`. El texto libre de
  «Otro» y la nota no salen: son texto del estudiante.
- Los valores son **los de la primera respuesta**, «cómo llegó». Si la persona
  ajustó su check-in después, `ChatService.update_checkin` guarda la primera en
  `sessions.meta["checkin_original"]` y aquí sale esa, con `editado` = 1.
- `tardio` = 1 si respondió el check-in después de haber escrito: ya no mide
  cómo llegó, sino cómo estaba tras hablar con Mabel
  (`meta["checkin_tardio"]`). Con las dos marcas, quien analice decide si
  excluye esas filas.

Lo que la persona no respondió va vacío.

Antes de usarlo
---------------
El número de check-ins de cada participante puede casar con el «Total de
sesiones» de Usuarios. El archivo es para el análisis de la tesis: se maneja
con el protocolo del estudio y no se comparte.

Operación
---------
Solo lectura: la conexión se abre con `default_transaction_read_only`. Toma la
base de las variables `PG*` (las de `~/.mabel/prod-readonly.env`, cargadas en
la subshell), no de `DATABASE_URL`:

    cd backend
    (set -a; . ~/.mabel/prod-readonly.env; set +a;
     .venv/bin/python -m scripts.checkins_de_la_tesis > checkins.csv)
"""

from __future__ import annotations

import asyncio
import csv
import random
import secrets
import sys
import uuid
from collections import defaultdict
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.models.session import Session as SessionModel
from app.repositories.research_eligibility_repository import ResearchEligibilityRepository

COLUMNAS = (
    "participante",
    "orden",
    "animo",
    "energia",
    "agobio",
    "compania",
    "calidad_del_sueno",
    "horas_de_sueno",
    "preocupaciones",
    "editado",
    "tardio",
)

# Las de `CheckinPayload` (`schemas/chat.py`), en su orden. Lo que no sea una
# de ellas no sale: un valor antiguo, de antes de que el servidor validara, sería
# texto escrito por alguien.
PREOCUPACIONES = ("Academico", "Social", "Familiar", "Pareja", "Salud", "Economico", "Futuro", "Otro")
CALIDADES_DEL_SUENO = ("mal", "regular", "bien", "muy_bien")


def _numero(valor: Any) -> float | None:
    # `True` es un `int` en Python, y no es una respuesta.
    if isinstance(valor, bool) or not isinstance(valor, int | float):
        return None
    return float(valor)


def carita(valor: Any) -> int | None:
    """La carita del ánimo, de 1 a 5, desde el 0 a 10 que se guarda.

    Exacta para lo que guarda el formulario (0, 2, 5, 8 y 10). Un valor
    antiguo del deslizador cae en la carita con los mismos límites que usaba
    el Resumen.
    """
    numero = _numero(valor)
    if numero is None:
        return None
    for limite, cara in ((1, 1), (3, 2), (7, 3), (10, 4)):
        if numero < limite:
            return cara
    return 5


def _de_1_a_4(valor: Any) -> str:
    numero = _numero(valor)
    return str(int(numero)) if numero is not None and numero == int(numero) and 1 <= numero <= 4 else ""


def _horas(valor: Any) -> str:
    numero = _numero(valor)
    if numero is None or not 0 <= numero <= 24:
        return ""
    return f"{numero:g}"


def _preocupaciones(valor: Any) -> str:
    marcadas = valor if isinstance(valor, list) else [valor]
    return "|".join(p for p in PREOCUPACIONES if p in marcadas)


def _fila(participante: str, orden: int, payload: dict, meta: Any) -> dict[str, str]:
    meta = meta if isinstance(meta, dict) else {}
    original = meta.get("checkin_original")
    # «Cómo llegó»: la primera respuesta, aunque luego la ajustara.
    respuesta = original if isinstance(original, dict) else payload
    cara = carita(respuesta.get("mood"))
    calidad = respuesta.get("sleep_quality")
    return {
        "participante": participante,
        "orden": str(orden),
        "animo": str(cara) if cara is not None else "",
        "energia": _de_1_a_4(respuesta.get("energy")),
        "agobio": _de_1_a_4(respuesta.get("stress")),
        "compania": _de_1_a_4(respuesta.get("loneliness")),
        "calidad_del_sueno": calidad if calidad in CALIDADES_DEL_SUENO else "",
        "horas_de_sueno": _horas(respuesta.get("sleep")),
        "preocupaciones": _preocupaciones(respuesta.get("focus")),
        "editado": "1" if isinstance(original, dict) else "0",
        "tardio": "1" if meta.get("checkin_tardio") is True else "0",
    }


async def checkins_de_la_tesis(db: AsyncSession, sorteo: random.Random | None = None) -> list[dict[str, str]]:
    """Las filas del CSV: solo de quien entra en la investigación, sin fechas.

    `sorteo` existe para las pruebas. Sin él, las etiquetas se sortean con
    `secrets.SystemRandom`, que no se puede repetir.
    """
    elegibles = await ResearchEligibilityRepository(db).eligible_user_ids()
    if not elegibles:
        return []
    consulta = (
        select(SessionModel.user_id, SessionModel.checkin_payload, SessionModel.meta)
        .where(
            SessionModel.user_id.in_(elegibles),
            SessionModel.checkin_completed_at.is_not(None),
            SessionModel.checkin_payload.is_not(None),
        )
        .order_by(SessionModel.user_id, SessionModel.checkin_completed_at, SessionModel.id)
    )
    respuestas: dict[uuid.UUID, list[tuple[dict, Any]]] = defaultdict(list)
    for persona, payload, meta in (await db.execute(consulta)).all():
        if isinstance(payload, dict):
            respuestas[persona].append((payload, meta))

    personas = list(respuestas)
    (sorteo or secrets.SystemRandom()).shuffle(personas)
    cifras = max(2, len(str(len(personas))))
    filas: list[dict[str, str]] = []
    for numero, persona in enumerate(personas, start=1):
        etiqueta = f"P{numero:0{cifras}d}"
        for orden, (payload, meta) in enumerate(respuestas[persona], start=1):
            filas.append(_fila(etiqueta, orden, payload, meta))
    return filas


async def _main() -> None:
    # `postgresql+asyncpg://` sin nada más: asyncpg toma `PGHOST`, `PGUSER`…
    motor = create_async_engine(
        "postgresql+asyncpg://",
        connect_args={"server_settings": {"default_transaction_read_only": "on"}},
    )
    try:
        async with async_sessionmaker(motor)() as db:
            filas = await checkins_de_la_tesis(db)
    finally:
        await motor.dispose()

    escritor = csv.DictWriter(sys.stdout, fieldnames=COLUMNAS)
    escritor.writeheader()
    escritor.writerows(filas)
    participantes = len({fila["participante"] for fila in filas})
    print(
        f"{participantes} participantes y {len(filas)} check-ins. Las etiquetas se sortean en cada "
        "ejecución: no se cruzan con las de otra. El número de check-ins de cada participante puede "
        "casar con el total de sesiones de Usuarios: el archivo no se comparte.",
        file=sys.stderr,
    )


if __name__ == "__main__":
    asyncio.run(_main())
