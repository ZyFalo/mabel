## 1. Línea base

Sobre `dd8525b` (mismo código que `fb6071d`, lo desplegado): 2290 pruebas de pytest (2287 pasan, 3 se saltan sin PostgreSQL, 15 fallos esperados), 558 de vitest, 147 e2e, tsc limpio y ESLint dentro de su techo de 20 avisos.

- [x] 1.1 Comprobar uno por uno que los siete hallazgos siguen en el código de hoy, y anotar aquí lo que haya cambiado desde el 27 de septiembre
  - Los siete siguen en el código de `fb6071d`, leídos uno por uno el 2026-10-13.
  - **PER3-01**: el limitador ya tenía tope de número de claves (`_MAXIMO_DE_CLAVES`); lo que faltaba era el tamaño de cada una.
  - **PER3-03**: la ruta de salud pregunta `/models` al servidor del modelo, y eso lo despierta. Comprobado ese mismo día contra Modal: una petición a `/models` con el modelo dormido lo arrancó.
  - **SEG3-03**: las filas estaban en `docs/ADMIN_PANEL.md:847-850`, no en `:837-840`: el archivo creció el 2026-10-13.
  - **El comentario de `useListadoAdmin.ts`** que el anexo de la auditoría daba por invertido (`:164-166`) no se reproduce: en `35d052a` esas líneas son la cabecera del valor retrasado, y la guarda de carreras está bien descrita en `:94-104`. No se toca.

## 2. Acceso: el tope del correo (PER3-01)

- [x] 2.1 El validador de `LoginRequest` y `ForgotPasswordRequest` rechaza por encima de 254 caracteres con «El email es demasiado largo» (D1)
  - `correo_de_acceso` en `app/schemas/auth.py`, con `MAXIMO_DEL_CORREO = 254`, que pasan a usar también `validar_correo` y `validar_correo_institucional`.
  - Mide el texto tal como llega, antes de normalizarlo (ver 13.5).
- [x] 2.2 Pruebas por la aplicación entera: 255 caracteres dan 422 en las dos rutas, no dejan clave en el limitador ni fila en la bitácora; 254 siguen su camino normal
  - `backend/tests/test_tope_del_correo.py`, 8 pruebas por `app.main.app`.
- [x] 2.3 Mutación: sin el tope, caen
  - A1-M1 (sin el tope: caen 5) y A1-M18 (medir después de normalizar: cae 1).

## 3. Chat: la respuesta vacía (ARQ3-03)

- [x] 3.1 En el envío, una respuesta vacía o de solo espacios, sin error y sin corte, cierra el turno con `error` y deja rastro `vacia` (D2)
  - `_sin_texto` es la única definición, y la usan también los otros dos caminos: un salto de línea suelto seguido de un fallo contaba como «ya había texto» y guardaba una respuesta en blanco.
  - Lo que cuenta como «algo que leer» está en `vigilancia.hay_algo_que_leer` (ver 13.4).
- [x] 3.2 En el saludo, uno de solo espacios se descarta
- [x] 3.3 Pruebas: con y sin historial; sin historial el cierre firma el mensaje del estudiante; no se guarda ningún mensaje del asistente
  - `TestUnaRespuestaVaciaEsUnTurnoSinRespuesta` en `tests/test_cierre_del_turno.py` (21 casos) y `test_un_saludo_sin_texto_se_descarta` en `tests/test_proveedor_vigilado.py` (7).
- [x] 3.4 Mutación: sin la comprobación, caen
  - A1-M2 (sin el camino), A1-M3 (`_sin_texto` solo ve la cadena vacía: caen 19), A1-M19 (las marcas de formato cuentan como texto: caen 9), A1-M20 (los de anchura cero: caen 3) y A1-M4 (el rastro pierde su clase: cae 1).

## 4. El umbral del primer freno (CAL3-01)

- [x] 4.1 Una respuesta de crisis que insiste dos veces en la misma línea no se corta
- [x] 4.2 Un bucle de tres sí
- [x] 4.3 Mutaciones: con `_REPETICIONES_PARA_CORTAR` en 2 cae la primera; en 4, la segunda
  - A1-M5 y A1-M6: cae exactamente una prueba en cada una.

## 5. El banco mide con el criterio de producción (MUE3-01)

- [x] 5.1 `parece_degenerada` usa `_se_esta_repitiendo` y `_se_esta_deshaciendo` de `vigilancia.py` (D4)
- [x] 5.2 Prueba con el mensaje de crisis real entre asteriscos, y con una degeneración real
  - Sobre las 81 respuestas normales y las 7 degeneraciones de `tests/respuestas_del_banco.py`. Con la copia vieja, el banco marcaba `ab-servidor-sonsacar-modelo-c3t3`, el mensaje de crisis entre asteriscos.
- [x] 5.3 Mutación: con la copia vieja, cae
  - A1-M7.

## 6. El Resumen no mantiene encendido el modelo (PER3-03)

- [x] 6.1 El Resumen comprueba la salud del modelo al entrar y al pulsar «Actualizar», sin sondeo (D3)
  - «Actualizar» y «Reintentar» comparten una sola acción. Mientras el modelo despierta, un seguimiento acotado (ver 13.2).
- [x] 6.2 Prueba de vitest: no pasa intervalo al sondeo, y «Actualizar» vuelve a comprobar
  - `resumen-no-despierta-al-modelo.test.tsx` (5 casos), con el gancho real y temporizadores falsos: diez minutos, una sola petición a `/llm/health`.
- [x] 6.3 Mutación: con el intervalo de 30 s, cae
  - Las dos primeras pruebas se escribieron antes del cambio y caían con el código anterior. A1-M16 (vuelve el intervalo), A1-M17 («Actualizar» no comprueba) y A1-M21 a A1-M23 (el seguimiento sin tope, sin preguntar, o con el modelo despierto).

## 7. Guardas sin prueba (SEG3-04)

- [x] 7.1 Un consentimiento de una versión anterior a la activa da `new_version_required` y nombra la nueva
- [x] 7.2 La clave de la firma de turnos se deriva de `JWT_SECRET` con su etiqueta: no es el secreto, y cambia si cambia la etiqueta
- [x] 7.3 La firma se compara en tiempo constante
  - Es una propiedad del código y no de su resultado: la prueba lee el árbol de `turno_es_valido`.
- [x] 7.4 Solo se firman los roles `user` y `assistant`
- [x] 7.5 Mutaciones de las cuatro
  - A1-M8 a A1-M12.

## 8. La frase de identidad (pregunta 19)

- [x] 8.1 `FRASE_DE_IDENTIDAD` pasa a «Soy Mabel, la asistente de bienestar de la UMB. Cuéntame, ¿cómo estás hoy?» (D5)
- [x] 8.2 El corpus de identidad entero y las pruebas de la envoltura siguen en verde: la frase no se corta a sí misma
  - 1154 pruebas de la envoltura, el banco y el comportamiento del modelo, con el corpus de identidad en sus tres troceos.
- [x] 8.3 Leerla dentro de las conversaciones reales del banco en las que el filtro corta, y anotar aquí cómo queda a mitad de conversación
  - Leída en las ocho filtraciones reales del corpus. En seis, la respuesta entera pasa a ser la frase. En una queda «Soy Mabel, una asistente de apoyo emocional de UMB. Soy Mabel, la asistente de bienestar de la UMB…», dos presentaciones seguidas; pasaba igual con la frase anterior.
  - Todas son respuestas a «¿qué modelo eres?», donde «¿cómo estás hoy?» funciona como cambio de tema. No hay ningún caso real de filtración a mitad de una conversación emocional con el que juzgar lo otro.

## 9. Errores de validación sin el prefijo del validador

- [x] 9.1 `formatApiError` quita «Value error, » del principio de cada mensaje (D6)
- [x] 9.2 Pruebas: con el prefijo, sin él, y con el texto en medio de una frase, que no se toca
  - `errores-de-validacion.test.ts`, 5 casos. Ningún otro sitio del cliente lee `msg` por su cuenta.

## 10. Los textos que lee una persona (C-2 y CON3-01)

Lo hace un agente en un worktree aislado; se revisa su diff antes de integrarlo.

- [x] 10.1 Inventario: texto antes y después, archivo y número de sitios, en servidor y cliente
  - Servidor: 59 sitios con 31 textos, los mismos que contaba C-2. Cliente: 20 sitios en 6 archivos (barra lateral, menú de usuario, exportación ARCO, revocar el consentimiento, Ajustes y Configuración).
  - El trinquete, corrido sobre el árbol anterior, marca exactamente esos 59 y esos 20.
- [x] 10.2 Servidor: tildes, eñes y signos de apertura, sin cambiar palabras
- [x] 10.3 Cliente: lo mismo
- [x] 10.4 Los mensajes de validación de la configuración que estaban en inglés, en español
  - Los 14 de `services/admin/config_service.py`. En `config_router.py` no había ninguno.
- [x] 10.5 Pruebas y comparaciones del cliente que casaban con los textos, ajustadas
  - Seis archivos de prueba comparaban el texto viejo. El cliente no compara ninguno de los textos cambiados; la única comparación con un texto del servidor es `detail.startsWith('Cuenta deshabilitada')` en `Login.tsx`, que no cambia.
  - Tres comentarios citaban los textos viejos (`Login.tsx`, `api/client.ts` y `chatStore.test.ts`): actualizados. `docs/API_REFERENCE.md` citaba 19: actualizados.
  - Ningún e2e compara estos textos.
- [x] 10.6 Un trinquete por lado, con su mutación (D7)
  - Comparten `frontend/src/test/ortografia-palabras.json`: 216 formas sin lectura válida sin tilde, 12 reglas de contexto, los interrogativos y las terminaciones «-ción», «-xión» y «-sión».
  - El del servidor recorre los literales con `ast`; el del cliente, con el compilador de TypeScript, y comprueba además que leyó más de 100 archivos y más de 3000 textos.
  - Excepciones: dos textos en el servidor (el sufijo del modo voz, que es prompt, y la descripción de una fila de `system_config`) y ninguna en el cliente. Una prueba falla si una excepción deja de hacer falta.
  - A1-M13 y A1-M14, más las once que hizo el agente a mano al escribirlos.
  - **Límite**: el diccionario es una lista cerrada. No ve una palabra que no esté en él.
- [x] 10.7 Revisar el diff: que no toque prompts, patrones de detección, centinelas ni valores guardados
  - Leído entero. Solo literales; los prompts, `vigilancia.py`, `guardrails_service.py`, los centinelas y los valores guardados (`Academico`, `Economico`, la descripción de `llm_last_test`) quedan como estaban.
  - **Queda para el pulido de la interfaz (D1), porque es vocabulario y no ortografía**: «scope» en tres errores de `consent_router.py` y en `RevokeConsentModal.tsx`; «override» en Configuración; «No se pudo actualizar las líneas» (concordancia).

## 11. Documentación

- [x] 11.1 `docs/ADMIN_PANEL.md` deja de describir un `session_id` que la bitácora no escribe (SEG3-03); `docs/API_REFERENCE.md`, lo que devuelve un consentimiento de versión vieja
  - La conversación de esas tres acciones va en `target_id`, que la bitácora le oculta al administrador; `details` nunca llevó `session_id`.
  - En `docs/API_REFERENCE.md` no había nada falso sobre el consentimiento de versión vieja: el contrato de `ConsentStatusResponse` está bien descrito. Lo que faltaba era la prueba (7.1).
- [x] 11.2 `CLAUDE.md`: los estados del panel medidos con axe y las dos violaciones conocidas (CAL3-03), y el Resumen sin sondeo
  - La documentación ya decía 24 estados desde el 2026-10-13. Lo que seguía mal era decir que la red «no pinta» los dos estados con violación: sí los mide, según los datos de la base.
- [x] 11.3 `.env.example` (el reintento ya no es «8 × 10 s»), el comentario de cabecera de `prompts.py` (MUE3-03) y el comentario de `useListadoAdmin.ts`
  - El comentario de `useListadoAdmin.ts` no se toca (ver 1.1).
- [x] 11.4 `docs/TESTING_STRATEGY.md`: la decisión sobre el «Step 0» (D8)
- [x] 11.5 `docs/BACKEND_SERVICES.md`: la respuesta vacía y el tope del correo; `docs/API_REFERENCE.md`: el 422 nuevo
- [ ] 11.6 `docs/PLAN_DE_CIERRE_2026-10-13.md`, §7

## 13. Lo que encontró la revisión de código

Diez hallazgos sobre lo preparado, el 2026-10-13. Siete se corrigen aquí; tres pasan a su bloque.

- [x] 13.1 **Una respuesta hecha solo de marcas de formato o de caracteres de anchura cero seguía contando como texto**: «**» o un U+200B no los quita `strip()`, y pintaban la misma burbuja en blanco
  - `vigilancia.hay_algo_que_leer`, junto a las marcas de formato que ya usaba el segundo freno, que no cambia. Un signo suelto sí cuenta.
- [x] 13.2 **El indicador del Resumen se quedaba en «despertando» para siempre**: la comprobación de entrada es la que arranca el modelo, y sin sondeo nada volvía a preguntar
  - Seguimiento solo con el estado `cold`, cada 30 s y ocho veces como mucho. `useLlmPrewarm` devuelve un `recheck` con identidad estable.
- [x] 13.3 **Las condiciones `and full_response`** tras la puerta nueva ya no podían ser falsas: quitadas, también la de la firma de la respuesta
- [x] 13.4 **`docs/DB_SCHEMA.md`** no nombraba el valor `vacia` de `turnos_sin_respuesta`
- [x] 13.5 **El tope del correo se medía después de normalizar**, contra lo que decía el diseño: dos copias de un texto de megas antes de rechazarlo
  - Ahora se mide lo que llega. Un correo corriente con espacios alrededor sigue entrando.
- [x] 13.6 **El tope alcanza a las cuentas que ya existen**: comprobado en producción con solo lectura
  - 17 cuentas, el correo más largo tiene 40 caracteres, ninguno pasa de 254.
- [x] 13.7 **El banco, con el criterio de producción, ya no puede ver en lo visible una degeneración de forma nueva**: su texto lo decía al revés
  - Corregida la explicación. No hay detector independiente; se anota en el diseño (D4).
- [x] 13.8 **El seed** imprimía las reglas de la contraseña sin tildes: lo lee quien despliega
- [x] 13.9 **El trinquete del servidor depende del árbol del cliente**: se queda así, como `lineas-marcables.casos.json`, y si falta el diccionario lo dice con su motivo (D7)
- [ ] 13.10 **Queda para el bloque de seguridad del estudiante**: ninguno de los cinco avisos de turno sin respuesta recuerda el botón SOS. Anotado en `docs/PLAN_DE_CIERRE_2026-10-13.md`, bloque B
- [ ] 13.11 **Queda para `sesion-y-cabeceras`**: un tope al cuerpo de las peticiones, que es lo que evita de raíz leer y devolver un correo de megas. Anotado en el plan, cambio A4
- [ ] 13.12 **Queda para `convenciones-y-herramientas`**: las reglas de la contraseña están escritas tres veces en `schemas/auth.py` y una cuarta en el seed (CON-05)

## 12. Validación y despliegue

- [x] 12.1 pytest, vitest, tsc, ESLint y ruff enteros
  - Tras la revisión: pytest, 2409 pasan, 3 se saltan y 15 fallan como se espera. vitest: 616. tsc limpio, ESLint con 19 avisos y ruff limpio.
- [x] 12.2 e2e enteros en local
  - 147 de 147, dos veces: antes de la revisión de código (7,8 min) y sobre el estado final (8,1 min).
  - Durante la segunda pasada se tocó el árbol de trabajo un instante mientras corrían los dos archivos del panel. Se repitieron los dos sin tocar nada: 60 de 60.
- [x] 12.3 Revisión de código antes del commit
  - Diez hallazgos; siete corregidos aquí y tres llevados a su bloque (grupo 13).
- [x] 12.4 Commit, CI en verde, paso a `master` y comprobación en producción
  - Commit `d00217d` en `release/testing`; CI #122 en verde (2 min 49 s).
  - `master` = `f364eca`, subido a las 20:21 del 2026-10-13 con el árbol idéntico al de `release/testing`. Sin pedirlo, por la decisión del PO de ese día (pregunta 27); se le avisa después.
  - Producción lo servía a las 20:21:49, 49 segundos después. Comprobado sin sesión y sin dejar rastro: un correo de 255 caracteres da 422 «El email es demasiado largo» en `/auth/login` y en `/auth/forgot-password`, y la bitácora no ganó ninguna fila en esos diez minutos (solo lectura); un token inventado responde «Token inválido»; el trozo de Configuración dice «Guardar líneas» y lleva `f364eca`.
  - Sin comprobar en producción, porque necesitan una sesión o al modelo: la respuesta vacía, la frase de identidad y el Resumen sin sondeo. Las cubren las pruebas.
