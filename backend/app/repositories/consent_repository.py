import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.consent import Consent

# «El último consentimiento» de una persona: el aceptado más tarde y, si dos
# empatan, el de `id` mayor. Es la ÚNICA regla, y la usan todas sus lecturas: el
# acceso del estudiante (`get_latest_by_user`, que lee `require_consent`), el
# listado y la ficha del panel (`AdminUsersService._get_latest_consents`), la
# elegibilidad para la investigación (`get_research_eligible_user_ids`), la
# exportación de sus datos (`AccountService.export_data`) y el borrado de su
# historial (`HistoryService._get_active_scope`). Cada una filtra lo suyo (las dos
# últimas, solo los no revocados) y ordena con esto.
#
# El desempate no es un adorno: dos aceptaciones escritas en la misma transacción
# comparten `accepted_at` (`CURRENT_TIMESTAMP` es la hora de inicio de la
# transacción), y sin un orden total cada consulta podía quedarse con una fila
# distinta. Hasta la tercera revisión de código (2026-10-18) solo el panel
# desempataba: con un empate, el panel enseñaba un estado y la puerta y la tesis
# usaban otro. Sin empate no cambia nada: manda la fecha.
# `tests/test_ultimo_consentimiento.py` exige que nadie más ordene por su cuenta.
LATEST_CONSENT_ORDER = (Consent.accepted_at.desc(), Consent.id.desc())


class ConsentRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_user_and_version(
        self, user_id: uuid.UUID, consent_version_id: uuid.UUID
    ) -> Consent | None:
        result = await self.db.execute(
            select(Consent).where(
                Consent.user_id == user_id,
                Consent.consent_version_id == consent_version_id,
            )
        )
        return result.scalar_one_or_none()

    async def get_latest_by_user(self, user_id: uuid.UUID) -> Consent | None:
        """El último consentimiento de la persona, revocado o no (`LATEST_CONSENT_ORDER`)."""
        result = await self.db.execute(
            select(Consent)
            .where(Consent.user_id == user_id)
            .order_by(*LATEST_CONSENT_ORDER)
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(
        self, user_id: uuid.UUID, consent_version_id: uuid.UUID, scope: str
    ) -> Consent:
        """Insert a new consent row. Does NOT commit (per D-12).

        The caller (`ConsentService`) bundles this with the matching
        `audit_log_action` and commits both atomically — so if the audit
        write fails, the consent never persists either, and we preserve the
        invariant that every consent change has its audit trail.
        """
        consent = Consent(
            user_id=user_id, consent_version_id=consent_version_id, scope=scope
        )
        self.db.add(consent)
        await self.db.flush()
        await self.db.refresh(consent)
        return consent

    async def update(self, consent: Consent, **kwargs: object) -> Consent:
        """Update consent fields in place. Does NOT commit (per D-12)."""
        for key, value in kwargs.items():
            setattr(consent, key, value)
        await self.db.flush()
        await self.db.refresh(consent)
        return consent
