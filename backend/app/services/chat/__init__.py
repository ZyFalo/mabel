"""Las piezas del chat que no orquestan el turno (cambio `archivos-grandes`, 2026-11-03).

`services/chat_service.py` orquesta el turno, el saludo y el título; aquí vive lo
que ese turno usa y se puede leer sin él, todo en funciones puras:

- `lineas_de_crisis.py`: cuáles valen, cuáles reconocen la segunda capa y la guarda
  de números, y cómo se le dan al modelo;
- `entrada_del_modelo.py`: el prompt de sistema y los mensajes de un turno y del
  saludo (el corchete del primer turno, el modo voz, la ventana);
- `avisos_del_turno.py`: lo que lee el estudiante cuando un turno o un saludo no
  llega.

Hasta esa fecha todo esto estaba en `chat_service.py`, que había llegado a 1 918
líneas. Se movió tal cual. `chat_service.py` no reexporta nada: las pruebas, los guiones y
el router importan cada nombre de su módulo (`tests/test_nombres_del_chat.py`).
"""
