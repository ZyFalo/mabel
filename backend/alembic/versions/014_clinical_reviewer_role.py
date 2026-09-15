"""[Evolucion 014] Rol `clinical_reviewer` en users.role y audit_logs.actor_role.

Revision ID: 014_clinical_reviewer_role
Revises: 013_seed_llm_provider
Create Date: 2026-09-14

Contexto
--------
Fase 3 de la reforma del panel admin (`docs/REVISION_PANEL_ADMIN.md` §4).
El módulo de eventos de seguridad detecta riesgo emocional pero no expone
la identidad del estudiante: un psicólogo ve «ideación suicida, severidad 5»
y no puede contactar ni derivar a nadie. La decisión del PO (2026-09-13) fue
no abrir esa identidad al administrador técnico, sino crear un rol aparte
—el revisor clínico— que la vea y quede registrado cada vez que la mira.

Dos CHECK, no uno
-----------------
Ampliar `users.role` sin ampliar `audit_logs.actor_role` deja una trampa
silenciosa: cada acción del revisor se registra con `actor_role =
'clinical_reviewer'`, viola el CHECK de `audit_logs`, y como el registro de
auditoría vive dentro de la transacción del caller (D-12, sin commit propio)
la violación **aborta la operación entera**. El revisor no podría ni marcar
un evento como revisado. Por eso las dos restricciones se amplían juntas, en
la misma migración.

DROP + ADD en lugar de guardas DO $$
------------------------------------
A diferencia de la 008, aquí no hay estado intermedio que detectar: recrear
un CHECK equivalente es barato y `DROP CONSTRAINT IF EXISTS` ya da la
idempotencia. El ADD revalida la tabla completa, cosa trivial con el volumen
del piloto.
"""

from __future__ import annotations

from alembic import op

# revision identifiers, used by Alembic.
revision = "014_clinical_reviewer_role"
down_revision = "013_seed_llm_provider"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # --- users.role ---
    # El nombre canónico es `chk_users_role` (lo crea la migración inicial
    # 08b6189ffc35 y lo declara `models/user.py`). El segundo DROP cubre las
    # bases provisionadas a mano desde `db/schema_postgresql.sql`, donde el
    # CHECK era inline y sin nombre: Postgres lo bautiza `users_role_check`.
    op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role")
    op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check")
    op.execute(
        "ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('student', 'admin', 'clinical_reviewer'))"
    )

    # --- audit_logs.actor_role ---
    # Ver «Dos CHECK, no uno» arriba: sin esto el rol nuevo existe pero no
    # puede registrar nada, y el fallo se manifiesta como un 500 opaco en
    # cualquier acción del revisor, no como un error de permisos.
    op.execute("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS chk_audit_logs_actor_role")
    # El segundo DROP es la simetría del de `users`, y NO es teórico: se
    # encontró ejecutándolo. Una base provisionada desde una versión antigua
    # de `db/schema_postgresql.sql` lleva el CHECK inline sin nombre, que
    # Postgres bautiza `audit_logs_actor_role_check`, y acaba con LAS DOS
    # restricciones sobre la misma columna. Ampliar solo la canónica deja la
    # estrecha en pie y el rol nuevo no puede escribir nada: el síntoma es un
    # 500 al iniciar sesión el revisor, con CheckViolationError citando un
    # nombre de restricción que no aparece por ninguna parte en el código.
    # Producción (verificada el 2026-09-14) solo tiene la canónica; esto es
    # para las bases de desarrollo y para cualquier clon futuro.
    op.execute("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS audit_logs_actor_role_check")
    op.execute(
        "ALTER TABLE audit_logs ADD CONSTRAINT chk_audit_logs_actor_role "
        "CHECK (actor_role IN ('admin', 'student', 'system', 'clinical_reviewer'))"
    )


def downgrade() -> None:
    # ESTA BAJADA PIERDE INFORMACIÓN. Es inevitable: no se puede restaurar el
    # CHECK antiguo mientras existan filas que lo violan, así que primero hay
    # que degradar los datos.
    #
    # Lo que se pierde:
    #   - Cada revisor clínico vuelve a ser 'student'. Eso no es solo una
    #     etiqueta: le devuelve el acceso al área de estudiante (chat con
    #     Mabel, check-in, historial) a una cuenta de personal de bienestar,
    #     y además la manda al flujo de consentimiento del estudiante.
    #   - Cada fila de auditoría del revisor pasa a decir 'admin', y con ella
    #     la trazabilidad de quién consultó la identidad de qué estudiante —
    #     justo el registro que hace defendible exponer esa identidad.
    #
    # Por eso el downgrade solo debe usarse en desarrollo, nunca contra la
    # base del piloto. Si hiciera falta revertir en producción, restaurar
    # desde backup y no pasar por aquí.
    op.execute("UPDATE users SET role = 'student' WHERE role = 'clinical_reviewer'")
    op.execute("UPDATE audit_logs SET actor_role = 'admin' WHERE actor_role = 'clinical_reviewer'")

    op.execute("ALTER TABLE users DROP CONSTRAINT IF EXISTS chk_users_role")
    op.execute("ALTER TABLE users ADD CONSTRAINT chk_users_role CHECK (role IN ('student', 'admin'))")

    op.execute("ALTER TABLE audit_logs DROP CONSTRAINT IF EXISTS chk_audit_logs_actor_role")
    op.execute(
        "ALTER TABLE audit_logs ADD CONSTRAINT chk_audit_logs_actor_role "
        "CHECK (actor_role IN ('admin', 'student', 'system'))"
    )
