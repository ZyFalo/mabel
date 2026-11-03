"""Admin Config service — Capability 5 (admin-config-audit).

Validates system_config payloads per key, orchestrates consent_version
lifecycle (draft -> active, archive previous), describes the declared LLM
engines (`services/llm/motores.py`) and exposes a lightweight ping of the
active one for the admin config page (#30).

Per D-12 (atomicity), service methods MAY flush but never commit — the
router performs the single commit after writing the audit log row.
"""

from __future__ import annotations

import re
import time as _time
import uuid
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.centinelas import VERSION_ALREADY_EXISTS
from app.models.consent_version import ConsentVersion
from app.models.system_config import SystemConfig
from app.repositories.system_config_repository import SystemConfigRepository

# --- Validation helpers (raise ValueError("INVALID_VALUE: <reason>")) ---


# Teléfonos de las líneas de crisis: tres dígitos, o de siete a doce.
#
# Los tres dígitos existen porque el prompt del modelo nombra la «Línea
# 123, Línea 106, Línea 155» (`app/services/llm/prompts.py:53-55`), y con
# el mínimo de siete ninguna de las tres se podía guardar en
# `sos_hotline_numbers`: Mabel le decía a un estudiante «llama a la 123» y
# el panel SOS no tenía esa línea. El panel tiene que poder contener lo que
# Mabel nombra; es la única forma de que las dos cosas no se contradigan.
#
# El hueco de 4 a 6 dígitos se rechaza a propósito: en Colombia no hay
# números de esa longitud, así que ahí no cae ninguna línea real — cae la
# errata (un dígito de más al teclear «123», uno de menos al pegar un fijo).
#
# Es la misma regla que el panel SOS y el editor del frontend
# (`frontend/src/utils/lineasMarcables.ts`), y las dos suites recorren la misma
# tabla de casos (`TestReglaMarcable` en `tests/test_lineas_de_crisis_en_el_prompt.py`).
# `re.ASCII` porque en Python `\d` casa también con dígitos de otras
# escrituras («１２３», «١٠٦»): se guardaban, Mabel los nombraba y el panel SOS
# no los enseñaba, porque un enlace `tel:` solo marca 0-9.
_PHONE_RE = re.compile(r"^(\d{3}|\d{7,12})$", re.ASCII)

# Un nombre vacío es también uno hecho solo de espacios, con la misma definición
# que al leer (`_recortar` en `app/services/chat/lineas_de_crisis.py` y `recortar` en el
# panel SOS): la unión de lo que Python y JavaScript consideran espacio. Con
# `strip()` a secas, un nombre de solo U+FEFF se guardaba, el chat lo usaba y el
# panel lo descartaba (validación de ⑦, C6).
_BORDES_EN_BLANCO_RE = re.compile(r"^[\s\ufeff]+|[\s\ufeff]+$")

# Longitud mínima del cuerpo de un consentimiento para poder PUBLICARLO.
# El porqué, con el caso real que lo motivó, está en
# `publish_consent_version`.
MIN_CONSENT_BODY_CHARS = 500

# Marcadores sin rellenar del tipo `[NOMBRE DEL INVESTIGADOR]`. Exige
# MAYÚSCULAS y cuatro caracteres como mínimo a propósito; el porqué, con el
# caso real que lo motivó, está en `publish_consent_version`.
_PLACEHOLDER_RE = re.compile(r"\[[A-ZÁÉÍÓÚÑ0-9 º.,·-]{4,}\]")


def _invalid(reason: str) -> None:
    raise ValueError(f"INVALID_VALUE: {reason}")


def validate_sos_hotline_numbers(value: Any) -> None:
    if not isinstance(value, list):
        _invalid("sos_hotline_numbers debe ser una lista")
    for idx, entry in enumerate(value):
        if not isinstance(entry, dict):
            _invalid(f"entry[{idx}] debe ser un objeto con name y number")
        name = entry.get("name")
        number = entry.get("number")
        if not isinstance(name, str) or not _BORDES_EN_BLANCO_RE.sub("", name):
            _invalid(f"entry[{idx}].name debe ser un texto no vacío")
        if not isinstance(number, str) or not _PHONE_RE.fullmatch(number):
            _invalid(
                f"entry[{idx}].number debe ser una línea corta de 3 dígitos "
                "(123, 106, 141, 155) o un número de 7 a 12 dígitos, sin "
                "espacios, signos ni prefijo internacional"
            )


def validate_safety_keywords(value: Any) -> None:
    """Validate the safety_keywords payload.

    Shape (current): `list[{keyword: str, critical: bool}]`. Every entry
    is an object with a non-empty lowercase keyword and an explicit
    critical flag. Critical entries force severity=5 in
    `guardrails_service._analyze` (auto-SOS). Non-critical entries
    accumulate +1 each, capped at 4.

    Legacy shape (`list[str]`) is also accepted for backwards
    compatibility — converted on read by the repository to all entries
    with `critical=False`. We don't ACCEPT writes in the legacy shape:
    admins always send the structured form from the UI.
    """
    if not isinstance(value, list):
        _invalid("safety_keywords debe ser una lista")
    # Safety floor: refuse to persist a list with zero critical entries.
    # Without at least one critical keyword, `_analyze` can never produce
    # severity=5 → the auto-SOS panel never opens for ideation. Pre-2026-05-23
    # the code had a hardcoded `CRITICAL_KEYWORDS` set as defense-in-depth;
    # we removed it to make the vocabulary 100% admin-managed, but that
    # turned a misclick (delete-all + Save) into a silent safety regression
    # for a mental-health product. This floor is the bare minimum guard:
    # the admin is welcome to curate the list, just not to leave it empty
    # or strip ALL critical flags.
    if len(value) == 0:
        _invalid(
            "safety_keywords no puede estar vacía. Debe contener al menos "
            "una entrada con critical=true para que la detección automática "
            "de ideación siga activa."
        )
    seen: set[str] = set()
    critical_count = 0
    for idx, entry in enumerate(value):
        if not isinstance(entry, dict):
            _invalid(f"keyword[{idx}] debe ser un objeto {{keyword: texto, critical: booleano}}")
        kw = entry.get("keyword")
        critical = entry.get("critical")
        if not isinstance(kw, str) or not kw:
            _invalid(f"keyword[{idx}].keyword debe ser un texto no vacío")
        if kw != kw.lower():
            _invalid(f"keyword[{idx}].keyword debe estar en minúsculas")
        if not isinstance(critical, bool):
            _invalid(f"keyword[{idx}].critical debe ser un booleano")
        if kw in seen:
            _invalid(f"palabra clave duplicada '{kw}'")
        seen.add(kw)
        if critical:
            critical_count += 1
    if critical_count == 0:
        _invalid(
            "Debe haber al menos una palabra clave con critical=true. "
            "Estas son las que disparan el panel SOS automáticamente "
            "ante ideación (severidad 5)."
        )


def validate_sos_severity_threshold(value: Any) -> None:
    # bool is a subclass of int in Python — reject it explicitly.
    if isinstance(value, bool) or not isinstance(value, int):
        _invalid("sos_severity_threshold debe ser un número entero")
    if not (1 <= value <= 5):
        _invalid("sos_severity_threshold debe estar entre 1 y 5")


def validate_guardrails_enabled(value: Any) -> None:
    if not isinstance(value, bool):
        _invalid("guardrails_enabled debe ser un booleano")


def validate_llm_provider_active(value: Any) -> None:
    """Solo el id de una ficha declarada (`services/llm/motores.py`).

    Un motor que nadie declaró no tendría adaptador, prompt ni ajustes. Los
    alias (`openai_compat`, `gemini_native`) se aceptan al LEER la base, por
    compatibilidad, pero el panel escribe siempre un id.
    """
    from app.services.llm.motores import ficha, ids_declarados

    ids = ids_declarados()
    if not isinstance(value, str) or value not in ids:
        _invalid("llm_provider_active debe ser uno de los motores declarados: " + ", ".join(ids))
    # Uno al que le falta algo en este servidor no respondería (2026-10-18).
    elegido = ficha(value)
    falta = elegido.lo_que_falta() if elegido else None
    if falta:
        _invalid(f"«{elegido.nombre}» no está configurado en este servidor: falta {falta}.")


def validate_study_lock_enabled(value: Any) -> None:
    if not isinstance(value, bool):
        _invalid("study_lock_enabled debe ser un booleano")


_VALIDATORS = {
    "sos_hotline_numbers": validate_sos_hotline_numbers,
    "safety_keywords": validate_safety_keywords,
    "sos_severity_threshold": validate_sos_severity_threshold,
    "guardrails_enabled": validate_guardrails_enabled,
    "study_lock_enabled": validate_study_lock_enabled,
    "llm_provider_active": validate_llm_provider_active,
}


def validate_config_value(key: str, value: Any) -> None:
    """Dispatch to the per-key validator. Unknown keys are rejected up-stream."""
    validator = _VALIDATORS.get(key)
    if validator is None:
        # Caller should have returned 404 first; defensive fallback.
        _invalid(f"clave desconocida '{key}'")
    validator(value)


class AdminConfigService:
    def __init__(self, db: AsyncSession) -> None:
        self.db = db
        self.repo = SystemConfigRepository(db)

    async def list_config(self) -> list[SystemConfig]:
        return await self.repo.list_all()

    async def get_current_value(self, key: str) -> Any:
        row = await self.repo.get_row(key)
        if row is None:
            raise ValueError("KEY_NOT_FOUND")
        return row.value

    async def update_config(self, key: str, new_value: Any) -> SystemConfig:
        """Validate then update. Does NOT commit (router commits with audit log)."""
        validate_config_value(key, new_value)
        return await self.repo.update_value(key, new_value)

    # --- Consent versions ---

    async def create_consent_version(self, version: str, title: str, body: str) -> ConsentVersion:
        """Crea un borrador.

        Raises:
          ValueError("VERSION_ALREADY_EXISTS") si ya hay una versión con ese número.
            `consent_versions.version` es UNIQUE, y la que decide es la base y no una
            consulta previa: dos altas a la vez con el mismo número pasan las dos una
            consulta, y solo la restricción las separa (como el alta de revisión clínica
            con el correo repetido, `AdminUsersService.create_clinical_reviewer`). Sin
            esta traducción el `IntegrityError` salía de la ruta como un 500 sin explicación.
            Se deshace el `flush` fallido; la ruta lo responde con un 409.
        """
        row = ConsentVersion(version=version, title=title, body=body, status="draft")
        self.db.add(row)
        try:
            await self.db.flush()
        except IntegrityError:
            # La única restricción que un borrador nuevo puede violar es la del número
            # (`status` nace `draft` y `created_by` admite NULL).
            await self.db.rollback()
            raise ValueError(VERSION_ALREADY_EXISTS) from None
        await self.db.refresh(row)
        return row

    async def delete_consent_version_draft(self, version_id: uuid.UUID) -> SimpleNamespace:
        """Delete a consent_version that is still in 'draft' status.

        Active and archived versions are NEVER deletable: they're part
        of the legal trail. A draft, however, never reached any user —
        deleting it is just discarding an abandoned admin edit.

        Returns a SNAPSHOT (`SimpleNamespace`, NOT an ORM instance) of
        the deleted row so the caller can audit-log identifying info
        (version string + title) after the row is gone. Using a plain
        namespace instead of a transient `ConsentVersion(id=...)` avoids
        a latent SQLAlchemy identity-map collision: constructing a new
        ORM instance with the same primary key as a row being deleted
        in the same session works today by accident, but any future
        event listener / cascade / refactor that touches the snapshot
        could re-attach it and either raise IntegrityError on flush or
        silently resurrect the draft. Plain namespace is safer because
        SQLAlchemy never tracks it.

        Raises:
          ValueError("VERSION_NOT_FOUND") if the id does not exist.
          ValueError("NOT_DRAFT") if the row is active or archived.
          ValueError("HAS_REFERENCES") if a `consents` row references
            this version (race: another admin published it between our
            SELECT and our DELETE). The FK is ON DELETE RESTRICT so
            Postgres rejects the delete; we translate to a structured
            error the router maps to HTTP 409.
        """
        target_result = await self.db.execute(select(ConsentVersion).where(ConsentVersion.id == version_id))
        target = target_result.scalar_one_or_none()
        if target is None:
            raise ValueError("VERSION_NOT_FOUND")
        if target.status != "draft":
            raise ValueError("NOT_DRAFT")

        # Snapshot BEFORE delete — pure data, not bound to the session.
        snapshot = SimpleNamespace(
            id=target.id,
            version=target.version,
            title=target.title,
            body=target.body,
            status=target.status,
        )
        await self.db.delete(target)
        try:
            await self.db.flush()
        except IntegrityError as e:
            # FK RESTRICT from consents.consent_version_id. Concurrent
            # publish followed by user acceptance is the only realistic
            # path to trigger this since drafts are unreachable to
            # students. Rollback the pending delete and let the router
            # map to HTTP 409 with a helpful message.
            await self.db.rollback()
            raise ValueError("HAS_REFERENCES") from e
        return snapshot

    async def publish_consent_version(self, version_id: uuid.UUID) -> ConsentVersion:
        """Atomically archive the current active and promote `version_id` to active.

        Raises:
          ValueError("VERSION_NOT_FOUND") if the id does not exist.
          ValueError("ALREADY_ACTIVE") if the row is already active.
          ValueError("BODY_TOO_SHORT") if the body cannot be a real consent.
        """
        target_result = await self.db.execute(select(ConsentVersion).where(ConsentVersion.id == version_id))
        target = target_result.scalar_one_or_none()
        if target is None:
            raise ValueError("VERSION_NOT_FOUND")
        if target.status == "active":
            raise ValueError("ALREADY_ACTIVE")
        # Publicar es el acto que convierte un borrador en el instrumento
        # legal que firman los estudiantes. No es teoría: el 2026-09-14 se
        # descubrió que la versión ACTIVA en producción era `v2.0`, cuyo
        # cuerpo entero decía «bla bl bla» — diez caracteres —, mientras el
        # documento real de 1.678 caracteres estaba archivado. Seis personas
        # lo habían firmado, la última ese mismo día, y diez de los doce
        # consentimientos vigentes autorizaban uso investigativo.
        #
        # Un consentimiento informado bajo Ley 1581/2012 y Resolución
        # 8430/1993 tiene que nombrar al responsable, la finalidad, los
        # derechos del titular, la retención y un contacto. Eso no cabe en
        # menos de 500 caracteres, así que por debajo de ese umbral lo que
        # hay es un marcador de posición, no un consentimiento.
        #
        # Los borradores siguen siendo libres: esto solo cierra la puerta de
        # publicar. Si alguna vez hace falta publicar algo más corto, que
        # sea una decisión consciente que pase por cambiar esta constante.
        if len((target.body or "").strip()) < MIN_CONSENT_BODY_CHARS:
            raise ValueError("BODY_TOO_SHORT")

        # Un consentimiento largo también puede estar sin terminar. El
        # borrador v3.0 que hay HOY en producción dice «Investigador
        # principal: [NOMBRE DEL INVESTIGADOR]», «aprobado mediante [ACTA
        # N.º Y FECHA]» y «escriba a [CORREO DEL COMITÉ DE ÉTICA]». Mide
        # más de 900 caracteres, así que `MIN_CONSENT_BODY_CHARS` lo deja
        # pasar entero: el defecto que puede llegar a producción no es un
        # consentimiento corto, es uno largo con huecos. Y uno que no
        # nombra al responsable del tratamiento ni deja un contacto real
        # incumple la Ley 1581/2012 igual que uno de diez caracteres.
        #
        # El patrón pide MAYÚSCULAS y un mínimo de cuatro caracteres a
        # propósito: un texto legítimo puede llevar «[sic]» o una nota
        # «[1]», y ninguna de las dos es un hueco sin rellenar.
        marcadores = _PLACEHOLDER_RE.findall(target.body or "")
        if marcadores:
            # El error NOMBRA los marcadores encontrados: el admin tiene
            # que poder ver cuáles le faltan sin releer a ojo mil
            # caracteres buscando corchetes. `dict.fromkeys` quita
            # repetidos conservando el orden de aparición.
            raise ValueError("HAS_PLACEHOLDERS: " + ", ".join(dict.fromkeys(marcadores)))

        now = datetime.now(UTC)
        # Archive any currently active row(s) — there should be at most one.
        await self.db.execute(update(ConsentVersion).where(ConsentVersion.status == "active").values(status="archived"))
        target.status = "active"
        target.published_at = now
        await self.db.flush()
        await self.db.refresh(target)
        return target

    # --- LLM ping (provider-agnostic) ---

    @staticmethod
    def _mask_api_key(raw: str) -> tuple[str, bool]:
        """Return (masked_form, is_configured).

        Mask: 6 bullets + last 4 chars. Keys shorter than 12 chars
        render as bullets-only — at that length, exposing 4 chars
        leaks too much (≥33% of the key). Threshold mirrors AWS/Stripe
        console conventions: real provider API keys are always far
        longer than this, so legitimate keys still show the suffix;
        only short placeholders / fixtures fall to bullets-only.
        """
        if not raw:
            return "(no configurada)", False
        if len(raw) < 12:
            return "●" * 6, True
        tail = raw[-4:]
        return f"●●●●●●{tail}", True

    @classmethod
    def _ficha_para_el_panel(cls, motor, activo: bool) -> dict:
        """Lo que declara una ficha, como lo ve el administrador.

        Cada valor que sale de una variable de entorno lleva el nombre de la
        variable (`*_env`), para que quien opera sepa dónde cambiarlo. La clave
        sale siempre enmascarada.
        """
        from app.services.llm.motores import DelEntorno

        def variable(dato) -> str | None:
            return dato.variable if isinstance(dato, DelEntorno) else None

        masked, configured = cls._mask_api_key(motor.clave_efectiva())
        return {
            "id": motor.id,
            "name": motor.nombre,
            "description": motor.descripcion,
            "active": activo,
            "adapter": motor.adaptador.value,
            "adapter_label": motor.adaptador.etiqueta,
            "base_url": motor.direccion_efectiva(),
            "base_url_env": variable(motor.direccion),
            "model": motor.modelo_efectivo(),
            "model_env": variable(motor.modelo),
            "api_key_env": [dato.variable for dato in motor.clave],
            "api_key_source": motor.variable_de_la_clave(),
            "api_key_masked": masked,
            "api_key_configured": configured,
            "timeout_ms": motor.tiempo_de_espera_efectivo_ms(),
            "timeout_env": variable(motor.tiempo_de_espera_ms),
            "cold_start_deadline_s": motor.plazo_del_arranque_en_frio_s,
            "max_tokens": motor.tope_de_respuesta,
            "title_max_tokens": motor.tope_del_titulo,
            "context_window": motor.ventana_de_contexto,
            "context_margin": motor.margen_de_la_ventana if motor.ventana_de_contexto is not None else None,
            "input_budget": motor.presupuesto_de_entrada,
            "reasoning_off": dict(motor.sin_razonamiento) if motor.sin_razonamiento else None,
            "fixed_prompt": motor.prompt_fijo,
            "system_prompt": motor.prompt,
            "health_url": motor.direccion_del_sondeo(),
            "banned_families": list(motor.familias_vetadas),
            "banned_companies": list(motor.empresas_vetadas),
            "warning_on_select": motor.aviso_al_elegirlo,
            # Lo que le falta en este servidor para responder; nulo si nada.
            "missing": motor.lo_que_falta(),
        }

    async def get_llm_info(self) -> dict:
        """Las fichas declaradas, la del motor activo y la última prueba.

        La sirve `GET /admin/llm-info`. Todo lo del motor activo sale de UNA
        ficha, la que resuelve `system_config.llm_provider_active` igual que el
        chat (el entorno es solo el respaldo). Hasta el 2026-10-17 el modelo salía
        de esa ficha y la dirección, el tiempo y la clave de `LLM_PROVIDER`: con la
        base en `gemini` y el entorno en `openai_compat`, el panel enseñaba el
        modelo de Gemini con la dirección y el tiempo de Modal (ARQ3-02). La última
        prueba se lee de `system_config.llm_last_test`, si existe.
        """
        from app.services.llm import ficha_activa
        from app.services.llm.motores import MOTORES

        activa = await ficha_activa(self.db)
        masked, configured = self._mask_api_key(activa.clave_efectiva())
        last_test_raw = await self.repo.get_value("llm_last_test")
        # Validate shape defensively: a malformed entry in BD shouldn't
        # crash the panel; just report `last_test=None`.
        last_test = None
        if isinstance(last_test_raw, dict) and {"at", "ok", "latency_ms"} <= last_test_raw.keys():
            last_test = last_test_raw

        return {
            "provider": activa.id,
            "base_url": activa.direccion_efectiva(),
            "model": activa.modelo_efectivo(),
            "api_key_masked": masked,
            "api_key_configured": configured,
            "timeout_ms": activa.tiempo_de_espera_efectivo_ms(),
            "last_test": last_test,
            "engines": [self._ficha_para_el_panel(motor, motor.id == activa.id) for motor in MOTORES],
        }

    async def _persist_last_test(self, payload: dict) -> None:
        """UPSERT the `llm_last_test` row in `system_config`.

        The first time the admin clicks "Probar conexión" the row
        doesn't exist; subsequent clicks UPDATE it. Done with an
        ON CONFLICT statement so we don't have to branch on existence.

        D-12 compliance: this method NEVER commits or rolls back the
        outer transaction (the router owns the single commit, where it
        also writes the audit_log row). The UPSERT is wrapped in a
        SAVEPOINT (`begin_nested`) so a flaky write here is isolated:
        if the INSERT fails, only the SAVEPOINT is rolled back and the
        parent transaction (carrying the eventual audit_log row) stays
        usable. Without the SAVEPOINT, a PG error would poison the
        session and the subsequent audit_log INSERT would fail too,
        leaving an admin action with no audit trail (Ley 1581 risk).

        F10: invalidates `repo._cache` after a successful UPSERT so any
        downstream read inside the same request sees the new payload
        instead of the pre-UPSERT cached value.
        """
        from sqlalchemy import text

        try:
            async with self.db.begin_nested():
                await self.db.execute(
                    text(
                        """
                        INSERT INTO system_config (key, value, description, updated_at)
                        VALUES (:key, CAST(:value AS jsonb), :description, now())
                        ON CONFLICT (key) DO UPDATE
                           SET value = EXCLUDED.value,
                               updated_at = now()
                        """
                    ),
                    {
                        "key": "llm_last_test",
                        "value": _json_dumps(payload),
                        "description": (
                            "Resultado de la ultima prueba de conexion LLM "
                            "(persistido para mostrar en /admin/config seccion 04)."
                        ),
                    },
                )
            # SAVEPOINT released successfully — invalidate cache so a
            # subsequent `repo.get_value('llm_last_test')` in the same
            # request returns the fresh payload (F10). Uses the
            # repository's public `invalidate()` method instead of
            # reaching into `_cache` directly so the contract holds if
            # the cache representation is ever refactored.
            self.repo.invalidate()
        except Exception as exc:  # noqa: BLE001 — telemetry write must never break the ping
            # SAVEPOINT auto-rolled back by the context manager; the
            # parent transaction is intact. We swallow so a flaky
            # telemetry write doesn't mask a successful ping result,
            # but we log the exception class so the failure is at
            # least observable in backend logs (otherwise a future
            # bug here would be invisible — chip just stops updating
            # with no signal anywhere).
            import logging

            logging.getLogger(__name__).warning(
                "llm_last_test UPSERT failed (rolled back to SAVEPOINT): %s",
                exc.__class__.__name__,
            )

    async def get_services_health(self) -> dict:
        """Return real status of each backend dependency for /admin/config #05.

        Probes (no side effects, no audit log):
          - DB: simple SELECT 1 against the active session.
          - LLM: surfaces `system_config.llm_last_test` (set by
            `ping_active_llm`); status="na" if no test has been run yet.
          - Voz: fila informativa. ASR/TTS corren en el navegador con la
            Web Speech API desde 2026-09; no hay dependencia de servidor.
          - Backend uptime: time since process start (informational).

        Each check returns {label, status, value, detail?}. The frontend
        renders them as table rows with a color dot per status.
        """
        from sqlalchemy import text

        services: list[dict] = []

        # --- DB ---
        try:
            await self.db.execute(text("SELECT 1"))
            services.append(
                {
                    "label": "Base de datos",
                    "status": "ok",
                    "value": "Conectada",
                    "detail": "PostgreSQL — SELECT 1 OK",
                }
            )
        except Exception as exc:  # noqa: BLE001
            services.append(
                {
                    "label": "Base de datos",
                    "status": "fail",
                    "value": "No disponible",
                    "detail": exc.__class__.__name__,
                }
            )

        # --- LLM (reuses the cached last_test from the LLM section) ---
        last_test_raw = await self.repo.get_value("llm_last_test")
        if isinstance(last_test_raw, dict) and "ok" in last_test_raw:
            ok = bool(last_test_raw.get("ok"))
            latency_ms = last_test_raw.get("latency_ms", "?")
            err = last_test_raw.get("error")
            services.append(
                {
                    "label": "Proveedor LLM",
                    "status": "ok" if ok else "fail",
                    "value": "Operativo" if ok else f"Error: {err or 'desconocido'}",
                    "detail": f"Última prueba: {latency_ms} ms · {last_test_raw.get('at', '?')}",
                }
            )
        else:
            services.append(
                {
                    "label": "Proveedor LLM",
                    "status": "na",
                    "value": "Sin pruebas previas",
                    "detail": "Pulsa 'Probar conexión' en la sección 04",
                }
            )

        # --- Voz (ASR/TTS en el navegador) ---
        # Desde 2026-09 la voz corre en el cliente con la Web Speech API
        # (SpeechRecognition + SpeechSynthesis). No hay binario ni modelo
        # de servidor que probar; la fila es informativa para que el admin
        # sepa por qué ya no aparecen Piper/Whisper aquí.
        services.append(
            {
                "label": "Voz (Web Speech API)",
                "status": "na",
                "value": "En el navegador del usuario",
                "detail": (
                    "ASR y TTS se ejecutan en el navegador del usuario; la "
                    "disponibilidad depende del navegador (Chrome/Edge/Safari). "
                    "En Chrome el reconocimiento usa el servicio remoto de Google "
                    "(el audio sale del dispositivo). Sin componente de servidor."
                ),
            }
        )

        # --- Uptime (process-level) ---
        # F7 fix: el `try/except NameError` que estaba aquí era código
        # muerto (el binding existe siempre tras import del módulo).
        # `_PROCESS_START_TS` se pinea ahora en `mark_process_started()`
        # vía el lifespan hook de FastAPI (ver app/main.py) en lugar de
        # depender del import time, que era frágil bajo cambios de
        # estructura (un re-import en tests / herramientas resetea el
        # singleton). Bajo `uvicorn --reload` el proceso entero se
        # reinicia, así que el reset ahí es honesto: el dev SÍ tiene
        # un proceso nuevo. Para uptime "real" del proceso habría que
        # depender de `psutil`, que evitamos para no inflar el bundle.
        uptime_seconds = _time.monotonic() - _PROCESS_START_TS
        services.append(
            {
                "label": "Uptime del backend",
                "status": "na",
                "value": _format_uptime(uptime_seconds),
                "detail": "Tiempo desde el último reinicio del proceso Python.",
            }
        )

        return {
            "checked_at": datetime.now(UTC),
            "services": services,
        }

    async def ping_active_llm(self) -> dict:
        """Lightweight liveness check against the active LLM engine.

        Resolves the active engine's ficha via the factory, whatever its
        adapter (`services/llm/motores.py`). Called `gemini_ping` until
        2026-10-17, from the days when Gemini was the only engine. The Admin
        Config UI label reads "Probar conexión".

        Privacy: only metadata (latency, model, error class) is returned —
        the prompt `"ping"` and the response text are NOT persisted or logged.

        After the request completes we UPSERT the result into
        `system_config.llm_last_test` so the panel can show
        last-success time + latency across reloads / restarts.
        """
        from app.services.llm import get_llm_provider

        # El modelo sale del mismo adaptador que se prueba (T-1), así que el
        # resultado nunca se atribuye a otro. Si ni siquiera se puede construir,
        # no hay modelo que atribuirle.
        model: str | None = None
        start = _time.monotonic()
        try:
            adapter, _ = await get_llm_provider(self.db)
            model = adapter.model_name
            collected_any = False
            # NOTE: gemini-2.5-* family burns ~50-200 reasoning tokens before
            # producing output. Cap at 256 so the ping reliably emits >=1 token
            # without bleeding latency. For lite/1.5 models this is overkill
            # but harmless.
            async for _chunk in adapter.generate_stream(
                messages=[{"role": "user", "content": "ping"}],
                system_prompt="",
                config={"max_output_tokens": 256, "temperature": 0.0},
            ):
                collected_any = True
                # We only need to confirm the stream produces *something*.
                break
            latency_ms = int((_time.monotonic() - start) * 1000)
            if not collected_any:
                result = {"ok": False, "latency_ms": latency_ms, "model": model, "error": "empty_response"}
            else:
                result = {"ok": True, "latency_ms": latency_ms, "model": model, "error": None}
        except Exception as exc:  # noqa: BLE001 — surface upstream error class only
            latency_ms = int((_time.monotonic() - start) * 1000)
            result = {"ok": False, "latency_ms": latency_ms, "model": model, "error": exc.__class__.__name__}

        # Persist the full snapshot for the panel. We include `model`
        # (F4 fix) so the chip can detect drift after an admin edits
        # `.env` and restarts: comparing `last_test.model` against
        # `llm_info.model` catches the case where the cached chip says
        # "Última prueba: OK" but the active model was swapped since.
        # Without the field the admin would falsely assume the new
        # model has been validated.
        last_test_payload = {
            "at": datetime.now(UTC).isoformat(),
            "ok": result["ok"],
            "latency_ms": result["latency_ms"],
            "model": model,
            "error": result["error"],
        }
        await self._persist_last_test(last_test_payload)
        # F8: return the persisted snapshot alongside the ping result
        # so the router can hand both to the frontend in one response —
        # no second GET /admin/llm-info roundtrip needed to refresh
        # the chip. The frontend hydrates `info.last_test` from this
        # field optimistically.
        return {**result, "last_test": last_test_payload}


def _json_dumps(payload: dict) -> str:
    """Local import-light JSON dumper used by `_persist_last_test`."""
    import json

    return json.dumps(payload)


# Set by `mark_process_started()` from the FastAPI lifespan startup
# hook (see app/main.py). Captured at lifespan time — NOT import time —
# so a stray re-import (test runners, tooling) doesn't reset it.
# Default value is the import-time monotonic so that calling
# `get_services_health` before lifespan completes never crashes; the
# real value is pinned right after the worker boots.
_PROCESS_START_TS: float = _time.monotonic()


def mark_process_started() -> None:
    """Pin the process start time. Call once from FastAPI lifespan.

    F7 fix: previously `_PROCESS_START_TS` relied on the module being
    imported exactly once per process — true in prod, fragile in dev
    and tests where re-imports can silently reset the "uptime since"
    anchor. The lifespan hook fires once per worker boot, which is
    what we actually want.
    """
    global _PROCESS_START_TS  # noqa: PLW0603 — explicit module-level singleton
    _PROCESS_START_TS = _time.monotonic()


def _format_uptime(seconds: float) -> str:
    """Human-readable duration: '4 h 12 min' / '3 d 5 h' / '47 s'."""
    s = max(0, int(seconds))
    if s < 60:
        return f"{s} s"
    m, s = divmod(s, 60)
    if m < 60:
        return f"{m} min {s} s"
    h, m = divmod(m, 60)
    if h < 24:
        return f"{h} h {m} min"
    d, h = divmod(h, 24)
    return f"{d} d {h} h"
