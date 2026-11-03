"""Who enters the thesis: the research-eligibility rule, in one place.

Per the Consentimiento Informado v1.0 (Ley 1581/2012), users opt into one
of two scopes when accepting consent:

- ``solo_uso``: their data only powers the system they're using; it does
  NOT enter aggregated analytics, dashboards, or CSV exports tied to the
  research/thesis.
- ``uso_mejora_anon``: in addition to operating the system, their
  *anonymized* data may be used to improve the service and inform the
  research (Fase 8.1).

Until this rule landed, the scope choice was decorative — every admin
metric pulled from the full user table regardless of scope, which means a
user who explicitly chose ``solo_uso`` still saw their check-ins flow into
``metrics_wellbeing``, their survey scores into the study tab, etc. That
breaks the purpose-limitation principle of Ley 1581/2012. (The study tab and
the tables behind it were retired on 2026-10-18, change ``retiro-del-estudio``.)

This repository is the single source of truth for "who is research-eligible"
(change ``capas-y-transacciones``, decision 3, 2026-11-03: it lived in
``services/consent_eligibility.py`` until then, a read with a privacy rule
outside ``repositories/``). ``AdminMetricsService`` receives it through its
constructor and applies ``research_user_id_filter`` to every research query;
the two thesis scripts build it on their own session.
``tests/test_superficies_de_investigacion.py`` checks, statement by statement,
that every research surface carries the filter, and that nobody else repeats
the query.

# Matrix of which surfaces use this filter

Filtered (research / thesis / dashboard aggregations):
- ``AdminMetricsService.metrics_usage / wellbeing / technical``
  (``wellbeing`` is only the session ratings since 2026-10-17: the admin
  panel no longer reads the check-in, change ``alcances-del-admin``)
- ``AdminMetricsService.export_csv`` (``usage`` and ``technical``; there is
  no ``wellbeing`` or ``study`` CSV any more)
- ``AdminMetricsService.dashboard_kpis`` (sessions_per_day_30d,
  latency_per_day_30d, rating_avg_30d)
- ``scripts/checkins_de_la_tesis.py`` and
  ``scripts/cifras_de_seguridad_de_la_tesis.py``: the thesis' check-ins and
  safety figures, once, at the close of the study

NOT filtered (operational / legal safety surfaces that must include
everyone regardless of consent scope):
- ``audit_logs`` (legal requirement to log every action)
- ``safety_events`` (required by SOS protocol — see also D-14)
- ``AdminMetricsService.metrics_safety`` and its CSV (``export_csv`` with
  ``tab="safety"``), since 2026-10-13 (change ``eventos-sueltos``, PO
  decision 33). They used to filter, and the filter applied to past events:
  whoever entered or left the eligible set (a consent change, a deleted
  account, a clinical role granted by the admin) made all of their events
  appear or vanish at once, and two exports told which ones were theirs.
  The thesis' safety figures, which do filter, come from
  ``scripts/cifras_de_seguridad_de_la_tesis.py``, once, at the close.
- ``message_reports`` admin queue (legal triage)
- Dashboard "what's happening now" KPIs: ``total_users``,
  ``users_new_this_week``, ``sessions_today``, ``safety_events_today``,
  ``safety_events_active``, ``reports_pending``, ``latency_avg_ms``,
  ``safety_events_by_type_30d``, ``guardrails_activations_14d``,
  ``last_5_safety_events``
- The user's own chat history (it's their session; consent governs
  research use, not operational delivery)
"""

from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.consent import Consent
from app.models.user import User
from app.repositories.consent_repository import LATEST_CONSENT_ORDER

# Sentinel scope value that opts the user into research/analytics use.
# Mirrors ``ConsentScope.uso_mejora_anon`` in schemas/consent.py and the
# CHECK constraint ``chk_consents_scope`` on the consents table.
RESEARCH_SCOPE = "uso_mejora_anon"


class ResearchEligibilityRepository:
    """The research-eligible user ids, read once per instance (one instance per request).

    ``None`` in the cache means "not yet loaded"; an empty tuple means "no
    eligible users" and is intentionally distinct, so a request with nobody
    eligible doesn't query again.

    The cache is a tuple and every call hands out a fresh list built from it
    (finding 7 of the ``capas-y-transacciones`` code review, 2026-11-03):
    the first version returned the cached list itself, so a caller that
    appended to it or cleared it changed who is "in the thesis" for every
    surface computed afterwards in the same request.
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self._eligible_ids: tuple[uuid.UUID, ...] | None = None

    async def eligible_user_ids(self) -> list[uuid.UUID]:
        """Return the user_ids whose *latest active* consent has research scope.

        "Latest active" means: most recent ``accepted_at`` among rows where
        ``revoked_at IS NULL``, and of two with the same ``accepted_at``, the
        one with the larger ``id`` — the single rule of "the latest consent",
        ``LATEST_CONSENT_ORDER`` in ``consent_repository.py``, the same one the
        student's access and the admin panel use (third code review,
        2026-10-18). A user with multiple historical consents (because the
        document was republished and they re-accepted) is represented by the
        newest non-revoked row.

        Returns an empty list if nobody qualifies. Callers that filter
        ``User.id.in_(eligible_ids)`` will then return empty result sets,
        which is semantically correct — no consenting users means no
        research data to surface.

        The query runs once per instance: a single dashboard load asks for the
        filter on several surfaces and the base receives one eligibility query
        (``tests/test_superficies_de_investigacion.py``).

        Why the window function:
        A user can in principle have multiple non-revoked consents (one per
        consent_version they accepted historically). The UNIQUE constraint
        ``uq_consents_user_version`` keeps each (user, version) pair unique,
        but doesn't restrict to one row per user. ROW_NUMBER per user
        ordered by ``LATEST_CONSENT_ORDER`` picks the "current" consent, and we
        only count the user if THAT row has scope == 'uso_mejora_anon'.
        Without this, a user who downgraded from research scope to
        ``solo_uso`` would still be eligible because their older
        ``uso_mejora_anon`` row would match.

        Behavior across consent-version transitions (intentional)
        --------------------------------------------------------
        This rule does NOT require the user's latest consent to point at
        the CURRENTLY ACTIVE ``consent_version``. It only requires that the
        latest non-revoked row has ``scope='uso_mejora_anon'``. The reason
        is operational: when the admin publishes a new version (v2.0), every
        user is asked to re-accept on next login, but in the meantime their
        previously accepted v1.0 row is still in effect — Mabel cannot
        pretend the user has no consent at all until they re-sign. So we
        surface them as "research-eligible" while their previously-chosen
        scope is still valid; the moment they re-accept (or revoke) the
        decision updates and propagates everywhere.

        Truth table:

        | Last non-revoked consent | Active version? | Latest scope        | Eligible? |
        |--------------------------|-----------------|---------------------|-----------|
        | v1.0                     | v1.0 active     | uso_mejora_anon     | YES       |
        | v1.0                     | v2.0 active     | uso_mejora_anon     | YES       |
        | v1.0 + v2.0 (re-signed)  | v2.0 active     | uso_mejora_anon     | YES       |
        | v1.0 + v2.0 (re-signed)  | v2.0 active     | solo_uso            | NO        |
        | v1.0                     | v1.0 active     | solo_uso            | NO        |
        | (all revoked or none)    | any             | n/a                 | NO        |

        Practical consequence: publishing a new consent version does NOT
        "blank" the admin metrics dashboard. Existing users keep contributing
        under their previously chosen scope until they explicitly change it.
        """
        if self._eligible_ids is not None:
            return list(self._eligible_ids)

        row_number = (
            func.row_number()
            .over(
                partition_by=Consent.user_id,
                order_by=LATEST_CONSENT_ORDER,
            )
            .label("rn")
        )

        latest_consent_sq = (
            select(
                Consent.user_id.label("user_id"),
                Consent.scope.label("scope"),
                row_number,
            )
            .where(Consent.revoked_at.is_(None))
            .subquery()
        )

        # Defensive role guard: even if a row in `consents` accidentally
        # belongs to staff (e.g. a historic registration through the normal
        # student flow, or a future SQL edit), we keep them out of research
        # datasets. Operators of the system are NEVER part of the study
        # cohort by definition. Belt-and-suspenders on top of the operational
        # rule that staff shouldn't have consent rows in the first place.
        #
        # Why an inclusion list (`role == "student"`) and not an exclusion
        # one: this was `role != "admin"`, which was only correct while
        # `admin` was the ONLY non-student role. Migration 014 broke that
        # premise — a student account promoted to `clinical_reviewer` keeps
        # its consent rows, is no longer `"admin"`, and would have sailed
        # through the exclusion filter straight into the thesis aggregations
        # as if it were a participant. Asserting what we actually require
        # (the participant IS a student) cannot be outgrown the same way:
        # every role created from here on is excluded by default, and
        # admitting one becomes a deliberate edit instead of a forgotten one.
        stmt = (
            select(latest_consent_sq.c.user_id)
            .join(User, User.id == latest_consent_sq.c.user_id)
            .where(
                latest_consent_sq.c.rn == 1,
                latest_consent_sq.c.scope == RESEARCH_SCOPE,
                User.role == "student",
            )
        )
        result = await self.db.execute(stmt)
        self._eligible_ids = tuple(row[0] for row in result.all())
        return list(self._eligible_ids)

    async def research_user_id_filter(self, user_id_col):
        """Return an ``in_`` predicate against any user_id column.

        Lets callers without a ``User`` join still apply the eligibility
        constraint (e.g. queries on ``SessionModel`` that only need
        ``SessionModel.user_id``). Same empty-list semantics.
        """
        return user_id_col.in_(await self.eligible_user_ids())
