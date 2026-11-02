"""[Evolución 015] users.token_version: cambiar la contraseña cierra las demás sesiones.

Revision ID: 015_users_token_version
Revises: 014_clinical_reviewer_role
Create Date: 2026-10-17

Contexto
--------
SEG-07 (`openspec/changes/archive/2026-11-02-sesion-y-cabeceras`, decisión 18 del PO). El JWT no
tiene estado y vale 24 horas, o 7 días con «recordarme». Hasta esta migración
nada lo revocaba: cambiar o restablecer la contraseña dejaba vivas todas las
sesiones abiertas, también la de quien se la hubiera robado.

Ahora cada cuenta lleva una versión de sesión. El token la firma en el claim
`ver`, y el middleware (`app/middleware/auth.py`) rechaza con 401 el que no
coincide. Toda escritura de la contraseña la incrementa en el mismo `UPDATE`
que escribe el hash (`UserRepository.update_password`), así que cada token
emitido antes deja de valer.

Por qué así
-----------
- `INTEGER NOT NULL DEFAULT 0`: con un valor por defecto constante,
  PostgreSQL (desde la 11) añade la columna sin reescribir la tabla; toma un
  bloqueo breve. Todas las cuentas empiezan en 0, y el middleware lee un token
  sin `ver` como versión 0: desplegar no expulsa a nadie (D2).
- El valor por defecto en la base, y no solo en el modelo: mientras Railway
  cambia de contenedor, el código anterior inserta cuentas sin nombrar la
  columna.
- `CHECK (token_version >= 0)`: la versión solo sube.
- Sin índice: se lee con la fila que el middleware ya carga por clave
  primaria, y ninguna consulta filtra por ella.
- El nombre sigue el idioma del modelo `User`, cuyas columnas están en inglés.

Bajada
------
`DROP COLUMN`, que se lleva el CHECK. **Resucita los tokens revocados**: tras
la bajada no hay versión que comparar, y si después se vuelve a subir, todas
las cuentas empiezan otra vez en 0. Revertir el código no obliga a bajarla (el
código anterior ignora la columna y el claim), y no se baja antes de 7 días,
la vigencia más larga de un token (`docs/DEPLOY_RUNBOOK.md`).
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "015_users_token_version"
down_revision: str | None = "014_clinical_reviewer_role"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("token_version", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.create_check_constraint("chk_users_token_version", "users", "token_version >= 0")


def downgrade() -> None:
    op.drop_constraint("chk_users_token_version", "users", type_="check")
    op.drop_column("users", "token_version")
