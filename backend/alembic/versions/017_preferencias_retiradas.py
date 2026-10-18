"""[Evolución 017] Quita de `preferences.accessibility` las tres preferencias retiradas.

Revision ID: 017_preferencias_retiradas
Revises: 016_retiro_del_estudio
Create Date: 2026-10-17

Contexto
--------
Decisiones 25 y 49 del PO (cambio `pulido-del-estudiante`): se retiraron alto
contraste (`contrast`), tamaño de letra (`font_size`) y el interruptor de
resaltar palabras (`subtitles`). Los dos primeros nunca tuvieron efecto; el
resaltado de la palabra que dice Mabel quedó siempre encendido en el chat,
como ya estaba en el modo voz. La interfaz dejó de ofrecerlos y
`PUT /preferences` dejó de guardarlos (`app/schemas/preferences.py`,
`CLAVES_RETIRADAS`).

Las filas que ya existían los llevan: el onboarding escribía
`contrast: false` y `font_size: "normal"` en cada cuenta nueva, y Ajustes
copiaba `subtitles` al guardar la voz. Inertes, pero el estudiante los vería
en su propio archivo de «Mis datos». Esta migración los quita.

Por qué así
-----------
- Solo datos: ningún cambio de esquema. La columna `accessibility` (JSONB) se
  queda; lleva los tres interruptores de la voz.
- `accessibility - 'contrast' - 'font_size' - 'subtitles'` quita las claves y
  deja intactas las demás. Una fila que se quede sin claves queda en `{}`, que
  para el cliente es «los valores de siempre».
- Solo las filas con alguna de las tres, para no reescribir las demás; y solo
  si `accessibility` es un objeto: sobre un escalar el operador `-` fallaría, y
  `NULL` no tiene nada que quitar.
- La presencia de una clave se mira con `->` (`IS NOT NULL`) y no con `?|`:
  así la sentencia no lleva signos de interrogación, que algunos controladores
  toman por parámetros.
- Idempotente: aplicada dos veces, la segunda no encuentra filas.
- Un `UPDATE` sobre las filas de `preferences` (decenas en producción): sin
  bloqueo largo.

Bajada
------
No repone nada. Los valores retirados no tenían efecto, y reponerlos con uno
inventado sería peor que no tenerlos. Revertir el código no obliga a bajarla:
el cliente anterior lee `subtitles` con «encendido» si falta, y nunca leyó los
otros dos.
"""

from collections.abc import Sequence

from alembic import op

revision: str = "017_preferencias_retiradas"
down_revision: str | None = "016_retiro_del_estudio"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# Una copia fija, y no un `import` de `app.schemas.preferences`: una migración
# es historia y no cambia si mañana se retira otra clave (eso sería otra
# migración). `tests/test_preferencias_retiradas.py` comprueba que coinciden.
CLAVES_RETIRADAS = ("contrast", "font_size", "subtitles")

SUBIDA = (
    "UPDATE preferences "
    "SET accessibility = accessibility - 'contrast' - 'font_size' - 'subtitles' "
    "WHERE jsonb_typeof(accessibility) = 'object' "
    "AND (accessibility -> 'contrast' IS NOT NULL "
    "OR accessibility -> 'font_size' IS NOT NULL "
    "OR accessibility -> 'subtitles' IS NOT NULL)"
)


def upgrade() -> None:
    op.execute(SUBIDA)


def downgrade() -> None:
    # Nada que reponer: ver «Bajada» arriba.
    pass
