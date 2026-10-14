## ADDED Requirements

### Requirement: La firma de turnos tiene sus tres guardas verificadas
La clave con la que se firman los turnos de una conversación sin historial SHALL derivarse de `JWT_SECRET` con la etiqueta propia de los turnos, y NO SHALL ser el secreto tal cual. La verificación de una firma SHALL compararla en tiempo constante. Solo los roles `user` y `assistant` SHALL poder firmarse o verificarse.

#### Scenario: La clave es derivada
- **WHEN** se firma un turno
- **THEN** la firma es la que sale del HMAC del secreto con la etiqueta de los turnos, y no la que saldría firmando con el secreto
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestLaClaveSeDerivaConSuEtiqueta`

#### Scenario: La comparación no delata nada por tiempo
- **WHEN** se lee el código de `turno_es_valido`
- **THEN** compara con `hmac.compare_digest` y no con una igualdad
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestLaComparacionEsEnTiempoConstante`

#### Scenario: Ningún otro rol se firma
- **WHEN** se pide firmar o verificar un turno con el rol `system`, `tool` u otro
- **THEN** no se firma, y no verifica aunque la firma esté bien construida
- **Verificado por**: `backend/tests/test_firma_de_turnos.py::TestSoloSeFirmanLosRolesDeUnaConversacion`

#### Scenario: Guardas invertidas
- **WHEN** se firma con el secreto sin derivar, se cambia la etiqueta, se compara con `==` o se añade `system` a los roles
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A1-M9 a A1-M12 (`tasks.md`, grupo 7)
