"""Reescribe los datos de prueba que fijan los textos de la institución (cambio `institucion-en-un-sitio`).

Cuándo se corre. `tests/test_la_institucion_del_servidor.py::TestLosTextosNoCambian` compara
lo que el código produce hoy con tres archivos de `tests/datos/`:

- `prompt_fijo_mabel_v1.txt`: el prompt con el que se entrenó el fine-tune (decisión 38);
- `prompt_generico.txt`: el prompt del motor genérico, el que se mide con el banco de prompts;
- `textos_de_hoy.json`: la frase de identidad, el sufijo del modo voz y los siete correos.

Si cambias la institución (`app/core/institucion.py`), esa prueba cae a propósito: el modelo
recibiría un prompt con el que no se entrenó. Cuando ya decidiste qué hacer con el fine-tune
(`docs/COMO_ADAPTAR_A_OTRA_UNIVERSIDAD.md` §6), este guion reescribe los tres archivos con lo que
el código produce AHORA.

NO lo corras para «arreglar» una prueba que cae sin que hayas tocado la institución: entonces
algún texto cambió sin querer, y esa prueba es la que lo ha visto.

Uso, desde `backend/`:

    python -m scripts.regenerar_textos_de_la_institucion
"""

from __future__ import annotations

import json
from pathlib import Path

from tests.datos.textos_de_la_institucion import textos_que_nombran_a_la_universidad

DATOS = Path(__file__).resolve().parents[1] / "tests" / "datos"
LOS_DOS_PROMPTS = {
    "prompt_fijo_mabel_v1": "prompt_fijo_mabel_v1.txt",
    "prompt_generico": "prompt_generico.txt",
}


def main() -> None:
    textos = textos_que_nombran_a_la_universidad()

    for nombre, archivo in LOS_DOS_PROMPTS.items():
        (DATOS / archivo).write_bytes(textos[nombre].encode("utf-8"))

    resto = {nombre: texto for nombre, texto in textos.items() if nombre not in LOS_DOS_PROMPTS}
    (DATOS / "textos_de_hoy.json").write_text(
        json.dumps(resto, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8"
    )
    print(f"{len(textos)} textos escritos en {DATOS}")


if __name__ == "__main__":
    main()
