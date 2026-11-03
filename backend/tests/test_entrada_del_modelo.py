"""Lo que el chat le da al modelo no cambia al partir `chat_service.py` (A-7, cambio `archivos-grandes`).

Qué protege. El prompt de sistema y los mensajes de cada llamada al modelo son
lo que decide qué dice Mabel: el corchete del primer turno (el check-in y las
líneas de crisis que el prompt fijo no nombra), el sufijo del modo voz, la
limpieza del markdown del historial, el recorte de la ventana del fine-tune y la
instrucción del saludo. La partición de `chat_service.py` movió todo eso a
`services/chat/` sin reescribirlo, y esta prueba lo demuestra: caso por caso, lo
que llega al modelo es byte a byte lo que llegaba antes de partir.

Cómo. El `ChatService` real con los dobles de `test_lineas_de_crisis_en_el_prompt.py`
(un modelo que anota lo que recibe), para el envío y para el saludo, con los dos
motores declarados (`mabel_gemma4`, con prompt fijo y ventana, y `gemini`) y una
ficha que nadie declara (`generic`), con voz y sin ella, con check-in y sin él,
con las líneas configuradas o el respaldo, con historial (y con un historial que
no cabe en la ventana) y sin él. Lo esperado se capturó del código anterior a la
partición (`7c4dbf9`) y está en `tests/datos/entrada_del_modelo.json`; el prompt
de sistema se guarda como el prompt base de su ficha más lo que se le anexa.

`REGENERAR_ENTRADA_DEL_MODELO=1` reescribe el archivo. Solo es legítimo con un
cambio de la entrada hecho a propósito y revisado: si cambia sin querer, el cambio
es el defecto.
"""

from __future__ import annotations

import json
import os
from pathlib import Path

import pytest

from app.core.firma_de_turnos import firmar_turno
from app.services.llm.prompts import MABEL_GEMMA4_SYSTEM_PROMPT, MABEL_GENERICO_SYSTEM_PROMPT
from tests.test_lineas_de_crisis_en_el_prompt import BIENESTAR, SALVAVIDAS, make_harness

DATOS = Path(__file__).resolve().parent / "datos" / "entrada_del_modelo.json"
REGENERAR = os.environ.get("REGENERAR_ENTRADA_DEL_MODELO") == "1"

BASES = {
    "MABEL_GEMMA4_SYSTEM_PROMPT": MABEL_GEMMA4_SYSTEM_PROMPT,
    "MABEL_GENERICO_SYSTEM_PROMPT": MABEL_GENERICO_SYSTEM_PROMPT,
}

CHECKIN_COMPLETO = {
    "mood": 3,
    "energy": 1,
    "stress": 4,
    "sleep_quality": "mal",
    "sleep": 4.5,
    "loneliness": 2,
    "focus": ["Academico", "Familiar"],
    "focus_other": "  el trabajo de grado  ",
    "note": "  semana muy dura  ",
}
# Lo que la instrucción del saludo tiene que descartar: booleanos, etiquetas que no
# existen y textos en blanco (ver `instruccion_del_saludo`).
CHECKIN_RARO = {
    "mood": True,
    "energy": 9,
    "stress": True,
    "sleep_quality": "fatal",
    "sleep": False,
    "loneliness": "2",
    "focus": "Pareja",
    "focus_other": "   ",
    "note": 42,
}
LINEAS_CONFIGURADAS = [
    SALVAVIDAS,
    BIENESTAR,
    {"name": "Línea Púrpura", "number": "018000112137"},
    {"name": "La de la propia universidad", "number": "POR_DEFINIR"},
]
HISTORIAL_CON_MARKDOWN = [
    {"role": "user", "content": "Hola, *estoy* cansada"},
    {
        "role": "assistant",
        "content": (
            "**Te entiendo.** Prueba esto:\n- respira _hondo_\n- escribe `tres` cosas\n1. Descansa\n"
            "# Título\n[enlace](https://ejemplo.invalid)"
        ),
    },
    {"role": "user", "content": "Gracias, ¿y si no puedo dormir?"},
    {"role": "assistant", "content": "__Mmm__, cuéntame más."},
]
# Un historial que no cabe en la ventana de Mabel-Gemma4 v1 (8192 − 1000 − 256 fichas
# estimadas): salen los turnos más viejos.
HISTORIAL_LARGO = [
    {"role": "user" if i % 2 == 0 else "assistant", "content": f"Turno {i}: " + "pa " * 700} for i in range(12)
]


def _envio(motor, *, voz=False, checkin=None, lineas=None, historial=None, sin_historial_con=None):
    return {
        "tipo": "envio",
        "motor": motor,
        "voz": voz,
        "checkin": checkin,
        "lineas": lineas,
        "historial": historial,
        "contexto_firmado": sin_historial_con,
    }


def _saludo(motor, *, voz=False, checkin=None, lineas=None):
    return {"tipo": "saludo", "motor": motor, "voz": voz, "checkin": checkin, "lineas": lineas}


CASOS = {
    "envio-mabel-sin-nada": _envio("mabel_gemma4"),
    "envio-mabel-checkin": _envio("mabel_gemma4", checkin=CHECKIN_COMPLETO),
    "envio-mabel-checkin-lineas": _envio("mabel_gemma4", checkin=CHECKIN_COMPLETO, lineas=LINEAS_CONFIGURADAS),
    "envio-mabel-voz-historial": _envio("mabel_gemma4", voz=True, lineas=[BIENESTAR], historial=HISTORIAL_CON_MARKDOWN),
    "envio-mabel-ventana": _envio(
        "mabel_gemma4", checkin=CHECKIN_COMPLETO, lineas=[SALVAVIDAS], historial=HISTORIAL_LARGO
    ),
    "envio-mabel-sin-historial-contexto": _envio("mabel_gemma4", voz=True, sin_historial_con=HISTORIAL_CON_MARKDOWN),
    "envio-gemini-sin-nada": _envio("gemini"),
    "envio-gemini-checkin-lineas-voz": _envio(
        "gemini", voz=True, checkin=CHECKIN_COMPLETO, lineas=LINEAS_CONFIGURADAS, historial=HISTORIAL_CON_MARKDOWN
    ),
    "envio-gemini-ventana": _envio("gemini", historial=HISTORIAL_LARGO),
    "envio-generico-voz-contexto": _envio(
        "generic", voz=True, checkin=CHECKIN_COMPLETO, sin_historial_con=HISTORIAL_CON_MARKDOWN
    ),
    "saludo-mabel-sin-checkin": _saludo("mabel_gemma4"),
    "saludo-mabel-checkin-lineas": _saludo("mabel_gemma4", checkin=CHECKIN_COMPLETO, lineas=LINEAS_CONFIGURADAS),
    "saludo-mabel-voz": _saludo("mabel_gemma4", voz=True, checkin=CHECKIN_COMPLETO),
    "saludo-gemini-checkin-voz-lineas": _saludo("gemini", voz=True, checkin=CHECKIN_COMPLETO, lineas=[BIENESTAR]),
    "saludo-gemini-sin-nada": _saludo("gemini"),
    "saludo-gemini-checkin-raro": _saludo("gemini", checkin=CHECKIN_RARO),
    "saludo-generico-checkin-vacio": _saludo("generic", checkin={"otra_clave": 1}),
}


async def _lo_que_recibe_el_modelo(caso: dict) -> dict:
    h = make_harness(
        provider_name=caso["motor"],
        hotlines=caso["lineas"],
        checkin=caso["checkin"],
        save_history=caso.get("historial") is not None,
    )
    if caso["tipo"] == "saludo":
        await h.service.generate_greeting(h.session.id, h.user.id, voice_mode=caso["voz"])
    else:
        for turno in caso.get("historial") or []:
            h.message_repo.created.append(dict(turno))
        contexto = None
        if caso.get("contexto_firmado"):
            contexto = [
                {**turno, "firma": firmar_turno(h.session.id, turno["role"], turno["content"])}
                for turno in caso["contexto_firmado"]
            ]
        async for _ in h.service.send_message(
            h.session.id, h.user.id, "Me siento **muy** sola esta noche", voice_mode=caso["voz"], contexto=contexto
        ):
            pass
    llamada = h.llm.calls[0]
    sistema = llamada["system_prompt"]
    base = next(nombre for nombre, texto in BASES.items() if sistema.startswith(texto))
    return {
        "prompt_de_sistema": {"base": base, "anexo": sistema[len(BASES[base]) :]},
        "mensajes": [{"role": m["role"], "content": m["content"]} for m in llamada["messages"]],
    }


def _guardados() -> dict:
    return json.loads(DATOS.read_text(encoding="utf-8")) if DATOS.exists() else {}


@pytest.mark.parametrize("nombre", sorted(CASOS))
async def test_la_entrada_del_modelo_no_cambia(nombre):
    actual = await _lo_que_recibe_el_modelo(CASOS[nombre])
    if REGENERAR:
        guardados = _guardados()
        guardados[nombre] = actual
        DATOS.write_text(json.dumps(guardados, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        return
    esperado = _guardados().get(nombre)
    assert esperado is not None, f"falta el caso {nombre} en {DATOS.name}: genéralo sobre el código de antes"
    assert actual["prompt_de_sistema"] == esperado["prompt_de_sistema"], (
        f"{nombre}: el prompt de sistema cambió (base {actual['prompt_de_sistema']['base']}, "
        f"anexo de {len(actual['prompt_de_sistema']['anexo'])} caracteres; esperado de "
        f"{len(esperado['prompt_de_sistema']['anexo'])})"
    )
    assert actual["mensajes"] == esperado["mensajes"], f"{nombre}: los mensajes que recibe el modelo cambiaron"


def test_no_sobra_ningun_caso_guardado():
    sobran = sorted(set(_guardados()) - set(CASOS))
    assert not sobran, f"casos guardados que ya no se prueban: {sobran}"


def test_los_casos_recorren_lo_que_tienen_que_recorrer():
    """Cada rama de la entrada sale en algún caso: si un caso deja de ejercitarla, la prueba no vigila nada."""
    guardados = _guardados()
    if REGENERAR or not guardados:
        pytest.skip("se comprueba sobre el archivo ya generado")
    textos = {nombre: json.dumps(caso, ensure_ascii=False) for nombre, caso in guardados.items()}
    assert "[MODO VOZ ACTIVO]" in textos["envio-gemini-checkin-lineas-voz"]
    assert "[LÍNEAS DE CRISIS VIGENTES]" in textos["envio-gemini-sin-nada"]
    assert "Check-in que el estudiante reportó" in textos["envio-mabel-checkin"]
    assert "Líneas de crisis vigentes, además de las que ya conoces" in textos["envio-mabel-checkin-lineas"]
    assert "**Te entiendo.**" not in textos["envio-mabel-voz-historial"]
    assert "Turno 0:" not in textos["envio-mabel-ventana"], "el historial largo no se recortó"
    assert "Turno 0:" in textos["envio-gemini-ventana"], "sin ventana declarada, Gemini no recorta"
    assert "Focos de preocupación: Academico, Familiar" in textos["saludo-mabel-checkin-lineas"]
    assert "True/10" not in textos["saludo-gemini-checkin-raro"]
