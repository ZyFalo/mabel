## ADDED Requirements

### Requirement: El primer freno corta a la tercera repetición
El freno de repeticiones de la envoltura SHALL cortar una respuesta cuando un mismo fragmento aparece tres veces en su cola, y NO SHALL cortarla cuando aparece dos. Una respuesta de crisis que insiste dos veces en la misma línea, como le pide el prompt, SHALL llegar entera.

#### Scenario: Insistir dos veces no es un bucle
- **GIVEN** una respuesta de crisis de más de 240 caracteres que dice dos veces «Llama a la Línea 106» y una vez «llama al 123»
- **WHEN** pasa por la envoltura
- **THEN** llega entera y sin ningún corte anotado
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_insistir_dos_veces_en_la_misma_linea_no_es_un_bucle`

#### Scenario: A la tercera, sí
- **WHEN** la misma respuesta repite la frase una tercera vez
- **THEN** la envoltura corta con el motivo `degeneracion`
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py::TestElFreno::test_a_la_tercera_repeticion_ya_es_un_bucle`

#### Scenario: Guardas invertidas
- **WHEN** `_REPETICIONES_PARA_CORTAR` pasa a 2, o a 4
- **THEN** cae la primera prueba, o la segunda
- **Verificado por**: mutaciones A1-M5 y A1-M6 (`tasks.md`, grupo 4)

### Requirement: La frase fija del filtro de identidad es la que eligió el PO
Cuando el filtro de identidad corta, la frase que sustituye a lo cortado SHALL ser «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?». La frase SHALL pasar por el propio filtro sin que el filtro la corte.

#### Scenario: El filtro corta y dice la frase
- **GIVEN** las ocho filtraciones reales del corpus de identidad
- **WHEN** pasan por la envoltura
- **THEN** lo que ve el estudiante termina en la frase fija, y en ningún caso nombra el modelo, su familia ni quién lo hizo
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py` (las pruebas del filtro comparan con `FRASE_DE_IDENTIDAD`) y el corpus entero en tres troceos

#### Scenario: La frase no se corta a sí misma
- **WHEN** el modelo escribe exactamente la frase fija
- **THEN** llega tal cual y sin ningún corte
- **Verificado por**: `backend/tests/test_proveedor_vigilado.py` (la prueba que pasa `FRASE_DE_IDENTIDAD` por la envoltura)
