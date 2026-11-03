"""Las dos bases de las respuestas: qué dice el contrato publicado de cada campo (D3, `contratos-en-las-fronteras`).

Por qué existe. Pydantic publica como opcional todo campo con valor por defecto,
aunque el servidor lo envíe siempre: `UserAdminDetail` exigía 6 de sus 24 campos y
llegaban los 24. Los tipos que el cliente genera del contrato marcaban entonces
`?:` decenas de campos que nunca faltan, y el panel se llenaba de `??` defensivos.

- `Respuesta`: la base de toda respuesta que se serializa entera. En el contrato
  (modo serialización), cada campo es requerido: llega siempre, con su valor o con
  `null`. Solo cambia el esquema publicado, no lo que se envía.
- `RespuestaConClavesOpcionales`: la base de las pocas respuestas con claves que
  pueden faltar (el Resumen con `safety_hidden_for_cohort`, `/llm/health` con el
  motor y su diagnóstico, los eventos del chat). Sus rutas declaran
  `response_model_exclude_unset=True`, así que una clave que nadie rellenó no viaja,
  y en el contrato los campos con valor por defecto siguen opcionales.

`tests/test_contrato_publicado.py` vigila el emparejamiento: lo que llega siempre
se publica requerido, y una ruta con claves que pueden faltar declara
`response_model_exclude_unset`.
"""

from pydantic import BaseModel, ConfigDict


class Respuesta(BaseModel):
    """Una respuesta que se serializa entera: en el contrato, cada campo es requerido."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class RespuestaConClavesOpcionales(BaseModel):
    """Una respuesta con claves que pueden faltar: su ruta declara `response_model_exclude_unset=True`."""
