"""Sin historial, Mabel no titula la conversación.

Qué protege. Una promesa de privacidad de `CLAUDE.md`: el nombre que Mabel
pone a una conversación tras el primer intercambio (`_maybe_title_session`)
nunca se genera con `save_history=false`, porque un título es un resumen de
un contenido que el estudiante pidió no guardar. Solo la vigilaba la
condición dentro de la función; quitarla pasaba la suite en verde (CAL2-05
de la auditoría del 2026-09-24).

Se prueba por el camino completo del envío, no llamando a la función
suelta: lo que importa es que en un turno real no haya una segunda llamada
al modelo ni un `topic_hint` en el cierre. La contraprueba, con historial,
demuestra que el titulado sí se dispara cuando corresponde; sin ella, un
arnés que nunca titulara también pasaría.
"""

from __future__ import annotations

from tests.test_lineas_de_crisis_en_el_prompt import enviar, make_harness


async def test_sin_historial_no_se_genera_titulo():
    h = make_harness(save_history=False)
    h.session.topic_hint = None  # sin nombre, el titulado se intentaría

    eventos = await enviar(h)

    assert len(h.llm.calls) == 1, (
        f"con el historial apagado hubo {len(h.llm.calls)} llamadas al modelo: la segunda es el titulado"
    )
    assert not any('"topic_hint"' in e for e in eventos), "el cierre trajo un título sin historial"


async def test_con_historial_si_se_titula():
    h = make_harness(save_history=True)
    h.session.topic_hint = None

    await enviar(h)

    assert len(h.llm.calls) == 2, "con historial, el primer intercambio tiene que pedir un título"
