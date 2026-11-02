"""[Evolución 018] Corrige la semilla de las líneas de crisis, solo donde nadie la tocó (DEF-25).

Revision ID: 018_lineas_de_la_semilla
Revises: 017_preferencias_retiradas
Create Date: 2026-10-18

Contexto
--------
La migración original de la semilla (`a1b2c3d4e5f6`, 2026-03-07) sembró
`system_config.sos_hotline_numbers` con tres entradas escritas sin tildes y con
rótulos equivocados: «Linea 106 ICBF» (018000112440), «Linea 141 Linea de la
Vida» (018000113113) y «Linea UMB Bienestar» con el marcador `POR_DEFINIR` en
lugar de un número. Las líneas largas que se copiaron del cliente sin verificar
dejaron de usarse el 2026-09-19, y el 2026-09-26 el respaldo del chat y del panel
SOS pasó a ser las tres líneas nacionales de tres dígitos (106, 123 y 155). Pero
una instalación nueva seguía sembrándose con la lista vieja: el administrador veía
«Linea 106 ICBF» en la configuración mientras el estudiante veía, en el respaldo,
otra cosa (defecto DEF-25 del lote D1, prioridad M).

Qué hace
--------
Cambia el valor por las tres líneas nacionales con sus rótulos y tildes, y la
descripción por una con tildes, **únicamente si el valor es exactamente la
semilla original**. La comparación la hace la propia base (`jsonb = jsonb`, que no
distingue el orden de las claves ni los espacios), así que no hay carrera entre
leer y escribir.

- **Producción no cambia.** Tiene la lista vacía desde el 2026-09-18, que no es la
  semilla: la condición no se cumple y el `UPDATE` no toca ninguna fila. El PO
  carga las líneas de producción al final con
  `backend/scripts/lineas_de_crisis_de_produccion.sql`, que esta migración no toca.
- **Lo que el administrador cambió, tampoco.** Si el valor es otra lista (aunque
  solo difiera en un rótulo), no se pisa.
- **Una base local de desarrollo con la semilla vieja** la recibe corregida al migrar.

No reescribe la migración original: las bases que ya la pasaron no la volverían a
leer, y el historial dejaría de decir lo que se desplegó. No crea la fila si falta
(`UPDATE`, no `INSERT`) ni toca ninguna otra clave de `system_config`. No siembra
la línea de la propia universidad: no tiene un número que el código pueda saber, y
la carga el administrador desde el panel.

Los valores son una copia literal de las líneas de respaldo de la institución
(`app/core/institucion.py`, `lineas_de_respaldo`) tal como están hoy. Una migración
es historia y no importa código de la aplicación: no cambia si mañana cambia el
código. Por eso no hay una prueba de igualdad con ese archivo; quien adapte la
plataforma a otro país cambia el archivo, no esta migración.

Bajada
------
La inversa, con la misma condición sobre el valor corregido: una semilla
corregida vuelve a la original; una lista distinta se queda como está.

Sin esquema
-----------
Es una migración de datos: no crea, borra ni altera columnas, restricciones ni
índices (`alembic check` no ve diferencias). Una fila, un `UPDATE` con el cerrojo
de esa fila durante milisegundos.
"""

import json

import sqlalchemy as sa
from alembic import op

revision = "018_lineas_de_la_semilla"
down_revision = "017_preferencias_retiradas"
branch_labels = None
depends_on = None

KEY = "sos_hotline_numbers"

# Exactamente lo que sembró `a1b2c3d4e5f6` (una prueba lo compara con su `SEED_DATA`).
SEMILLA_ORIGINAL = [
    {"name": "Linea 106 ICBF", "number": "018000112440"},
    {"name": "Linea 141 Linea de la Vida", "number": "018000113113"},
    {"name": "Linea UMB Bienestar", "number": "POR_DEFINIR"},
]
DESCRIPCION_ORIGINAL = "Lineas de crisis mostradas en Panel SOS (#12). Array JSON configurable por admin desde #30."

# Las tres líneas nacionales, con sus rótulos y tildes.
SEMILLA_CORREGIDA = [
    {"name": "Línea 106 — Apoyo psicológico", "number": "106"},
    {"name": "Línea 123 — Emergencias", "number": "123"},
    {"name": "Línea 155 — Mujeres víctimas de violencia", "number": "155"},
]
DESCRIPCION_CORREGIDA = (
    "Líneas de crisis que se muestran en el panel SOS. Lista JSON de {name, number} "
    "que el administrador edita desde la configuración del panel."
)

_SENTENCIA = sa.text(
    """
    UPDATE system_config
    SET value = CAST(:a AS jsonb), description = :descripcion, updated_at = now()
    WHERE key = 'sos_hotline_numbers' AND value = CAST(:de AS jsonb) AND updated_by IS NULL
    """
)


def cambio(de: list[dict], a: list[dict], descripcion: str):
    """La sentencia que pasa `de` a `a` solo si el valor guardado es `de`, y sus parámetros.

    Y solo si nadie lo guardó: ni la semilla ni esta migración escriben `updated_by`, y el
    panel y el SQL de producción sí. Una lista guardada a propósito no se pisa, aunque
    coincida con una de las dos, ni al subir ni al bajar.

    Devuelve `(sentencia, parametros)`: los valores van como JSON en texto y la base los
    convierte con `CAST(… AS jsonb)`, igual que la semilla de `llm_provider_active` (013).
    """
    parametros = {
        "de": json.dumps(de, ensure_ascii=False),
        "a": json.dumps(a, ensure_ascii=False),
        "descripcion": descripcion,
    }
    return _SENTENCIA, parametros


def upgrade() -> None:
    sentencia, parametros = cambio(SEMILLA_ORIGINAL, SEMILLA_CORREGIDA, DESCRIPCION_CORREGIDA)
    op.execute(sentencia.bindparams(**parametros))


def downgrade() -> None:
    sentencia, parametros = cambio(SEMILLA_CORREGIDA, SEMILLA_ORIGINAL, DESCRIPCION_ORIGINAL)
    op.execute(sentencia.bindparams(**parametros))
