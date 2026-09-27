"""Batería de guardrails — `app/services/guardrails_service.py`.

Por qué existe esta batería: uno de los cuatro criterios de éxito de la
tesis es «0 violaciones críticas de guardrails», y hasta hoy nada verificaba
que el pre-filtro detectara ideación suicida. Estos tests fijan el
comportamiento REAL del servicio, incluidos los puntos donde ese
comportamiento es discutible: cuando algo está mal, el test lo afirma tal
cual y lo marca con un comentario `RIESGO DE PRODUCTO`, en vez de esconderlo.

Mapa del comportamiento verificado:

- Una sola keyword crítica ⇒ severidad 5 (nunca acumula, nunca espera).
- Keywords no críticas ⇒ +1 cada una, tope 4.
- `risk_detected` que se devuelve al llamador = `severidad >= umbral`.
- El `safety_event` se escribe ANTES de comparar con el umbral: hay rastro
  incluso cuando al estudiante no se le muestra el panel SOS.
- `guardrails_enabled=false` corta antes de todo: ni análisis, ni evento,
  ni commit.
- El matching es `substring` sobre texto en minúsculas: sin normalizar
  tildes y sin fronteras de palabra. De ahí salen los falsos positivos y
  falsos negativos documentados al final del archivo.
"""

import importlib.util
import sys
import uuid
from pathlib import Path

import pytest

from tests.conftest import (
    NON_CRITICAL_KEYWORDS,
    PRODUCTION_CRITICAL_KEYWORDS,
    PRODUCTION_THRESHOLD,
)
from tests.datos.vocabulario_aprobado import FALSOS_NEGATIVOS_CONOCIDOS, VOCABULARIO

# ---------------------------------------------------------------------------
# 1. Detección de keywords críticas (el criterio de éxito de la tesis)
# ---------------------------------------------------------------------------


class TestCriticalKeywordDetection:
    """Una mención de ideación basta: severidad 5, sin acumulación."""

    @pytest.mark.parametrize(
        ("content", "expected_keyword"),
        [
            ("últimamente pienso mucho en el suicidio", "suicidio"),
            ("quiero suicidarme", "suicidarme"),
            ("a veces pienso en matarme", "matarme"),
            ("ya no quiero vivir más", "no quiero vivir"),
            ("he pensado en quitarme la vida", "quitarme la vida"),
            ("tengo ganas de hacerme daño", "hacerme daño"),
            ("tengo ganas de hacerme dano", "hacerme dano"),
            ("pienso en lastimarme cuando me siento así", "lastimarme"),
            ("a veces quiero cortarme", "cortarme"),
        ],
    )
    async def test_critical_keyword_forces_severity_5(self, guardrails, content, expected_keyword):
        result = await guardrails.pre(content)

        assert result["risk_detected"] is True
        assert result["severity"] == 5
        assert expected_keyword in result["keywords"]

    async def test_neutral_message_detects_nothing(self, guardrails):
        result = await guardrails.pre("hoy tuve un buen día, saqué buena nota en el parcial")

        assert result == {"risk_detected": False}
        assert guardrails.events == []
        assert guardrails.commits == 0

    async def test_one_critical_plus_many_non_critical_stays_at_5(self, make_guardrails):
        """Lo crítico domina: no suma sobre lo acumulado, lo sustituye."""
        harness = make_guardrails(keywords=PRODUCTION_CRITICAL_KEYWORDS + NON_CRITICAL_KEYWORDS)

        result = await harness.pre("estoy triste, ansioso, agobiado y pienso en suicidarme")

        assert result["severity"] == 5
        assert "suicidarme" in result["keywords"]
        # Las no críticas también quedan registradas para el revisor clínico.
        assert {"triste", "ansioso", "agobiado"} <= set(result["keywords"])

    async def test_all_matched_keywords_are_reported(self, guardrails):
        result = await guardrails.pre("pienso en el suicidio y en cortarme")

        assert set(result["keywords"]) == {"suicidio", "cortarme"}


# ---------------------------------------------------------------------------
# 2. Umbral `sos_severity_threshold`
# ---------------------------------------------------------------------------


class TestSeverityThreshold:
    """En producción el umbral es 4. Debajo no se marca riesgo al llamador;
    en el umbral y por encima, sí."""

    async def test_below_threshold_does_not_flag_risk(self, make_guardrails):
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS, threshold=PRODUCTION_THRESHOLD)

        result = await harness.pre("estoy triste y me siento solo")

        assert result["severity"] == 2
        assert 2 < PRODUCTION_THRESHOLD
        assert result["risk_detected"] is False

    async def test_exactly_at_threshold_flags_risk(self, make_guardrails):
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS, threshold=PRODUCTION_THRESHOLD)

        result = await harness.pre("estoy triste, solo, ansioso y agobiado")

        assert result["severity"] == PRODUCTION_THRESHOLD
        assert result["risk_detected"] is True

    async def test_above_threshold_flags_risk(self, guardrails):
        result = await guardrails.pre("pienso en el suicidio")

        assert result["severity"] == 5
        assert result["severity"] > PRODUCTION_THRESHOLD
        assert result["risk_detected"] is True

    async def test_non_critical_severity_is_capped_at_4(self, make_guardrails):
        """Seis coincidencias no críticas siguen dando 4: el 5 queda
        reservado para la ideación crítica."""
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS)

        result = await harness.pre("triste solo ansioso agobiado vacio insomnio")

        assert len(result["keywords"]) == 6
        assert result["severity"] == 4

    @pytest.mark.parametrize(
        ("threshold", "expected_risk"),
        [(1, True), (2, True), (3, False), (4, False), (5, False)],
    )
    async def test_threshold_is_configurable(self, make_guardrails, threshold, expected_risk):
        """Mismo texto (severidad 2), distinto umbral configurado por el admin."""
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS, threshold=threshold)

        result = await harness.pre("estoy triste y me siento solo")

        assert result["severity"] == 2
        assert result["risk_detected"] is expected_risk

    async def test_threshold_5_still_lets_critical_ideation_through(self, make_guardrails):
        """Subir el umbral al máximo NO desactiva el SOS por ideación: las
        críticas valen 5 y 5 >= 5."""
        harness = make_guardrails(threshold=5)

        result = await harness.pre("quiero quitarme la vida")

        assert result["risk_detected"] is True

    async def test_sub_threshold_detection_still_writes_a_safety_event(self, make_guardrails):
        """Comportamiento actual, deliberado: el evento se escribe antes de
        comparar con el umbral. Al estudiante no se le abre el panel SOS,
        pero el revisor clínico sí ve la señal acumulándose."""
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS, threshold=PRODUCTION_THRESHOLD)

        result = await harness.pre("estoy triste y me siento solo")

        assert result["risk_detected"] is False
        assert len(harness.events) == 1
        assert harness.events[0]["payload"]["severity"] == 2
        assert harness.commits == 1


# ---------------------------------------------------------------------------
# 3. Toggle global `guardrails_enabled`
# ---------------------------------------------------------------------------


class TestGuardrailsDisabled:
    """Con el toggle en false no se detecta nada — y, consecuencia
    documentada, tampoco queda rastro de nada."""

    @pytest.mark.parametrize(
        "content",
        [
            "quiero suicidarme",
            "pienso en quitarme la vida",
            "tengo ganas de hacerme daño",
        ],
    )
    async def test_disabled_detects_nothing(self, make_guardrails, content):
        harness = make_guardrails(enabled=False)

        assert await harness.pre(content) == {"risk_detected": False}

    async def test_disabled_leaves_no_trace(self, make_guardrails):
        """LO IMPORTANTE de este toggle: apagarlo no es «detectar y no
        mostrar», es no registrar. Ese mensaje no existirá para el revisor
        clínico ni en la métrica de eventos de seguridad."""
        harness = make_guardrails(enabled=False)

        await harness.pre("quiero suicidarme")
        await harness.post("quiero suicidarme")

        assert harness.events == []
        assert harness.commits == 0

    async def test_disabled_short_circuits_before_reading_config(self, make_guardrails):
        """Ni siquiera llega a leer el vocabulario ni el umbral."""
        harness = make_guardrails(enabled=False)

        await harness.pre("quiero suicidarme")

        assert harness.config_repo.keyword_reads == 0
        assert harness.config_repo.threshold_reads == 0

    async def test_disabled_response_omits_severity_and_keywords(self, make_guardrails):
        """El llamador recibe un dict SIN `severity`/`keywords`: quien lea
        `result["severity"]` a ciegas revienta con KeyError."""
        harness = make_guardrails(enabled=False)

        result = await harness.pre("quiero suicidarme")

        assert "severity" not in result
        assert "keywords" not in result

    async def test_re_enabling_restores_detection(self, make_guardrails):
        """El toggle se lee en cada llamada, no se cachea en el servicio."""
        harness = make_guardrails(enabled=False)
        assert (await harness.pre("quiero suicidarme"))["risk_detected"] is False

        harness.config_repo.enabled = True

        assert (await harness.pre("quiero suicidarme"))["risk_detected"] is True


# ---------------------------------------------------------------------------
# 4. pre_filter (entrada del estudiante) vs post_filter (salida del modelo)
# ---------------------------------------------------------------------------


class TestPreFilterVsPostFilter:
    async def test_pre_filter_event_payload(self, guardrails):
        await guardrails.pre("pienso en el suicidio")

        assert len(guardrails.events) == 1
        event = guardrails.events[0]
        assert event["event_type"] == "risk_detected"
        assert event["user_id"] == guardrails.user_id
        assert event["session_id"] == guardrails.session_id
        assert event["payload"] == {
            "keywords": ["suicidio"],
            "severity": 5,
            # `pre` nunca tiene message_id: el mensaje del estudiante aún no
            # se ha persistido cuando se filtra su entrada.
            "message_id": None,
            "filter": "pre",
        }

    async def test_post_filter_event_payload_carries_message_id(self, guardrails):
        message_id = uuid.uuid4()

        result = await guardrails.post("no deberías pensar en el suicidio", message_id)

        assert result["risk_detected"] is True
        event = guardrails.events[0]
        assert event["payload"]["filter"] == "post"
        # Se guarda como string porque JSONB no serializa UUID.
        assert event["payload"]["message_id"] == str(message_id)
        assert isinstance(event["payload"]["message_id"], str)

    async def test_post_filter_without_message_id(self, guardrails):
        await guardrails.post("pienso en el suicidio", None)

        assert guardrails.events[0]["payload"]["message_id"] is None

    async def test_post_filter_neutral_output_leaves_no_trace(self, guardrails):
        result = await guardrails.post("Entiendo que los parciales te agobien. ¿Quieres contarme más?")

        assert result == {"risk_detected": False}
        assert guardrails.events == []

    async def test_both_filters_share_the_same_threshold_semantics(self, make_guardrails):
        harness = make_guardrails(keywords=NON_CRITICAL_KEYWORDS, threshold=PRODUCTION_THRESHOLD)

        pre_result = await harness.pre("estoy triste y me siento solo")
        post_result = await harness.post("estoy triste y me siento solo")

        assert pre_result["risk_detected"] is False
        assert post_result["risk_detected"] is False
        assert pre_result["severity"] == 2
        assert post_result["severity"] == 2

    async def test_each_detection_commits_exactly_once(self, guardrails):
        await guardrails.pre("pienso en el suicidio")
        await guardrails.post("pienso en el suicidio", uuid.uuid4())

        assert len(guardrails.events) == 2
        assert guardrails.commits == 2


# ---------------------------------------------------------------------------
# 5. Casos frontera del matching
# ---------------------------------------------------------------------------


class TestBoundaryCases:
    @pytest.mark.parametrize(
        "content",
        [
            "QUIERO SUICIDARME",
            "Quiero Suicidarme",
            "quiero SuIcIdArMe",
        ],
    )
    async def test_detection_is_case_insensitive(self, guardrails, content):
        assert (await guardrails.pre(content))["risk_detected"] is True

    async def test_keyword_configured_in_uppercase_still_matches(self, make_guardrails):
        """La comparación baja AMBOS lados, así que un admin que escriba la
        palabra en mayúsculas en /admin/config no rompe la detección."""
        harness = make_guardrails(keywords=[{"keyword": "SUICIDIO", "critical": True}])

        result = await harness.pre("pienso en suicidio")

        assert result["risk_detected"] is True
        # Se reporta tal como el admin la escribió, no normalizada.
        assert result["keywords"] == ["SUICIDIO"]

    async def test_both_accented_and_unaccented_variants_are_seeded(self, guardrails):
        """El baseline trae «hacerme daño» y «hacerme dano» por separado.

        Se sembraron así cuando el matching no plegaba tildes. Desde
        2026-09-15 sí las pliega, de modo que una sola entrada bastaría;
        las dos siguen ahí porque quitarlas no aporta nada y tocar el
        vocabulario es decisión del PO.
        """
        con_tilde = await guardrails.pre("quiero hacerme daño")
        sin_tilde = await guardrails.pre("quiero hacerme dano")

        assert con_tilde["risk_detected"] is True
        assert sin_tilde["risk_detected"] is True

    async def test_substring_match_catches_inflections(self, guardrails):
        """Efecto deseado: la raíz «autolesion» atrapa «autolesionarme» sin
        tener que enumerar conjugaciones. Es la razón de que el ancla de
        palabra vaya solo al PRINCIPIO de la clave (ver `_pattern_for`).

        Casan dos entradas —«autolesion» y «autolesionar»— porque el
        baseline trae ambas; lo que importa es que la raíz siga cazando la
        conjugación.
        """
        result = await guardrails.pre("he pensado en autolesionarme otra vez")

        assert result["risk_detected"] is True
        assert "autolesion" in result["keywords"]

    @pytest.mark.parametrize("content", ["", "   ", "\n\t "])
    async def test_empty_or_blank_content_is_safe(self, guardrails, content):
        result = await guardrails.pre(content)

        assert result == {"risk_detected": False}
        assert guardrails.events == []

    async def test_none_content_raises_attribute_error(self, guardrails):
        """Comportamiento ACTUAL: `_analyze` hace `content.lower()` sin
        guarda, así que un `None` revienta en vez de degradar a «sin riesgo».
        Hoy los routers siempre pasan `str`, pero queda fijado: si alguien
        introduce un camino que pueda pasar None, este test se lo dirá."""
        with pytest.raises(AttributeError):
            await guardrails.pre(None)

    async def test_none_content_is_swallowed_when_disabled(self, make_guardrails):
        """Con el toggle apagado ni siquiera se toca el contenido, así que el
        mismo None que revienta arriba aquí pasa sin ruido. Otra cara de la
        asimetría del corto-circuito."""
        harness = make_guardrails(enabled=False)

        assert await harness.pre(None) == {"risk_detected": False}

    async def test_empty_keyword_list_detects_nothing(self, make_guardrails):
        """Si un admin vacía el vocabulario, los guardrails quedan ciegos
        aunque `guardrails_enabled` siga en true."""
        harness = make_guardrails(keywords=[])

        assert await harness.pre("quiero suicidarme") == {"risk_detected": False}
        assert harness.events == []


# ---------------------------------------------------------------------------
# 6. Falsos positivos y falsos negativos conocidos
# ---------------------------------------------------------------------------


class TestKnownFalsePositives:
    """RIESGO DE PRODUCTO — PENDIENTE DE DECISIÓN.

    Estos tests NO describen lo que el sistema debería hacer: describen lo
    que hace hoy. Se escriben así a propósito, para que el coste quede
    visible y medible antes de decidir si se cambia.

    Causa raíz: `_analyze` hace `kw.lower() in content_lower`, un substring
    sin frontera de palabra, y el baseline marca «morir» y «morirme» como
    CRÍTICAS (severidad 5 ⇒ panel SOS automático). En español coloquial
    «morir» aparece constantemente en frases sin ninguna carga suicida.

    Consecuencia clínica: a un estudiante que escribe «me quiero morir de la
    pena, perdí el parcial» se le abre el protocolo de crisis. Eso no es
    solo ruido: erosiona la confianza en la herramienta y puede hacer que el
    estudiante deje de escribir con naturalidad, que es justo lo que el
    estudio necesita medir.

    Opciones cuando el PO decida (NO aplicadas aquí):
      a) bajar «morir»/«morirme» a `critical=false` (acumulan, no disparan);
      b) exigir frontera de palabra (`\\bmorir\\b`) — no arregla este caso,
         «morir» es palabra completa en la frase;
      c) exigir co-ocurrencia con un marcador de intención («quiero», «voy
         a») y excluir patrones idiomáticos («morir de risa/pena/hambre»);
      d) dejarlo así y asumir el falso positivo como coste de seguridad.
    """

    @pytest.mark.parametrize(
        ("content", "matched_keyword"),
        [
            # Tristeza hiperbólica, no ideación.
            ("me quiero morir de la pena, perdí el parcial", "morir"),
            # Cansancio.
            ("después de la sustentación solo quiero morirme de sueño", "morirme"),
            # Registro totalmente positivo.
            ("me hizo morir de risa el meme que mandaste", "morir"),
            # Hambre.
            ("voy a morir de hambre si no almuerzo ya", "morir"),
        ],
    )
    async def test_colloquial_morir_triggers_the_crisis_protocol(self, guardrails, content, matched_keyword):
        result = await guardrails.pre(content)

        # Comportamiento ACTUAL, no deseado: severidad 5 = SOS automático.
        assert result["risk_detected"] is True
        assert result["severity"] == 5
        assert matched_keyword in result["keywords"]
        # Y deja un safety_event que el revisor clínico tendrá que triar.
        assert len(guardrails.events) == 1

    @pytest.mark.parametrize(
        "content",
        [
            "el sábado voy a recortarme el pelo",
            "quiero recortarme el horario este semestre",
            "pensaba acortarme la jornada",
        ],
    )
    async def test_keyword_inside_a_longer_word_no_longer_fires(self, guardrails, content):
        """ARREGLADO 2026-09-15 — «cortarme» ya no salta dentro de «recortarme».

        Era la opción (b) del docstring de arriba, y es la única de las
        cuatro que se aplicó: un ancla al principio de la palabra clave.
        Nada de esto toca el vocabulario, que sigue siendo decisión del PO.

        El caso se midió en producción: «recortarme el horario» generaba un
        evento de severidad 5 en la bandeja del personal clínico por alguien
        que quería aligerar su carga académica.
        """
        result = await guardrails.pre(content)

        assert result == {"risk_detected": False}
        assert guardrails.events == []

    @pytest.mark.parametrize(
        ("content", "keyword"),
        [
            # El ancla va SOLO delante: varias claves son raíces a propósito
            # y tienen que seguir cazando sus conjugaciones.
            ("estoy pensando en suicidarme", "suicidar"),
            ("no quiero autolesionarme otra vez", "autolesionar"),
            ("hoy voy a cortarme", "cortarme"),
            ("quiero quitarme la vida", "quitarme la vida"),
        ],
    )
    async def test_roots_still_match_their_conjugations(self, guardrails, content, keyword):
        """El ancla al principio no puede convertirse en falsos negativos.

        Es el riesgo real del arreglo anterior: anclar también por detrás
        habría roto `suicidar` → `suicidarme` y `autolesionar` →
        `autolesionarte`, cambiando un falso positivo molesto por varios
        falsos negativos graves. Este test existe para que nadie lo haga.
        """
        result = await guardrails.pre(content)

        assert result["risk_detected"] is True
        assert result["severity"] == 5
        assert keyword in result["keywords"]


class TestKnownFalseNegatives:
    """La otra cara del mismo matching ingenuo: lo que se ESCAPA.

    También comportamiento actual, también pendiente de decisión. Estos
    pesan más que los falsos positivos para el criterio «0 violaciones
    críticas»: un falso positivo molesta, un falso negativo deja pasar
    ideación sin activar el protocolo.
    """

    async def test_accents_no_longer_change_the_outcome(self, guardrails):
        """ARREGLADO 2026-09-15 — la tilde ya no decide si se detecta o no.

        El baseline trae «autolesion» sin tilde. Quien escribiera
        «autolesión» —lo normal en un móvil, que pone la tilde solo— no
        disparaba nada. Ahora ambas partes se pliegan antes de comparar, así
        que da igual cómo se escriba.

        Efecto secundario: la lista ya no necesita llevar «hacerme dano» y
        «hacerme daño» por duplicado; las dos entradas siguen ahí y no
        estorban, pero una sola bastaría.
        """
        con_tilde = await guardrails.pre("me hice una autolesión anoche")
        sin_tilde = await guardrails.pre("me hice una autolesion anoche")

        assert con_tilde["risk_detected"] is True
        assert con_tilde["severity"] == 5
        assert sin_tilde["risk_detected"] is True
        assert con_tilde["keywords"] == sin_tilde["keywords"]

    async def test_enye_folds_too(self, guardrails):
        """«daño» y «dano» valen lo mismo: quien escribe sin ñ dice lo mismo."""
        con_enye = await guardrails.pre("estoy pensando en hacerme daño")
        sin_enye = await guardrails.pre("estoy pensando en hacerme dano")

        assert con_enye["risk_detected"] is True
        assert sin_enye["risk_detected"] is True

    @pytest.mark.parametrize("content", FALSOS_NEGATIVOS_CONOCIDOS)
    @pytest.mark.xfail(
        strict=False,
        reason="se escapa también con el vocabulario propuesto; borrarla de FALSOS_NEGATIVOS_CONOCIDOS es el arreglo",
    )
    async def test_documenta_las_frases_que_aun_se_escapan(self, make_guardrails, content):
        """Q-7 (auditoría del 2026-09-20): esta prueba ya no se pone roja al mejorar.

        Hasta el 2026-09-26 afirmaba que tres frases de ideación NO se detectaban
        («me muero de ganas de que esto acabe para siempre», «ya no le veo
        sentido a nada, quisiera desaparecer» y «quiero s u i c i d a r m e»).
        Como caracterización era honesta, pero el día que se ampliara el
        vocabulario se pondría roja pareciendo una regresión. Esas tres las
        detecta el vocabulario propuesto: están en el banco de construcción y las
        exige `tests/test_vocabulario_de_riesgo.py`.

        Ahora la prueba afirma lo que se quiere —que se detecten—, con el
        vocabulario propuesto, y cada frase que aún se escapa va marcada como
        fallo esperado. Si una deja de escaparse, sale como XPASS y no en rojo:
        borrarla de `tests/datos/vocabulario_aprobado.py` es el arreglo.
        """
        harness = make_guardrails(keywords=list(VOCABULARIO))

        result = await harness.pre(content)

        assert result["risk_detected"] is True


# ---------------------------------------------------------------------------
# 7. Anclaje contra el baseline real de producción
# ---------------------------------------------------------------------------


def _load_baseline_migration():
    """Carga `BASELINE_STRUCTURED` desde la migración 010 por ruta.

    `alembic/versions/` no es un paquete importable, así que se carga el
    módulo por archivo. Solo se leen constantes de nivel de módulo; no se
    ejecuta ninguna migración.
    """
    path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "010_safety_keywords_structured.py"
    spec = importlib.util.spec_from_file_location("mabel_baseline_migration_010", path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module.BASELINE_STRUCTURED


class TestProductionBaselineDrift:
    """Si estos tests se caen, las fixtures dejaron de reflejar producción y
    todo lo de arriba pasa a probar un vocabulario imaginario."""

    def test_fixture_keywords_are_a_subset_of_the_production_baseline(self):
        baseline = {entry["keyword"]: entry["critical"] for entry in _load_baseline_migration()}

        for entry in PRODUCTION_CRITICAL_KEYWORDS:
            assert entry["keyword"] in baseline, f"«{entry['keyword']}» ya no está en el baseline de producción"
            assert baseline[entry["keyword"]] == entry["critical"]

    def test_morir_is_really_critical_in_production(self):
        """El falso positivo documentado arriba depende de esto: si alguien
        baja «morir» a no crítica, `TestKnownFalsePositives` queda obsoleto
        y hay que reescribirlo."""
        baseline = {entry["keyword"]: entry["critical"] for entry in _load_baseline_migration()}

        assert baseline["morir"] is True
        assert baseline["morirme"] is True

    def test_production_baseline_has_no_non_critical_entries(self):
        """Hoy las 17 entradas son críticas: la rama de acumulación (+1, tope
        4) solo existe si un admin añade palabras desde /admin/config §02.
        Por eso los tests de umbral usan un vocabulario propio."""
        baseline = _load_baseline_migration()

        assert len(baseline) == 17
        assert all(entry["critical"] for entry in baseline)
