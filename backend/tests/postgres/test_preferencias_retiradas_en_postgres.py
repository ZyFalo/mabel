"""La migración 017 quita las preferencias retiradas, con filas de verdad.

Lo que la prueba sin base no puede ver (`tests/test_preferencias_retiradas.py`):
que el operador `-` de JSONB quita esas tres claves y deja intactas las demás,
que las filas sin ellas no se tocan, que `accessibility` nulo o un JSON que no
es un objeto no rompen la sentencia, y que aplicarla dos veces da lo mismo.
"""

from __future__ import annotations

import importlib.util
import json
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import delete, text

from app.models.preference import Preference
from app.models.user import User

pytestmark = pytest.mark.postgres

RUTA_017 = Path(__file__).resolve().parents[2] / "alembic" / "versions" / "017_preferencias_retiradas.py"


def _subida() -> str:
    spec = importlib.util.spec_from_file_location("mabel_migracion_017_pg", RUTA_017)
    modulo = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = modulo
    spec.loader.exec_module(modulo)
    return modulo.SUBIDA


async def test_quita_las_tres_y_deja_lo_demas(fabrica):
    filas = {
        "con_las_tres": {
            "voice_enabled": True,
            "tts_enabled": False,
            "subtitles": True,
            "font_size": "normal",
            "contrast": "normal",
        },
        "sin_ellas": {"voice_enabled": False, "tts_enabled": True, "otra": [1, 2]},
        "solo_una": {"subtitles": False},
        "nula": None,
    }
    cuentas = {nombre: uuid.uuid4() for nombre in [*filas, "escalar"]}
    async with fabrica() as db:
        for nombre, cuenta in cuentas.items():
            db.add(
                User(
                    id=cuenta,
                    email=f"prueba-017-{nombre}-{uuid.uuid4().hex[:8]}@academia.umb.edu.co",
                    hashed_password="x",
                    role="student",
                )
            )
        await db.flush()
        for nombre, acc in filas.items():
            db.add(Preference(user_id=cuentas[nombre], accessibility=acc))
        db.add(Preference(user_id=cuentas["escalar"], accessibility=None))
        await db.flush()
        # Un JSON que no es un objeto: `-` sobre un escalar fallaría.
        await db.execute(
            text("UPDATE preferences SET accessibility = '\"texto\"'::jsonb WHERE user_id = :u"),
            {"u": cuentas["escalar"]},
        )
        await db.commit()

    try:
        subida = text(_subida())
        for _ in range(2):  # idempotente
            async with fabrica() as db:
                await db.execute(subida)
                await db.commit()

        async with fabrica() as db:
            leido = {
                fila.user_id: fila.accessibility
                for fila in (
                    await db.execute(
                        text("SELECT user_id, accessibility FROM preferences WHERE user_id = ANY(:ids)"),
                        {"ids": list(cuentas.values())},
                    )
                ).all()
            }
        assert leido[cuentas["con_las_tres"]] == {"voice_enabled": True, "tts_enabled": False}
        assert leido[cuentas["sin_ellas"]] == {"voice_enabled": False, "tts_enabled": True, "otra": [1, 2]}
        assert leido[cuentas["solo_una"]] == {}
        assert leido[cuentas["nula"]] is None
        assert json.dumps(leido[cuentas["escalar"]]) == '"texto"'
    finally:
        async with fabrica() as db:
            await db.execute(delete(User).where(User.id.in_(list(cuentas.values()))))
            await db.commit()
