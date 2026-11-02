"""[Evolución 016] Retira survey_responses y empathy_ratings: el estudio se hace fuera de la aplicación.

Revision ID: 016_retiro_del_estudio
Revises: 015_users_token_version
Create Date: 2026-10-18

Contexto
--------
Decisión 63 del PO (`docs/PLAN_DE_CIERRE_2026-10-13.md` §2, cambio
`openspec/changes/archive/2026-11-02-retiro-del-estudio`): los cuestionarios del estudio se hacen
y se analizan fuera de la aplicación, en Google Forms. Con ella se retiran del
servidor la importación de resultados por CSV, la pestaña «Estudio» de Métricas,
el SUS del Resumen y la estadística pre/post. Las dos tablas que solo eso
escribía y leía son las que esta migración borra:

- `survey_responses`: los instrumentos importados (SUS, bienestar antes y
  después, rúbrica de empatía), con 9 columnas, 2 claves foráneas a `users`
  (`ON DELETE SET NULL`), 2 CHECK, 1 UNIQUE y 2 índices (uno parcial).
- `empathy_ratings`: la rúbrica de empatía por mensaje, con 7 columnas, una
  clave foránea a `messages` (`CASCADE`) y otra a `users` (`SET NULL`), 1 CHECK,
  1 UNIQUE y 2 índices. Sin interfaz desde el 2026-09-13.

Ninguna otra tabla tiene una clave foránea hacia ellas, así que no arrastran nada.
Se quedan `users.cohort` (los grupos de cuentas), `session_ratings` (la
valoración al terminar una sesión) y `system_config.study_lock_enabled`.

Por qué así
-----------
- `DROP TABLE` sin `CASCADE`: si apareciera algo que dependa de ellas (una vista
  creada a mano), la migración aborta en vez de borrarlo en silencio. Los
  índices, las restricciones y las claves foráneas salen con cada tabla.
- `SET LOCAL lock_timeout = '10s'`. Borrar las dos tablas toma `ACCESS EXCLUSIVE`
  sobre `users` y sobre `messages` (hay que quitarles los disparadores de las
  claves foráneas; medido con `pg_locks` en PostgreSQL 18.1). Si una transacción
  larga tuviera abierta una de las dos, el `DROP` esperaría, y cada petición que
  llegara después (todas leen `users`) se pondría en cola detrás de él: el
  servicio entero parado por una migración. Con el plazo, el `DROP` aborta a los
  10 s, el contenedor nuevo no arranca y Railway conserva el viejo; basta
  redesplegar. Cuando consigue los bloqueos dura milisegundos. `SET LOCAL` acaba
  con la transacción de Alembic, y la bajada lo repite (crear las claves foráneas
  pide `SHARE ROW EXCLUSIVE` sobre las mismas dos tablas).
- Antes de borrar se anota en el registro de Alembic (el que ve Railway en el
  despliegue) cuántas filas tenía cada tabla: es lo único que queda de lo borrado.

Orden de despliegue (`docs/DEPLOY_RUNBOOK.md`)
----------------------------------------------
1. La copia de la base (§7.bis) es la red: la subida borra datos.
2. El despliegue ejecuta `alembic upgrade head` (CMD del `Dockerfile`) y aplica
   esta migración. Mientras Railway cambia de contenedor, el viejo sigue
   sirviendo; lo único suyo que toca las tablas es la pestaña «Estudio» y la
   importación, que darían un 500 esos segundos. Nada más las nombra.
3. La limpieza de los datos de prueba va después: sus guardas esperan las 13
   tablas del modelo. Ejecutada antes, aborta nombrando las dos que no conoce.

Bajada
------
Recrea las dos tablas **vacías**, con la estructura exacta que la 015 les dejó
(columnas y tipos, valores por defecto, CHECK, UNIQUE, índices —incluido el
parcial `idx_survey_user`— y claves foráneas con su `ON DELETE`). **No devuelve
los datos**: lo borrado no se recupera sino restaurando la copia. Existe para que
`alembic downgrade base` siga funcionando: las bajadas de la 009 (`DROP COLUMN
empathy_ratings.updated_at`), la 007 y la 006 operan sobre estas tablas, y el CI
(`.github/workflows/ci.yml`) baja hasta `base` en cada push.

Una imagen anterior a esta migración no arranca contra una base que ya la tiene
(`alembic upgrade head` no encuentra la revisión que dice `alembic_version`): para
volver a ella se baja primero, con `alembic downgrade 015_users_token_version`.
"""

import logging
from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "016_retiro_del_estudio"
down_revision: str | None = "015_users_token_version"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

registro = logging.getLogger("alembic.runtime.migration")

# Cuánto espera el DROP (y, en la bajada, las claves foráneas) por un bloqueo antes de
# abortar. Ver «Por qué así».
PLAZO_DE_BLOQUEO = "10s"


def upgrade() -> None:
    op.execute(f"SET LOCAL lock_timeout = '{PLAZO_DE_BLOQUEO}'")
    bind = op.get_bind()
    for tabla in ("survey_responses", "empathy_ratings"):
        filas = bind.execute(sa.text(f"SELECT count(*) FROM {tabla}")).scalar_one()
        registro.info("016: se borra %s con %s filas", tabla, filas)
    op.drop_table("survey_responses")
    op.drop_table("empathy_ratings")


def downgrade() -> None:
    op.execute(f"SET LOCAL lock_timeout = '{PLAZO_DE_BLOQUEO}'")

    # empathy_ratings: la 006 la creó, la 007 pasó `created_at` a TIMESTAMPTZ y la 009
    # añadió `updated_at`.
    op.create_table(
        "empathy_ratings",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "message_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("messages.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "rater_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("score", sa.Integer(), nullable=False),
        sa.Column("criteria", postgresql.JSONB(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.CheckConstraint("score BETWEEN 1 AND 5", name="chk_empathy_ratings_score"),
        sa.UniqueConstraint("message_id", "rater_id", name="uq_empathy_ratings_message_rater"),
    )
    op.create_index("idx_empathy_ratings_message", "empathy_ratings", ["message_id"])
    op.create_index("idx_empathy_ratings_rater", "empathy_ratings", ["rater_id"])

    # survey_responses: la creó la inicial y la 007 pasó sus dos fechas a TIMESTAMPTZ.
    op.create_table(
        "survey_responses",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("instrument", sa.String(), nullable=False),
        sa.Column("phase", sa.String(), nullable=False),
        sa.Column("score", sa.Numeric(5, 2), nullable=True),
        sa.Column("raw_data", postgresql.JSONB(), nullable=True),
        sa.Column("administered_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "imported_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "imported_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.CheckConstraint(
            "instrument IN ('sus', 'empathy_rubric', 'wellbeing_pre', 'wellbeing_post')",
            name="chk_survey_responses_instrument",
        ),
        sa.CheckConstraint("phase IN ('pre', 'post')", name="chk_survey_responses_phase"),
        sa.UniqueConstraint("user_id", "instrument", "phase", name="uq_survey_user_instrument_phase"),
    )
    op.create_index("idx_survey_instrument_phase", "survey_responses", ["instrument", "phase"])
    op.create_index(
        "idx_survey_user",
        "survey_responses",
        ["user_id"],
        postgresql_where=sa.text("user_id IS NOT NULL"),
    )
