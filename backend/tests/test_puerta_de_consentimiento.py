"""La puerta de consentimiento, y lo que promete revocarlo o apagar el historial.

Qué protege. Un estudiante sin consentimiento vigente no puede usar el
sistema (`require_consent`), revocar tiene que dejar de verdad el
consentimiento sin efecto, y quien eligió `solo_uso` y apaga el historial
tiene que ver sus conversaciones borradas, no escondidas. La auditoría del
2026-09-24 (CAL2-02) corrigió a la del 20, que había dado la puerta por
protegida: las pruebas de `require_consent` (`test_role_guards.py`) solo
comprobaban QUIÉN consulta la tabla, no que un estudiante sin
consentimiento reciba un 403. Con cualquiera de estas cuatro mutaciones
pasaban las 595 pruebas:

- `require_consent` consulta la base y deja pasar a todos;
- `get_consent_status` trata un consentimiento revocado como vigente;
- revocar no escribe `revoked_at`;
- `_scope_allows_retention` acepta `solo_uso`.

Cada garantía lleva su contraprueba: sin ella, una puerta que rechazara a
todo el mundo, o un servicio que nunca diera por vigente nada, también
pasaría en verde.

Montaje. Sin base de datos. La puerta es la real con el cálculo del estado
sustituido (el cálculo tiene sus propias pruebas más abajo); el servicio de
consentimiento es el real con repositorios falsos; `HistoryService` es el
real con una sesión que tiene una conversación guardada y registra cada
sentencia, para comprobar si se ejecutó un DELETE o un UPDATE sobre
`sessions`, y no solo la etiqueta del resultado.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy.sql.dml import Delete, Update

from app.middleware.auth import require_consent
from app.models.consent import Consent
from app.models.consent_version import ConsentVersion
from app.schemas.consent import ConsentStatusResponse
from app.services.consent_service import ConsentService
from app.services.history_service import HistoryService
from tests.support import FakeAsyncSession, make_user

ESTADOS_NO_VIGENTES = ["no_consent", "revoked", "new_version_required"]


def version() -> ConsentVersion:
    return ConsentVersion(id=uuid.uuid4(), version="v3.0", title="Consentimiento", body="…", status="active")


def consentimiento(user_id: uuid.UUID, version_id: uuid.UUID, *, revocado: bool = False) -> Consent:
    return Consent(
        id=uuid.uuid4(),
        user_id=user_id,
        scope="uso_investigacion",
        accepted_at=datetime.now(UTC),
        revoked_at=datetime.now(UTC) if revocado else None,
        consent_version_id=version_id,
    )


class _Versiones:
    def __init__(self, activa: ConsentVersion) -> None:
        self.activa = activa

    async def get_active(self) -> ConsentVersion:
        return self.activa


class _Consentimientos:
    def __init__(self, fila: Consent) -> None:
        self.fila = fila

    async def get_latest_by_user(self, user_id):
        return self.fila

    async def get_by_user_and_version(self, user_id, version_id):
        return self.fila

    async def update(self, obj, **cambios):
        for campo, valor in cambios.items():
            setattr(obj, campo, valor)
        return obj


def servicio_con(fila: Consent, activa: ConsentVersion, db: FakeAsyncSession | None = None) -> ConsentService:
    return ConsentService(_Consentimientos(fila), _Versiones(activa), db=db or FakeAsyncSession())


class TestLaPuerta:
    @pytest.mark.parametrize("estado", ESTADOS_NO_VIGENTES)
    async def test_require_consent_rechaza_cada_estado_distinto_de_ok(self, monkeypatch, estado):
        async def estado_fijo(self, user_id):
            return ConsentStatusResponse(status=estado)

        monkeypatch.setattr(ConsentService, "get_consent_status", estado_fijo)

        try:
            await require_consent(current_user=make_user(role="student"), db=FakeAsyncSession())
        except HTTPException as error:
            assert error.status_code == 403
            assert error.detail["consent_status"] == estado
        else:
            pytest.fail(f"un estudiante con consentimiento «{estado}» pasó la puerta")

    async def test_con_consentimiento_vigente_pasa(self, monkeypatch):
        async def vigente(self, user_id):
            return ConsentStatusResponse(status="ok", scope="uso_investigacion")

        monkeypatch.setattr(ConsentService, "get_consent_status", vigente)
        alumno = make_user(role="student")

        assert await require_consent(current_user=alumno, db=FakeAsyncSession()) is alumno


class TestElEstado:
    async def test_un_consentimiento_revocado_no_esta_vigente(self):
        activa, alumno = version(), make_user()
        servicio = servicio_con(consentimiento(alumno.id, activa.id, revocado=True), activa)

        estado = await servicio.get_consent_status(alumno.id)

        assert estado.status != "ok", "un consentimiento revocado se dio por vigente"
        assert estado.status == "revoked"

    async def test_sin_revocar_esta_vigente(self):
        activa, alumno = version(), make_user()
        servicio = servicio_con(consentimiento(alumno.id, activa.id), activa)

        assert (await servicio.get_consent_status(alumno.id)).status == "ok"

    async def test_el_de_una_version_anterior_pide_la_nueva(self):
        """SEG3-04 (auditoría del 2026-09-27): nada lo comprobaba. El día que
        se publique otra versión del consentimiento, una regresión aquí dejaría
        seguir a todo el mundo con el texto viejo, sin volver a aceptar."""
        activa, alumno = version(), make_user()
        anterior = uuid.uuid4()
        servicio = servicio_con(consentimiento(alumno.id, anterior), activa)

        estado = await servicio.get_consent_status(alumno.id)

        assert estado.status != "ok", "un consentimiento de otra versión se dio por vigente"
        assert estado.status == "new_version_required"
        assert estado.new_version == activa.version, "no dice cuál es la versión que hay que aceptar"

    async def test_revocado_y_de_una_version_anterior_sigue_siendo_revocado(self):
        # El orden importa: quien revocó no «tiene una versión pendiente», no tiene
        # consentimiento. La pantalla que ve es distinta.
        activa, alumno = version(), make_user()
        servicio = servicio_con(consentimiento(alumno.id, uuid.uuid4(), revocado=True), activa)

        assert (await servicio.get_consent_status(alumno.id)).status == "revoked"


class TestRevocar:
    async def test_revocar_escribe_revoked_at(self):
        activa, alumno = version(), make_user()
        fila = consentimiento(alumno.id, activa.id)
        db = FakeAsyncSession()

        respuesta = await servicio_con(fila, activa, db).patch_consent(alumno.id, action="revoke")

        assert fila.revoked_at is not None, "revocar no escribió revoked_at"
        assert respuesta.revoked_at is not None
        assert "consent_revoked" in db.audit_actions


class _SesionDeHistorial:
    """Un estudiante con una conversación guardada; registra cada sentencia.

    Tiene que devolver al menos una sesión: con ninguna,
    `apply_history_toggle_off` sale antes del DELETE (`if not session_ids`) y
    la prueba solo comprobaría la etiqueta `behavior`, no que se borre. Así
    estaba hasta la revisión del 2026-09-25.
    """

    def __init__(self) -> None:
        self.sentencias: list = []

    async def execute(self, stmt):
        self.sentencias.append(stmt)
        if isinstance(stmt, (Delete, Update)):
            return SimpleNamespace(rowcount=1)
        if "count(" in str(stmt).lower():
            return SimpleNamespace(scalar=lambda: 3)
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: [uuid.uuid4()]))

    async def flush(self) -> None:
        return None

    def sobre_sessions(self, tipo) -> list:
        return [s for s in self.sentencias if isinstance(s, tipo) and s.table.name == "sessions"]


class TestRetencion:
    def test_solo_uso_no_retiene_el_historial(self):
        assert HistoryService._scope_allows_retention("solo_uso") is False, "«solo_uso» autorizó retener el historial"
        assert HistoryService._scope_allows_retention(None) is False
        assert HistoryService._scope_allows_retention("uso_investigacion") is True

    @pytest.mark.parametrize(
        ("alcance", "se_borra"),
        [("solo_uso", True), (None, True), ("uso_mejora_anon", False), ("uso_investigacion", False)],
    )
    async def test_apagar_el_historial_borra_u_oculta_segun_el_alcance(self, monkeypatch, alcance, se_borra):
        """El cableado: con `solo_uso` se BORRA de verdad (DELETE), no se esconde."""

        async def alcance_fijo(self, user_id):
            return alcance

        monkeypatch.setattr(HistoryService, "_get_active_scope", alcance_fijo)
        db = _SesionDeHistorial()

        resultado = await HistoryService(db).apply_history_toggle_off(uuid.uuid4())

        if se_borra:
            assert db.sobre_sessions(Delete), (
                f"con el alcance «{alcance}» no se ejecutó ningún DELETE sobre sessions "
                f"(el resultado dice «{resultado['behavior']}»)"
            )
            assert not db.sobre_sessions(Update), f"con el alcance «{alcance}» se ocultó en vez de borrar"
            assert resultado["behavior"] == "hard_delete"
        else:
            assert db.sobre_sessions(Update), f"con el alcance «{alcance}» no se ocultó nada"
            assert not db.sobre_sessions(Delete), (
                f"con el alcance «{alcance}» se BORRÓ un historial que el consentimiento permite conservar"
            )
            assert resultado["behavior"] == "soft_hide"
