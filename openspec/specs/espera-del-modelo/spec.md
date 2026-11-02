# espera-del-modelo Specification

## Purpose
Qué ve el estudiante mientras Mabel tarda: la espera distingue el modelo caliente del arranque en frío, no se da por fallida antes de su tope, no promete lo que no sostiene y se anuncia al lector de pantalla solo cuando cambia de etapa, también en el saludo. Nació en el cambio `espera-en-frio`, con los tiempos medidos contra Modal el 2026-09-26.
## Requirements
### Requirement: La espera distingue el modelo caliente del arranque en frío
Mientras el estudiante espera la primera palabra de una respuesta, la interfaz SHALL elegir el perfil de espera según el estado vivo del modelo que devuelve `GET /api/v1/llm/health`: el perfil de arranque en frío cuando el estado es `cold` y el perfil caliente en cualquier otro caso, `down` y `unknown` incluidos. Si el estado cambia a mitad de la espera, el perfil SHALL cambiar con él sin que la etapa mostrada retroceda. Pasado a caliente, el reloj del perfil caliente SHALL contar desde que el modelo está listo. «No retroceder» vale dentro de un mismo perfil, con UNA excepción: si el estado pasa a `cold` después de que el perfil caliente diera la espera por fallida, ese fallo SHALL ceder ante la etapa del frío que toque por el tiempo transcurrido. Era un diagnóstico equivocado, y lo que manda es el requisito siguiente. El texto, la píldora y la cara SHALL seguir a la etapa corregida. Los cortes de cada perfil SHALL salir de una medición del motor activo, documentada en `frontend/src/constants/llmWait.ts` con su fecha y su tamaño de muestra.

#### Scenario: Modelo frío al empezar la espera
- **GIVEN** que `/llm/health` informa `cold`
- **WHEN** el estudiante envía un mensaje y aún no llega ninguna palabra
- **THEN** el aviso dice que Mabel está despertando y que esta primera respuesta suele tardar lo que dura un arranque, dicho en palabras, sin los textos del perfil caliente
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «con el modelo frío, la espera usa el perfil de arranque en frío»

#### Scenario: Modelo caliente
- **GIVEN** que `/llm/health` informa `warm`
- **WHEN** el estudiante espera una respuesta
- **THEN** los avisos siguen los cortes medidos del modelo caliente
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «con el modelo caliente, la espera sigue el perfil medido del caliente»

#### Scenario: Modelo caído o estado desconocido
- **GIVEN** que `/llm/health` informa `down`, o que no se pudo saber (`unknown`)
- **WHEN** el estudiante espera una respuesta
- **THEN** la espera usa el perfil caliente: sus textos, ninguna indicación del frío y el aviso de fallo en su corte
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, casos «con el modelo «down», la espera usa el perfil caliente» y «con el modelo «unknown», la espera usa el perfil caliente»

#### Scenario: El modelo termina de arrancar a mitad de la espera
- **GIVEN** una espera que empezó con el modelo `cold`
- **WHEN** el estado pasa a `warm` antes de la primera palabra
- **THEN** el aviso no vuelve a una etapa anterior a la que ya mostraba; el reloj del caliente cuenta desde ese momento: una sola comprobación del estado al cruzar su corte anómalo y el aviso de fallo al llegar a su corte de fallo
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «si el modelo pasa de frío a caliente a mitad de la espera, la etapa no retrocede»

#### Scenario: El arranque en frío se descubre después del fallo del caliente
- **GIVEN** una espera que empezó con `/llm/health` en `warm`, `down` o `unknown` y que ya pasó el corte de fallo del perfil caliente
- **WHEN** el estado pasa a `cold`
- **THEN** el aviso deja de dar la espera por fallida y muestra la etapa del frío que toca por el tiempo transcurrido, con su píldora y su cara, hasta el tope
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, casos «si el frío se descubre pasado el corte de fallo del caliente («warm» → «cold»), la espera deja de darse por fallida», y los mismos con «down» y con «unknown»

#### Scenario: Guarda invertida
- **WHEN** la elección de perfil ignora el estado del modelo y usa siempre el caliente, trata `down` o `unknown` como frío, se queda en frío tras despertar, recalcula la etapa desde cero al cambiar de perfil o sostiene el fallo del caliente con el perfil frío
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones M1 y M7 del diseño, y M11, M12, M13, M13b y M14 de la validación (tarea 8.2)

### Requirement: En un arranque en frío ninguna espera se da por fallida antes del tope
En el perfil de arranque en frío, ningún aviso (el texto del hilo, la píldora bajo el avatar ni el chip de la cabecera) SHALL decir que algo va mal ni invitar a reintentar mientras no se alcance el tope de la espera en frío (`COLD_WAIT_SECONDS.cap`, 240 s) o el servidor no responda con error. Eso incluye un fallo que el perfil caliente hubiera dado antes de saberse que era un arranque en frío (excepción del requisito anterior). Pasado el tope o ante el error, SHALL mostrarse el aviso de error que ya existe. El tope SHALL quedar por encima del plazo más largo con que el servidor espera un arranque en frío, el `plazo_del_arranque_en_frio_s` que declaran las fichas de motor (225 s en la de Mabel-Gemma4 v1, `backend/app/services/llm/motores.py`; hasta el 2026-10-17 era la constante `COLD_START_DEADLINE_SECONDS` del adaptador), para que el estudiante vea el aviso del servidor antes que el de la espera fallida; lo exige `test_la_interfaz_espera_mas_que_el_servidor`, que compara el tope con el plazo más largo declarado (spec `comportamiento-del-modelo`). Hasta el 2026-09-26 era 210 s, el arranque más lento medido con margen, cuando el adaptador se rendía mucho antes. El tope no es `LLM_TIMEOUT_MS` (180 s en producción): ese es el de cada petición, y en la medición del 2026-09-26 un arranque llegó a los 201 s.

#### Scenario: Arranque en frío largo pero normal
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera llega a los 139 s sin primera palabra
- **THEN** ningún aviso visible contiene una invitación a reintentar ni afirma que algo va mal
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en frío, ningún texto da la espera por fallida antes del tope»

#### Scenario: El servidor responde con error
- **GIVEN** una espera en frío
- **WHEN** el servidor devuelve un error
- **THEN** se muestra el aviso de error de siempre y la espera termina
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «un error del servidor corta la espera en frío con el aviso de siempre»

#### Scenario: Guarda invertida
- **WHEN** el perfil de arranque en frío usa los cortes del caliente, o el fallo del caliente no cede ante el frío
- **THEN** falla el caso de los 139 s, o el del frío descubierto tarde
- **Verificado por**: mutación M2 del diseño y M14 de la validación

#### Scenario: Una ficha con un arranque más lento que el tope
- **GIVEN** una ficha declarada cuyo `plazo_del_arranque_en_frio_s` deja el tope de la interfaz a menos de 10 s
- **WHEN** corren las pruebas del servidor
- **THEN** `test_la_interfaz_espera_mas_que_el_servidor` falla nombrando el plazo y la ficha: hay que medir y subir el tope antes de activar ese motor
- **Verificado por**: `backend/tests/test_comportamiento_del_modelo.py::TestElArranqueEnFrio::test_la_interfaz_espera_mas_que_el_servidor` y la mutación C1-M23

### Requirement: La cuenta atrás nunca se congela ni promete lo que no sostiene
En el perfil caliente, la cuenta atrás SHALL conservar su comportamiento actual: sin cifra antes de `COUNTDOWN_APPEARS_AT_SECONDS`, los segundos que faltan hasta el objetivo, «ya casi» solo hasta el corte anómalo, y nada después. En el perfil de arranque en frío NO SHALL mostrarse una cuenta atrás por segundos. Como mucho, SHALL mostrarse una indicación gruesa de cuánto suele durar un arranque en frío, rotulada como tal («suele tardar…», `COLD_WAIT_HINT`). No es el tiempo restante: no cambia, no llega a cero y no se queda fija en «ya casi». SHALL dejar de mostrarse en tres casos: cuando la espera pasa del arranque más lento medido (`COLD_WAIT_SECONDS.usualMax`); cuando el modelo ya está listo (perfil caliente), aunque la etapa, que no retrocede, siga diciendo que despertaba; y mientras el texto de «despertando», que ya dice esa duración en palabras, está en pantalla.

#### Scenario: Espera en frío larga
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera pasa por los 30, 60, 100 y 139 s
- **THEN** en ningún momento se ve «0 s», «ya casi» ni una cifra que cambie cada segundo
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en frío no hay cuenta atrás por segundos ni un «ya casi» fijo»

#### Scenario: La indicación dice cuánto suele durar
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera pasa por los 150 y los 180 s
- **THEN** se ve la indicación gruesa, que empieza por «suele tardar»
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «la indicación del frío dice cuánto suele durar, y se ve a los 150 y a los 180 s»

#### Scenario: Pasado lo medido, sin indicación
- **GIVEN** el perfil de arranque en frío
- **WHEN** la espera pasa de `COLD_WAIT_SECONDS.usualMax`
- **THEN** no se ve ninguna indicación de tiempo
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «pasado lo medido, la indicación del frío desaparece»

#### Scenario: Con el modelo ya listo, sin indicación
- **GIVEN** una espera en frío
- **WHEN** el estado pasa a `warm` antes de la primera palabra
- **THEN** no se ve ninguna indicación de tiempo del frío
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «con el modelo ya listo, la indicación del frío desaparece»

#### Scenario: Espera caliente
- **GIVEN** el perfil caliente
- **WHEN** la espera recorre sus cortes
- **THEN** la cuenta atrás se comporta como hoy
- **Verificado por**: `frontend/src/utils/__pruebas__/cuenta-atras-de-espera.test.tsx` (los seis casos de «Cuándo se ve la cuenta atrás»)

#### Scenario: Guarda invertida
- **WHEN** el perfil de arranque en frío devuelve la cuenta atrás por segundos del caliente, o la indicación pierde su rótulo, sigue pasado lo medido o sigue con el modelo listo
- **THEN** falla el caso correspondiente
- **Verificado por**: mutación M3 del diseño, y M15, M16 y M19 de la validación

### Requirement: La espera del saludo cuenta y escala igual que la de un mensaje
Mientras se genera el saludo inicial de una conversación, la interfaz SHALL contar el tiempo de espera y escalar los avisos, el estado del avatar y la píldora bajo el avatar igual que en la espera de un mensaje, tanto en Chat (rama `awaitingFirstResponse`) como en Voz. En Voz, el micrófono SHALL esperar al saludo desde que se abre la pantalla: no se habilita mientras se comprueba si habrá saludo ni mientras llega (decisión del PO del 2026-09-26). El saludo llega por un stream con latido (cambio `saludo-con-latido`), así que el proxy ya no corta la espera de un arranque en frío. Si aun así el saludo no llega —la conexión se corta, el proxy o el servidor responden con un error, o el stream termina sin el evento del saludo—, la espera SHALL terminar y mostrarse un aviso de error, en Chat y en Voz.

#### Scenario: Saludo en Chat con el modelo frío
- **GIVEN** una sesión con check-in completado, sin mensajes, y `/llm/health` en `cold`
- **WHEN** el saludo tarda 90 s en llegar
- **THEN** el aviso del hilo pasa del primer texto al del arranque en frío y el avatar avanza de etapa
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Chat escala mientras el modelo despierta»

#### Scenario: Saludo en Voz
- **GIVEN** una sesión de Voz con check-in completado y sin mensajes
- **WHEN** el saludo se está generando
- **THEN** la píldora bajo el avatar muestra un estado de espera, no «Toca el micrófono para hablar», y el botón «Hablar» está deshabilitado hasta que llega el saludo
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «el saludo en Voz se muestra como espera»

#### Scenario: El micrófono espera desde que se abre Voz
- **GIVEN** una sesión de Voz cuya conversación todavía se está cargando
- **WHEN** aún no se sabe si habrá saludo
- **THEN** el botón «Hablar» está deshabilitado y la píldora no invita a tocarlo
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, caso «en Voz, el micrófono espera desde que se abre, hasta saber si habrá saludo»

#### Scenario: El proxy responde con un error
- **GIVEN** un saludo en frío en curso
- **WHEN** el proxy responde con un 524 en vez del stream
- **THEN** la espera termina, se muestra un aviso de error y se puede escribir (Chat) o hablar (Voz)
- **Verificado por**: `frontend/e2e/espera-en-frio.spec.ts`, casos «un saludo que el proxy corta termina la espera en Chat con el aviso de siempre» y «un saludo que el proxy corta termina la espera en Voz con aviso»

#### Scenario: El stream del saludo se corta sin el saludo
- **GIVEN** un saludo en frío cuyo stream ya trajo latidos
- **WHEN** el stream termina sin el evento del saludo
- **THEN** la espera termina con el mismo aviso de error, en Chat y en Voz, y se puede escribir o hablar
- **Verificado por**: `frontend/src/pages/__pruebas__/saludo-sin-historial.test.tsx`, casos «si el stream del saludo se corta, la espera termina con el aviso» y «en modo voz, si el stream del saludo se corta, avisa y deja hablar», y `frontend/e2e/espera-en-frio.spec.ts`, caso «un saludo cuyo stream se corta tras los latidos termina la espera con el aviso»

#### Scenario: Guarda invertida
- **WHEN** el contador de Chat vuelve a depender solo de `isStreaming`, Voz deja de marcar la espera del saludo, Voz deja de avisar cuando el saludo falla, no vuelve a reposo después o habilita el micrófono antes de saber si habrá saludo; o el cliente da por bueno un stream sin el evento del saludo, o Chat deja de avisar cuando se corta
- **THEN** falla el caso correspondiente
- **Verificado por**: mutaciones M4 y M5 del diseño de `espera-en-frio`, M5b y M5c de su implementación (tarea 4.5) y M18 de su validación (tarea 8.2); y B2-M18 y B2-M22 del diseño de `saludo-con-latido`

### Requirement: El lector de pantalla recibe solo los cambios de etapa
Durante toda la espera, en los dos perfiles, las regiones vivas (`aria-live` y `role="status"`) SHALL cambiar solo cuando cambia la etapa, a lo sumo seis veces entre el envío y el tope de la espera en frío (sin contar el aviso de fallo con que el tope la termina). Ninguna cifra ni indicación de tiempo restante SHALL estar dentro de una región viva. La duración típica de un arranque en frío SHALL anunciarse una sola vez, en palabras, con el texto de «despertando»; la indicación gruesa, que la repite con cifras, va fuera de la región viva.

#### Scenario: Recorrido completo de una espera en frío
- **GIVEN** el perfil de arranque en frío, o una espera que cambia de perfil a mitad
- **WHEN** se simulan los segundos del 0 al tope sin primera palabra
- **THEN** el texto de la región viva cambia seis veces o menos, y la indicación de tiempo queda fuera de ella con `aria-hidden`
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «en toda la espera, la región viva cambia pocas veces», y `cuenta-atras-de-espera.test.tsx`, bloque «La cifra no se anuncia; el cambio de etapa sí»

#### Scenario: La duración típica llega al lector de pantalla
- **GIVEN** el perfil de arranque en frío
- **WHEN** Mabel empieza a despertar
- **THEN** el texto que se anuncia dice, en palabras y sin cifras, cuánto suele tardar un arranque; ningún otro texto de la espera lo repite, y la indicación no aparece a su lado mientras tanto
- **Verificado por**: `frontend/src/utils/__pruebas__/espera-en-frio.test.tsx`, caso «la duración típica del arranque se anuncia una sola vez, en palabras»

#### Scenario: Guarda invertida
- **WHEN** la indicación de tiempo se pinta dentro de la región viva, el texto de «despertando» pierde la duración o la indicación la repite a su lado
- **THEN** fallan las pruebas anteriores
- **Verificado por**: mutación M6 del diseño, y M17 y M20 de la validación

