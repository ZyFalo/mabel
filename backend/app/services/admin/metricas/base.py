"""Lo que comparten las superficies de Métricas: la sesión y la regla de quién entra en la tesis."""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.research_eligibility_repository import ResearchEligibilityRepository


class SuperficieDeMetricas:
    def __init__(self, db: AsyncSession, eligibility: ResearchEligibilityRepository | None = None) -> None:
        self.db = db
        # Who enters the thesis: the rule lives in a repository (change
        # `capas-y-transacciones`, decision 3, 2026-11-03; until then it lived
        # in the module `services/consent_eligibility` and its cache here). One
        # instance per request, so a dashboard load that asks for the filter on
        # several surfaces fires a single eligibility query.
        self.eligibility = eligibility or ResearchEligibilityRepository(db)
