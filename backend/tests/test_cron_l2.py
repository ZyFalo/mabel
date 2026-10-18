"""El cron L2 no falla en silencio: sin base, sale con 1 y dice por qué (Q-2).

Qué protege. `python -m scripts.redact_old_message_ids` corre cada noche en
Railway (`railway.cron.toml`) y es lo que quita el `message_id` de los eventos
de seguridad de más de 30 días (Ley 1581, art. 4). Railway marca una corrida
como fallida si el proceso sale con un código distinto de 0. El `except` del
guion existe para eso: si no puede conectarse, escribe el error y sale con 1.
Un `return 0` ahí lo convertiría en el peor fallo posible de un cron, el que
nadie ve: noche tras noche «correcto» y sin redactar nada.

La auditoría (Q-2) creía que este camino callaba. Medido el 2026-09-27 no es
así, y esta prueba lo deja fijo. Lo silencioso es otra cosa, un `UPDATE` que no
casa nada, y eso lo prueba `tests/postgres/test_cron_l2_en_postgres.py` contra
una base de verdad.

Sin base de datos: apunta el cron a un puerto donde no escucha nadie. Lo lanza
como lo lanza Railway, con `-m`, en un proceso aparte.

Cambio `ci-completo` (decisión 5 de su diseño).
"""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]

# El puerto 1 no lo usa nadie: la conexión se rechaza al instante. Con la base
# caída de verdad, asyncpg esperaría el `timeout=10` del guion.
URL_INALCANZABLE = "postgresql+asyncpg://nadie:nada@127.0.0.1:1/nada"


def test_un_fallo_de_conexion_sale_con_1_y_lo_dice():
    entorno = {**os.environ, "DATABASE_URL": URL_INALCANZABLE, "PYTHONDONTWRITEBYTECODE": "1"}

    hijo = subprocess.run(
        [sys.executable, "-B", "-m", "scripts.redact_old_message_ids"],
        cwd=BACKEND,
        env=entorno,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )

    assert hijo.returncode == 1, (
        f"el cron salió con {hijo.returncode} sin poder conectarse; Railway lo tomaría por una corrida buena:\n"
        f"{hijo.stdout}\n{hijo.stderr}"
    )
    assert "ERROR" in hijo.stderr, f"el cron no dijo el error en la salida de errores:\n{hijo.stderr}"
    assert "redacted message_id" not in hijo.stdout, "el cron dice que redactó algo sin haber llegado a la base"
