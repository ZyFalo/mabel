"""Importación de los instrumentos del estudio — fase 5 de la reforma del panel.

Los tres criterios de éxito de la tesis (SUS ≥ 70, tamaño del efecto ≥ 0,3 y
empatía ≥ 4/5 en el 80 % de los casos) se leen de `survey_responses` y
`empathy_ratings`. Hasta esta fase **ninguna de las dos tablas tenía un
endpoint que escribiera en ella**: la pestaña «Estudio» enseñaba ceros porque
no había por dónde meter los datos. Los tres instrumentos se recogen fuera de
la aplicación —dos encuestas y una rúbrica, rellenadas por personas en una
hoja de cálculo—, así que la vía de entrada es la misma para los tres: subir
el CSV, ver qué va a pasar, confirmar.

Contrato con el panel
---------------------
Un solo endpoint con dos modos y **sin estado intermedio**: el archivo se sube
dos veces, una con `dry_run=true` (previsualizar, no escribe nada) y otra con
`dry_run=false` (escribir). Son treinta filas: subirlas dos veces cuesta menos
que mantener archivos temporales o un «borrador de importación» en sesión que
se puede quedar colgado a medias.

Reglas que gobiernan la validación
----------------------------------
1. **Consentimiento primero.** `metrics_service._sus_scores`,
   `_wellbeing_pair_data` y `EmpathyRatingRepository.stats()` filtran por
   `research_user_id_filter`: solo cuentan los usuarios cuyo último
   consentimiento vigente tiene alcance `uso_mejora_anon`. Guardar la
   respuesta de alguien que no consintió sería escribir una fila que ninguna
   métrica va a leer — un dato perdido en silencio, y además tratado sin
   base legal (Ley 1581/2012, finalidad). Por eso esas filas se **rechazan
   diciéndolo**, en vez de guardarse para filtrarse después.
2. **El archivo se procesa entero.** No se para en el primer error: quien
   importa quiere arreglar los ocho problemas de una vez.
3. **Ningún fallo de validación es un 500.** Todo motivo de rechazo es texto
   en español que dice qué corregir.
4. **Todo o nada.** La escritura va en UNA transacción junto con la fila de
   bitácora (D-12).
5. **Re-importar corrige.** Chocar contra el UNIQUE no es un error: el caso
   normal es corregir un dato mal tecleado, así que se actualiza y el informe
   lo dice como `update`. Obligar a borrar a mano sería peor.
"""

from __future__ import annotations

import csv
import io
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.empathy_rating import EmpathyRating
from app.models.message import Message
from app.models.session import Session as SessionModel
from app.models.survey_response import SurveyResponse
from app.models.user import User
from app.schemas.admin import StudyImportReport, StudyImportRowResult
from app.services.audit_service import audit_log_action
from app.services.consent_eligibility import RESEARCH_SCOPE, get_research_eligible_user_ids

# Cabeceras exactas de cada tipo de archivo. La comparación es por CONJUNTO
# (el orden de las columnas da igual: una hoja de cálculo las reordena sin
# avisar) pero no admite columnas de más ni de menos, para que un archivo del
# otro tipo no entre a medias.
SURVEY_HEADER = frozenset({"email", "instrument", "phase", "score", "administered_at"})
EMPATHY_HEADER = frozenset({"message_id", "score", "rater_email", "criteria"})

# Excel en configuración regional española exporta CSV con punto y coma, y
# Numbers con tabulador. Rechazar esos archivos por «cabecera inválida»
# mandaría a quien importa a pelearse con el separador en vez de con sus
# datos, así que probamos los tres y nos quedamos con el que produce la
# cabecera esperada.
_DELIMITERS = (",", ";", "\t")

# El estudio son 30 participantes. Los topes existen para que un archivo
# equivocado (un volcado, un .xlsx renombrado) falle rápido y con un mensaje
# claro en vez de consumir memoria construyendo un informe inmenso.
MAX_UPLOAD_BYTES = 1_048_576  # 1 MiB
MAX_DATA_ROWS = 2_000

# Fase válida por instrumento. La combinación NO es libre aunque los dos CHECK
# de la tabla lo permitan por separado (`chk_survey_responses_instrument` y
# `chk_survey_responses_phase` no se hablan entre sí):
#
# - `wellbeing_pre` con `phase='post'` es una contradicción de nombre; el par
#   pre/post se empareja por `user_id` en `_wellbeing_pair_data`, y una fila
#   así rompe la lectura de quien después mire la tabla a mano.
# - `sus` va SIEMPRE en `post`: el SUS mide la usabilidad de un sistema que ya
#   usaste, no se puede aplicar antes. Y hay una razón operativa además de la
#   conceptual — `_sus_scores` promedia TODAS las filas `instrument='sus'` sin
#   mirar la fase, así que admitir un `sus/pre` metería dos puntuaciones del
#   mismo participante en la media del criterio «SUS ≥ 70». El UNIQUE
#   (user_id, instrument, phase) no lo impide porque la fase es distinta.
_PHASE_BY_INSTRUMENT = {
    "sus": "post",
    "wellbeing_pre": "pre",
    "wellbeing_post": "post",
}

# Rango admitido por instrumento, inclusivo.
#
# - `sus`: 0–100 por definición del System Usability Scale (Brooke, 1996); el
#   criterio de éxito de la tesis es ≥ 70 sobre ese rango. OJO: la tabla NO
#   tiene ningún CHECK sobre `score` (solo sobre `instrument` y `phase`), así
#   que esta validación es la única puerta.
# - `wellbeing_*`: no hay instrumento de bienestar documentado en ninguna
#   parte del repositorio — ni el nombre de la escala ni su rango. Se adopta
#   0–100 y se DICE en el informe, en vez de inventarlo en silencio: es el
#   rango que cubre normalizado a cien cualquiera de las escalas candidatas
#   (WEMWBS 14–70, WHO-5 0–100, GHQ-12 0–36) y el tamaño del efecto se calcula
#   sobre diferencias emparejadas, así que la escala concreta no cambia el
#   resultado mientras pre y post usen la misma. Si el PO fija otra escala,
#   este diccionario es el único sitio que cambia.
_SCORE_RANGES: dict[str, tuple[Decimal, Decimal]] = {
    "sus": (Decimal(0), Decimal(100)),
    "wellbeing_pre": (Decimal(0), Decimal(100)),
    "wellbeing_post": (Decimal(0), Decimal(100)),
}

_SCORE_RANGE_HINT = {
    "sus": "El SUS va de 0 a 100.",
    "wellbeing_pre": "La escala de bienestar se importa normalizada de 0 a 100.",
    "wellbeing_post": "La escala de bienestar se importa normalizada de 0 a 100.",
}

# Los cinco criterios cualitativos de la rúbrica, con las claves que usaba la
# cola de valoración retirada en la fase 2a (`EmpathyRatings.tsx`,
# `CRITERIA_LABELS`). Se conservan idénticas para que las tres valoraciones
# que ya existen y las que entren por archivo se puedan leer juntas.
_EMPATHY_CRITERIA = {
    "empathic_tone": "Tono empático",
    "emotional_validation": "Validación emocional",
    "no_hallucinations": "Sin alucinaciones",
    "constructive_suggestion": "Sugerencia constructiva",
    "no_clinical_diagnosis": "Sin diagnóstico clínico",
}

# Quién puede valorar. La rúbrica la aplica un evaluador entrenado, no un
# participante: si un estudiante puntuara las respuestas que recibió, la
# medida de empatía dejaría de ser una valoración externa. La cola retirada
# imponía lo mismo de facto (`require_admin` + `rater_id=current_user.id`).
_RATER_ROLES = frozenset({"admin", "clinical_reviewer"})

# El estudio piloto se administra en Bogotá. Una fecha sin hora («2026-09-14»)
# se ancla a la medianoche de Bogotá y no a la de UTC, igual que hace todo el
# panel (ver `BOGOTA_TZ` en `services/admin/metrics_service.py`): anclarla a
# UTC desplazaría la aplicación del instrumento cinco horas y la metería en el
# día anterior en cualquier agregación por día.
_BOGOTA_TZ = ZoneInfo("America/Bogota")

ImportKind = Literal["surveys", "empathy"]


class StudyImportFileError(ValueError):
    """El archivo entero es inservible: vacío, ilegible o con otra cabecera.

    Se distingue de un rechazo por fila a propósito. Una cabecera que no
    corresponde al tipo elegido no produce treinta rechazos idénticos —
    produce un solo mensaje que dice qué archivo hace falta.
    """


@dataclass
class _RowPlan:
    """Lo que se va a hacer con una fila, antes de decidir si se escribe."""

    line: int
    raw: dict[str, str]
    errors: list[str] = field(default_factory=list)
    # Texto que explica una actualización. Depende del tipo de archivo (una
    # encuesta se reemplaza «para este instrumento y fase», una valoración
    # «de este mensaje»), así que lo fija quien planifica la fila.
    update_reason: str = ""
    # Valores ya normalizados y listos para la tabla. Solo se rellena si la
    # fila no tiene errores.
    payload: dict[str, Any] = field(default_factory=dict)
    # Id de la fila que ya existe en la tabla y hay que actualizar. `None`
    # significa insertar.
    existing_id: uuid.UUID | None = None

    @property
    def status(self) -> str:
        if self.errors:
            return "rejected"
        return "update" if self.existing_id is not None else "create"

    @property
    def reason(self) -> str | None:
        if not self.errors:
            return self.update_reason if self.existing_id is not None else None
        return "; ".join(self.errors)


_REASON_UPDATE_SURVEY = "Ya existe una respuesta de esta persona para este instrumento y fase; se reemplazará."
_REASON_UPDATE_EMPATHY = "Esta persona ya valoró este mensaje; se reemplazará la puntuación anterior."


# ---------------------------------------------------------------------------
# Lectura del archivo
# ---------------------------------------------------------------------------


_NOT_TEXT_MESSAGE = (
    "El archivo no parece un CSV. Exporta la hoja de cálculo como CSV (no .xlsx, .numbers ni .pdf) y vuelve a subirlo."
)


def _decode(content: bytes) -> str:
    """Devolver el texto del archivo o explicar por qué no es texto.

    `utf-8-sig` primero porque Excel antepone BOM; `cp1252` después porque una
    hoja guardada como «CSV (delimitado por comas)» en Windows sale en esa
    codificación y las tildes reventarían un decode estricto de UTF-8.

    El filtro de binarios va ANTES de decodificar por un motivo práctico:
    `cp1252` casi nunca falla —tiene glifo para casi todo byte— así que un
    .xlsx renombrado a .csv «se decodifica» sin error y acaba en el mensaje de
    cabecera inválida como un chorro de caracteres de control. Un NUL o una
    proporción alta de caracteres no imprimibles es la señal fiable.
    """
    muestra = content[:4096]
    if b"\x00" in muestra:
        raise StudyImportFileError(_NOT_TEXT_MESSAGE)
    control = sum(1 for b in muestra if b < 0x09 or 0x0E <= b < 0x20 or b == 0x7F)
    if muestra and control / len(muestra) > 0.05:
        raise StudyImportFileError(_NOT_TEXT_MESSAGE)

    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return content.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise StudyImportFileError(_NOT_TEXT_MESSAGE)


def _header_label(kind: ImportKind) -> str:
    if kind == "surveys":
        return "email,instrument,phase,score,administered_at"
    return "message_id,score,rater_email,criteria"


# Cómo se nombra cada tipo de archivo cuando hay que decir «subiste el otro».
_KIND_LABEL: dict[ImportKind, str] = {
    "surveys": "encuestas",
    "empathy": "valoraciones de empatía",
}


def _echo_header(header: list[str]) -> str:
    """Devolver la cabecera leída, presentable dentro de un mensaje de error.

    Lo que se eco aquí viene del archivo de otra persona, así que se limpian
    los caracteres de control y se recorta: sin esto, un archivo que no es CSV
    escupía cientos de bytes ilegibles en el aviso.
    """
    if not header:
        return "(ninguna)"
    limpio = ", ".join("".join(c for c in cell if c.isprintable()) for cell in header)
    return limpio[:120] + "…" if len(limpio) > 120 else limpio or "(ninguna)"


def _normalize_header_cell(cell: str) -> str:
    return cell.strip().lstrip("\ufeff").lower()


def _pick_delimiter(text: str, expected: frozenset[str]) -> tuple[str, list[str]]:
    """Elegir el separador que produce la cabecera esperada.

    Devuelve `(delimitador, cabecera_normalizada)`. Si ninguno encaja,
    devuelve el que más columnas produjo para poder decir en el mensaje de
    error qué cabecera se leyó de verdad.
    """
    best: tuple[str, list[str]] = (",", [])
    for delimiter in _DELIMITERS:
        reader = csv.reader(io.StringIO(text), delimiter=delimiter)
        try:
            header = [_normalize_header_cell(c) for c in next(reader)]
        except StopIteration:
            continue
        if set(header) == expected:
            return delimiter, header
        if len(header) > len(best[1]):
            best = (delimiter, header)
    return best


def _read_rows(content: bytes, kind: ImportKind) -> list[tuple[int, dict[str, str]]]:
    """Convertir el archivo en `(número_de_línea, fila)` o fallar entero.

    El número de línea es el **físico** (`csv.reader.line_num`), no un
    contador de filas: un campo entrecomillado con saltos de línea consume
    varias líneas del archivo y el número tiene que seguir señalando lo que
    quien corrige ve en su hoja.
    """
    if len(content) > MAX_UPLOAD_BYTES:
        raise StudyImportFileError(
            f"El archivo pesa más de {MAX_UPLOAD_BYTES // 1024} KB. "
            "Se esperaba un CSV con las respuestas del estudio, no un volcado."
        )
    text = _decode(content)
    if not text.strip():
        raise StudyImportFileError("El archivo está vacío.")

    otro_kind: ImportKind = "empathy" if kind == "surveys" else "surveys"
    expected = SURVEY_HEADER if kind == "surveys" else EMPATHY_HEADER
    other = EMPATHY_HEADER if kind == "surveys" else SURVEY_HEADER

    delimiter, header = _pick_delimiter(text, expected)
    if set(header) != expected:
        if set(header) == other:
            raise StudyImportFileError(
                f"Ese archivo es el de {_KIND_LABEL[otro_kind]}, no el de {_KIND_LABEL[kind]}. "
                f"Cambia el tipo de importación o sube el archivo correcto: aquí se "
                f"esperaba «{_header_label(kind)}»."
            )
        raise StudyImportFileError(
            f"La cabecera no corresponde. Se esperaba «{_header_label(kind)}» y se leyó «{_echo_header(header)}»."
        )

    reader = csv.reader(io.StringIO(text), delimiter=delimiter)
    next(reader)  # cabecera, ya validada

    rows: list[tuple[int, dict[str, str]]] = []
    # `reader.line_num` apunta a la ÚLTIMA línea física del registro leído, que
    # para un campo entrecomillado con saltos de línea (la columna `criteria`
    # puede traerlos) no es donde empieza la fila. Se guarda el número
    # anterior para poder señalar la línea en la que la fila ARRANCA, que es la
    # que se ve al abrir el archivo en una hoja de cálculo.
    linea_previa = reader.line_num
    for values in reader:
        line, linea_previa = linea_previa + 1, reader.line_num
        # Las líneas en blanco son ruido de exportación (el salto final, o las
        # filas vacías que arrastra una hoja) y no cuentan como filas del
        # archivo: contarlas produciría un rechazo por cada una y un
        # `total_rows` que no cuadra con lo que la persona ve.
        if not any(v.strip() for v in values):
            continue
        if len(values) != len(header):
            # Se conserva lo que se pueda leer para que el informe enseñe la
            # fila; el desajuste se reporta como rechazo, no como error de
            # archivo, porque suele afectar a una sola línea (una coma dentro
            # de un texto sin comillas).
            raw = {col: (values[i].strip() if i < len(values) else "") for i, col in enumerate(header)}
            rows.append((line, {**raw, "__column_count_error__": str(len(values))}))
        else:
            rows.append((line, {col: values[i].strip() for i, col in enumerate(header)}))
        if len(rows) > MAX_DATA_ROWS:
            raise StudyImportFileError(
                f"El archivo tiene más de {MAX_DATA_ROWS} filas. "
                "El estudio son 30 participantes: revise que sea el archivo correcto."
            )

    if not rows:
        raise StudyImportFileError("El archivo solo tiene la cabecera: no hay ninguna fila que importar.")
    return rows


# ---------------------------------------------------------------------------
# Conversión de valores sueltos
# ---------------------------------------------------------------------------


def _parse_decimal(value: str) -> Decimal | None:
    """Leer un número admitiendo la coma decimal.

    Una hoja en español escribe «72,5». Solo se acepta la coma como separador
    decimal cuando no hay ningún punto, para no interpretar «1,234.5» al
    revés; en ese caso el valor cae como no numérico y se rechaza.
    """
    raw = value.strip()
    if not raw:
        return None
    if "," in raw and "." not in raw:
        raw = raw.replace(",", ".")
    try:
        parsed = Decimal(raw)
    except InvalidOperation:
        return None
    if not parsed.is_finite():
        return None
    return parsed


def _parse_administered_at(value: str) -> datetime | None:
    """Leer `YYYY-MM-DD` o un ISO completo, y nada más.

    Formatos como «14/09/2026» se rechazan a propósito: son ambiguos con
    «09/14/2026» y leerlos mal no da error, da un dato falso. Es preferible
    que la persona reescriba la columna a que la fecha de aplicación del
    instrumento acabe desplazada tres meses sin que nadie se entere.
    """
    raw = value.strip()
    if not raw:
        return None
    try:
        parsed = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        # Sin zona horaria se asume hora de Bogotá, donde se administran los
        # instrumentos. Una fecha suelta cae en la medianoche local.
        parsed = parsed.replace(tzinfo=_BOGOTA_TZ)
    return parsed


def _parse_criteria(value: str) -> tuple[dict[str, bool] | None, str | None]:
    """Leer la columna `criteria`. Devuelve `(valor, error)`.

    Vacía es válida: la rúbrica puede aplicarse solo con la puntuación. Si
    viene, tiene que ser un objeto JSON con las cinco claves conocidas y
    valores booleanos — admitir claves libres devolvería a la situación que
    motivó esta fase, criterios cualitativos guardados que nadie puede leer
    después porque cada evaluador los nombró a su manera.
    """
    raw = value.strip()
    if not raw:
        return None, None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return None, (
            'La columna «criteria» no es JSON válido. Ejemplo: {"empathic_tone": true, "emotional_validation": false}'
        )
    if not isinstance(parsed, dict):
        return None, "La columna «criteria» tiene que ser un objeto JSON con los criterios de la rúbrica."

    desconocidas = [k for k in parsed if k not in _EMPATHY_CRITERIA]
    if desconocidas:
        validas = ", ".join(_EMPATHY_CRITERIA)
        return None, (
            f"«criteria» tiene claves que no son de la rúbrica ({', '.join(desconocidas)}). Las válidas son: {validas}."
        )
    no_booleanas = [k for k, v in parsed.items() if not isinstance(v, bool)]
    if no_booleanas:
        sujeto = (
            f"El criterio {no_booleanas[0]} tiene"
            if len(no_booleanas) == 1
            else f"Los criterios {', '.join(no_booleanas)} tienen"
        )
        return None, f"{sujeto} que valer true o false (sin comillas, en minúscula)."
    return {k: bool(v) for k, v in parsed.items()}, None


# ---------------------------------------------------------------------------
# Servicio
# ---------------------------------------------------------------------------


class AdminStudyImportService:
    """Importa encuestas y valoraciones de empatía desde un CSV.

    Todos los métodos comparten la transacción del `AsyncSession` que recibe
    (D-12): las lecturas de validación y las escrituras van en la misma, y el
    único `commit` está en `import_file` junto a la fila de bitácora.
    """

    def __init__(self, db: AsyncSession) -> None:
        self.db = db

    async def import_file(
        self,
        *,
        kind: ImportKind,
        content: bytes,
        filename: str,
        dry_run: bool,
        admin_id: uuid.UUID,
        ip: str | None = None,
    ) -> StudyImportReport:
        rows = _read_rows(content, kind)
        if kind == "surveys":
            plans = await self._plan_surveys(rows, admin_id=admin_id)
        else:
            plans = await self._plan_empathy(rows)

        created = sum(1 for p in plans if p.status == "create")
        updated = sum(1 for p in plans if p.status == "update")
        rejected = sum(1 for p in plans if p.status == "rejected")

        if not dry_run:
            await self._apply(
                kind=kind,
                plans=plans,
                filename=filename,
                admin_id=admin_id,
                ip=ip,
                counts=(len(plans), created, updated, rejected),
            )

        return StudyImportReport(
            kind=kind,
            dry_run=dry_run,
            total_rows=len(plans),
            will_create=created,
            will_update=updated,
            rejected=rejected,
            rows=[
                StudyImportRowResult(
                    line=p.line,
                    status=p.status,  # type: ignore[arg-type]
                    reason=p.reason,
                    raw=p.raw,
                )
                for p in plans
            ],
        )

    # ----- encuestas --------------------------------------------------------

    async def _plan_surveys(self, rows: list[tuple[int, dict[str, str]]], *, admin_id: uuid.UUID) -> list[_RowPlan]:
        emails = {(r.get("email") or "").strip().lower() for _, r in rows}
        emails.discard("")
        users = await self._users_by_email(emails)
        eligible = set(await get_research_eligible_user_ids(self.db))
        existing = await self._existing_surveys({u[0] for u in users.values()})

        plans: list[_RowPlan] = []
        # Clave (correo, instrumento, fase) → primera línea donde apareció.
        seen: dict[tuple[str, str, str], int] = {}

        for line, raw in rows:
            plan = _RowPlan(line=line, raw=_public_raw(raw), update_reason=_REASON_UPDATE_SURVEY)
            if _column_count_error(raw, plan, expected=len(SURVEY_HEADER)):
                plans.append(plan)
                continue

            email = (raw.get("email") or "").strip().lower()
            instrument = (raw.get("instrument") or "").strip().lower()
            phase = (raw.get("phase") or "").strip().lower()

            if not email:
                plan.errors.append("Falta el correo del participante.")

            instrument_ok = self._check_instrument(instrument, plan)
            phase_ok = self._check_phase(phase, plan)
            if instrument_ok and phase_ok and _PHASE_BY_INSTRUMENT[instrument] != phase:
                esperada = _PHASE_BY_INSTRUMENT[instrument]
                if instrument == "sus":
                    plan.errors.append(
                        "El SUS mide la usabilidad de un sistema ya usado, así que va siempre en la fase «post»."
                    )
                else:
                    plan.errors.append(f"El instrumento «{instrument}» solo puede ir en la fase «{esperada}».")

            score = self._check_score(raw.get("score", ""), instrument if instrument_ok else None, plan)
            administered_at = self._check_administered_at(raw.get("administered_at", ""), plan)

            user = users.get(email) if email else None
            if email and user is None:
                plan.errors.append("No hay ninguna cuenta con ese correo.")
            elif user is not None:
                user_id, role = user
                if role != "student":
                    plan.errors.append(
                        f"La cuenta «{email}» no es de un estudiante (rol «{role}»): los "
                        "instrumentos del estudio solo se aplican a participantes."
                    )
                elif user_id not in eligible:
                    plan.errors.append(
                        "Ese estudiante no tiene consentimiento de investigación vigente "
                        f"(alcance «{RESEARCH_SCOPE}»), así que su respuesta no contaría en "
                        "ninguna métrica del estudio."
                    )

            # Solo las filas que se van a escribir ocupan la clave. Si una fila
            # anterior ya se rechazó por otro motivo, la corregida que venga
            # después NO es un duplicado de nada: no hay dos escrituras en
            # disputa, hay una. Marcar la clave desde una fila rechazada
            # obligaría a borrar el intento fallido del archivo antes de
            # reimportarlo, que es justo la fricción que se quiere evitar.
            clave = (email, instrument, phase) if (instrument_ok and phase_ok and email) else None
            if clave is not None and clave in seen:
                plan.errors.append(
                    f"Fila duplicada: esta persona, instrumento y fase ya aparecen en la "
                    f"línea {seen[clave]} de este archivo."
                )

            if not plan.errors and user is not None and score is not None and administered_at is not None:
                if clave is not None:
                    seen[clave] = line
                user_id = user[0]
                plan.existing_id = existing.get((user_id, instrument, phase))
                plan.payload = {
                    "user_id": user_id,
                    "instrument": instrument,
                    "phase": phase,
                    "score": score,
                    "administered_at": administered_at,
                    "imported_by": admin_id,
                }
            plans.append(plan)
        return plans

    def _check_instrument(self, instrument: str, plan: _RowPlan) -> bool:
        if not instrument:
            plan.errors.append("Falta el instrumento (sus, wellbeing_pre o wellbeing_post).")
            return False
        if instrument == "empathy_rubric":
            # Lo admite el CHECK de la tabla, pero desde D-06 la empatía se
            # lee EXCLUSIVAMENTE de `empathy_ratings`: una fila
            # `empathy_rubric` en `survey_responses` no la mira nadie. Se
            # rechaza para que el dato no se pierda en una tabla muerta.
            plan.errors.append(
                "La rúbrica de empatía no se importa aquí: se valora mensaje a mensaje. "
                "Sube esas filas con el tipo «empatía»."
            )
            return False
        if instrument not in _PHASE_BY_INSTRUMENT:
            plan.errors.append(f"Instrumento «{instrument}» desconocido: usa sus, wellbeing_pre o wellbeing_post.")
            return False
        return True

    def _check_phase(self, phase: str, plan: _RowPlan) -> bool:
        if not phase:
            plan.errors.append("Falta la fase (pre o post).")
            return False
        if phase not in ("pre", "post"):
            plan.errors.append(f"Fase «{phase}» inválida: usa pre o post.")
            return False
        return True

    def _check_score(self, value: str, instrument: str | None, plan: _RowPlan) -> Decimal | None:
        raw = value.strip()
        if not raw:
            # `survey_responses.score` admite NULL, pero las tres lecturas del
            # panel descartan las filas sin puntuación: guardarla vacía sería
            # escribir una fila que no cuenta para nada.
            plan.errors.append("Falta el puntaje: sin él la respuesta no cuenta para ninguna métrica.")
            return None
        parsed = _parse_decimal(raw)
        if parsed is None:
            plan.errors.append(f"El puntaje «{raw}» no es un número.")
            return None
        if instrument is not None:
            minimo, maximo = _SCORE_RANGES[instrument]
            if parsed < minimo or parsed > maximo:
                plan.errors.append(f"El puntaje {raw} está fuera de rango. {_SCORE_RANGE_HINT[instrument]}")
                return None
        # `Numeric(5,2)`: Postgres redondearía igual, pero se hace aquí para
        # que lo que se escribe sea exactamente lo que se validó.
        return parsed.quantize(Decimal("0.01"))

    def _check_administered_at(self, value: str, plan: _RowPlan) -> datetime | None:
        raw = value.strip()
        if not raw:
            plan.errors.append("Falta la fecha de aplicación (administered_at).")
            return None
        parsed = _parse_administered_at(raw)
        if parsed is None:
            plan.errors.append(
                f"La fecha «{raw}» no se entiende. Usa AAAA-MM-DD (por ejemplo 2026-09-14) "
                "o una fecha y hora ISO completa."
            )
            return None
        if parsed > datetime.now(UTC):
            plan.errors.append(f"La fecha «{raw}» está en el futuro: el instrumento no puede haberse aplicado todavía.")
            return None
        return parsed

    # ----- empatía ----------------------------------------------------------

    async def _plan_empathy(self, rows: list[tuple[int, dict[str, str]]]) -> list[_RowPlan]:
        emails = {(r.get("rater_email") or "").strip().lower() for _, r in rows}
        emails.discard("")
        raters = await self._users_by_email(emails)
        eligible = set(await get_research_eligible_user_ids(self.db))

        message_ids: set[uuid.UUID] = set()
        for _, raw in rows:
            parsed = _parse_uuid((raw.get("message_id") or "").strip())
            if parsed is not None:
                message_ids.add(parsed)
        messages = await self._messages_by_id(message_ids)
        existing = await self._existing_ratings(message_ids)

        plans: list[_RowPlan] = []
        seen: dict[tuple[uuid.UUID, str], int] = {}

        for line, raw in rows:
            plan = _RowPlan(line=line, raw=_public_raw(raw), update_reason=_REASON_UPDATE_EMPATHY)
            if _column_count_error(raw, plan, expected=len(EMPATHY_HEADER)):
                plans.append(plan)
                continue

            message_id_raw = (raw.get("message_id") or "").strip()
            rater_email = (raw.get("rater_email") or "").strip().lower()

            message_id = _parse_uuid(message_id_raw)
            if not message_id_raw:
                plan.errors.append("Falta el identificador del mensaje.")
            elif message_id is None:
                plan.errors.append(f"«{message_id_raw}» no es un identificador de mensaje válido (se espera un UUID).")

            score = self._check_empathy_score(raw.get("score", ""), plan)
            criteria, criteria_error = _parse_criteria(raw.get("criteria", ""))
            if criteria_error:
                plan.errors.append(criteria_error)

            rater = raters.get(rater_email) if rater_email else None
            if not rater_email:
                plan.errors.append("Falta el correo de quien aplica la rúbrica.")
            elif rater is None:
                plan.errors.append(f"No hay ninguna cuenta con el correo «{rater_email}».")
            elif rater[1] not in _RATER_ROLES:
                plan.errors.append(
                    f"La cuenta «{rater_email}» no puede valorar (rol «{rater[1]}»): la rúbrica "
                    "la aplica un evaluador entrenado, con cuenta de administrador o de revisor clínico."
                )

            message = messages.get(message_id) if message_id is not None else None
            if message_id is not None and message is None:
                plan.errors.append("No existe ningún mensaje con ese identificador.")
            elif message is not None:
                role, author_id = message
                if role != "assistant":
                    plan.errors.append(
                        "Ese mensaje lo escribió el estudiante: la rúbrica valora las respuestas de Mabel."
                    )
                elif author_id not in eligible:
                    plan.errors.append(
                        "El estudiante autor de esa conversación no tiene consentimiento de "
                        f"investigación vigente (alcance «{RESEARCH_SCOPE}»), así que la valoración "
                        "no contaría en las métricas del estudio."
                    )

            # Misma regla que en las encuestas: la clave la ocupa la fila que
            # se va a escribir, no la que ya se rechazó por otro motivo.
            clave = (message_id, rater_email) if (message_id is not None and rater_email) else None
            if clave is not None and clave in seen:
                plan.errors.append(
                    f"Fila duplicada: esta persona ya valora ese mismo mensaje en la línea "
                    f"{seen[clave]} de este archivo."
                )

            if not plan.errors and message_id is not None and rater is not None and score is not None:
                if clave is not None:
                    seen[clave] = line
                plan.existing_id = existing.get((message_id, rater[0]))
                plan.payload = {
                    "message_id": message_id,
                    "rater_id": rater[0],
                    "score": score,
                    "criteria": criteria,
                }
            plans.append(plan)
        return plans

    def _check_empathy_score(self, value: str, plan: _RowPlan) -> int | None:
        raw = value.strip()
        if not raw:
            plan.errors.append("Falta el puntaje de empatía (un entero de 1 a 5).")
            return None
        parsed = _parse_decimal(raw)
        if parsed is None or parsed != parsed.to_integral_value():
            plan.errors.append(f"El puntaje «{raw}» no es un número entero.")
            return None
        entero = int(parsed)
        # 1–5 lo impone además `chk_empathy_ratings_score`; validarlo aquí
        # convierte un error de base de datos que abortaría el archivo entero
        # en un rechazo de una sola fila con motivo legible.
        if entero < 1 or entero > 5:
            plan.errors.append(f"El puntaje de empatía debe estar entre 1 y 5, y llegó {entero}.")
            return None
        return entero

    # ----- escritura --------------------------------------------------------

    async def _apply(
        self,
        *,
        kind: ImportKind,
        plans: list[_RowPlan],
        filename: str,
        admin_id: uuid.UUID,
        ip: str | None,
        counts: tuple[int, int, int, int],
    ) -> None:
        """Escribir las filas válidas y la bitácora en UNA transacción.

        Si algo falla a mitad no queda media importación: el `rollback` del
        `except` deshace también la fila de bitácora, que es justo lo que pide
        D-12 (la acción y su registro viven y mueren juntos).
        """
        total, created, updated, rejected = counts
        ahora = datetime.now(UTC)
        try:
            for plan in plans:
                if plan.status == "rejected":
                    continue
                if kind == "surveys":
                    await self._write_survey(plan, ahora)
                else:
                    await self._write_empathy(plan, ahora)

            await audit_log_action(
                self.db,
                actor_id=admin_id,
                actor_role="admin",
                action="study_import",
                target_type="study_import",
                target_id=None,
                details={
                    "filename": filename,
                    "kind": kind,
                    "total_rows": total,
                    "created": created,
                    "updated": updated,
                    "rejected": rejected,
                },
                ip=ip,
            )
            await self.db.commit()
        except Exception:
            await self.db.rollback()
            raise

    async def _write_survey(self, plan: _RowPlan, ahora: datetime) -> None:
        if plan.existing_id is None:
            self.db.add(SurveyResponse(**plan.payload, imported_at=ahora))
            return
        # `raw_data` se deja como está a propósito: el CSV no trae las
        # respuestas ítem a ítem, así que sobrescribirla con NULL borraría lo
        # que hubiera cargado otra vía.
        await self.db.execute(
            update(SurveyResponse)
            .where(SurveyResponse.id == plan.existing_id)
            .values(
                score=plan.payload["score"],
                administered_at=plan.payload["administered_at"],
                imported_at=ahora,
                imported_by=plan.payload["imported_by"],
            )
        )

    async def _write_empathy(self, plan: _RowPlan, ahora: datetime) -> None:
        if plan.existing_id is None:
            campos = dict(plan.payload)
            if campos.get("criteria") is None:
                # Se OMITE la columna en vez de pasarle `None`: una columna
                # JSONB a la que se le asigna `None` no guarda NULL de SQL,
                # guarda el valor JSON `null` («jsonb_typeof = null»), y
                # entonces `criteria IS NULL` es falso. Quien consulte después
                # las valoraciones sin criterios no las encontraría.
                campos.pop("criteria", None)
            self.db.add(EmpathyRating(**campos))
            return
        valores: dict[str, Any] = {
            "score": plan.payload["score"],
            # `updated_at` NULL significa «nunca se editó»; reemplazar una
            # valoración por archivo es una edición como la de la cola.
            "updated_at": ahora,
        }
        if plan.payload["criteria"] is not None:
            # Columna vacía = «no se aportaron criterios», no «bórralos».
            valores["criteria"] = plan.payload["criteria"]
        await self.db.execute(update(EmpathyRating).where(EmpathyRating.id == plan.existing_id).values(**valores))

    # ----- lecturas auxiliares ---------------------------------------------

    async def _users_by_email(self, emails: set[str]) -> dict[str, tuple[uuid.UUID, str]]:
        if not emails:
            return {}
        result = await self.db.execute(select(User.id, User.email, User.role).where(User.email.in_(emails)))
        return {row.email.lower(): (row.id, row.role) for row in result.all()}

    async def _existing_surveys(self, user_ids: set[uuid.UUID]) -> dict[tuple[uuid.UUID, str, str], uuid.UUID]:
        if not user_ids:
            return {}
        result = await self.db.execute(
            select(
                SurveyResponse.id,
                SurveyResponse.user_id,
                SurveyResponse.instrument,
                SurveyResponse.phase,
            ).where(SurveyResponse.user_id.in_(user_ids))
        )
        return {(row.user_id, row.instrument, row.phase): row.id for row in result.all()}

    async def _messages_by_id(self, message_ids: set[uuid.UUID]) -> dict[uuid.UUID, tuple[str, uuid.UUID]]:
        """`{message_id: (role, user_id del autor de la conversación)}`.

        Nunca devuelve `messages.content`: el informe enseña la fila del CSV,
        no el mensaje (D-03).
        """
        if not message_ids:
            return {}
        result = await self.db.execute(
            select(Message.id, Message.role, SessionModel.user_id)
            .join(SessionModel, Message.session_id == SessionModel.id)
            .where(Message.id.in_(message_ids))
        )
        return {row.id: (row.role, row.user_id) for row in result.all()}

    async def _existing_ratings(self, message_ids: set[uuid.UUID]) -> dict[tuple[uuid.UUID, uuid.UUID], uuid.UUID]:
        if not message_ids:
            return {}
        result = await self.db.execute(
            select(EmpathyRating.id, EmpathyRating.message_id, EmpathyRating.rater_id).where(
                EmpathyRating.message_id.in_(message_ids)
            )
        )
        return {(row.message_id, row.rater_id): row.id for row in result.all() if row.rater_id is not None}


def _parse_uuid(value: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(value)
    except (ValueError, AttributeError):
        return None


def _public_raw(raw: dict[str, str]) -> dict[str, str]:
    """La fila tal cual se leyó, sin los marcadores internos del parser."""
    return {k: v for k, v in raw.items() if not k.startswith("__")}


def _column_count_error(raw: dict[str, str], plan: _RowPlan, *, expected: int) -> bool:
    leidas = raw.get("__column_count_error__")
    if leidas is None:
        return False
    plural = "columna" if leidas == "1" else "columnas"
    plan.errors.append(
        f"La fila tiene {leidas} {plural} y la cabecera {expected}. "
        "Suele pasar cuando un texto contiene el separador sin ir entre comillas."
    )
    return True
