"""Cada guion de `backend/scripts/` se importa, sin ejecutar su `main` (revisión de lo integrado, 2026-10-17).

Qué protege. La aplicación no importa los guiones, así que ninguna prueba los
cargaba entera: cuando el cambio `motores-declarados` (C1) retiró
`app/services/llm/fine_tune.py`, `scripts/medir_derivacion_del_modelo.py` dejó de
arrancar y nada lo vio. Esta prueba los importa todos, como lo hace
`python -m scripts.<guion>` antes de llegar a su `main`: si uno importa algo que
ya no existe, cae nombrándolo.

Importarlos no hace nada más, y una segunda prueba lo exige: todo guion pone su
arranque tras `if __name__ == "__main__"`. `muestrear_transacciones.py` no lo
hacía —leía la duración de `sys.argv` y conectaba a la base al importarse— y se
arregló con esta prueba.
"""

from __future__ import annotations

import importlib
from pathlib import Path

import pytest

CARPETA = Path(__file__).resolve().parents[1] / "scripts"
GUIONES = sorted(ruta.stem for ruta in CARPETA.glob("*.py") if ruta.stem != "__init__")


def test_encuentra_los_guiones():
    """Que la lista no salga vacía por un cambio de carpeta: la prueba de abajo no vería nada."""
    assert "medir_derivacion_del_modelo" in GUIONES and "banco_de_prompts" in GUIONES, GUIONES


@pytest.mark.parametrize("guion", GUIONES)
def test_cada_guion_protege_su_arranque(guion):
    codigo = (CARPETA / f"{guion}.py").read_text(encoding="utf-8")

    assert 'if __name__ == "__main__":' in codigo, (
        f'scripts/{guion}.py no pone su arranque tras `if __name__ == "__main__"`: importarlo lo ejecutaría'
    )


@pytest.mark.parametrize("guion", GUIONES)
def test_cada_guion_se_importa(guion):
    """Como `python -m scripts.<guion>` antes de su `main`: sin red, sin base y sin argumentos."""
    importlib.import_module(f"scripts.{guion}")
