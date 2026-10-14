## ADDED Requirements

### Requirement: El correo del inicio de sesión y de la recuperación tiene tope
`POST /auth/login` y `POST /auth/forgot-password` SHALL rechazar con un 422 y el mensaje «El email es demasiado largo» todo correo que pase de 254 caracteres, medido tal como llega y antes de normalizarlo. El rechazo SHALL ocurrir antes de entrar a la ruta: ese correo NO SHALL quedar como clave en el limitador de intentos ni dejar fila en la bitácora. Un correo de 254 caracteres o menos SHALL seguir su camino normal.

#### Scenario: Un correo por encima del tope no llega a ninguna parte
- **GIVEN** la aplicación entera, con el servicio de acceso y la bitácora sustituidos
- **WHEN** llega un inicio de sesión o una recuperación con un correo de 255 caracteres, o de dos millones
- **THEN** la respuesta es 422 con «El email es demasiado largo», el servicio no recibe ninguna llamada, el limitador no tiene ninguna clave y la bitácora no tiene ninguna fila
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_un_correo_por_encima_del_tope_no_llega_a_ninguna_parte`, `::test_un_correo_de_megas_tampoco`

#### Scenario: En el tope, el intento cuenta
- **WHEN** llega un correo de exactamente 254 caracteres, o un correo corriente con espacios alrededor
- **THEN** la ruta se ejecuta y el intento queda contado con el correo normalizado
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_en_el_tope_sigue_su_camino`, `::test_un_correo_corriente_con_espacios_alrededor_entra`

#### Scenario: Se mide lo que llega
- **WHEN** llega un correo corto entre megas de espacios
- **THEN** se rechaza sin recortarlo ni pasarlo a minúsculas
- **Verificado por**: `backend/tests/test_tope_del_correo.py::test_el_tope_mide_lo_que_llega_y_no_lo_que_queda_al_recortar`

#### Scenario: Guarda invertida
- **WHEN** se quita la comprobación del tope de `correo_de_acceso`, o se mide después de normalizar
- **THEN** cae `test_un_correo_por_encima_del_tope_no_llega_a_ninguna_parte`, o `test_el_tope_mide_lo_que_llega_y_no_lo_que_queda_al_recortar`
- **Verificado por**: mutaciones A1-M1 y A1-M18 (`tasks.md`, grupo 2)
