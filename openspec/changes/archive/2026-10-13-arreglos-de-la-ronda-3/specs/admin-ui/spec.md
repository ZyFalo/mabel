## ADDED Requirements

### Requirement: El Resumen no mantiene encendido el modelo
El Resumen del panel SHALL comprobar la salud del modelo una vez al abrirse y otra cada vez que se pulsa «Actualizar» o «Reintentar», y NO SHALL sondearla con un temporizador mientras el modelo esté despierto o caído. El refresco periódico de las cifras del Resumen NO SHALL llamar a la ruta de salud del modelo.

Mientras la respuesta sea que el modelo está despertando, el Resumen SHALL volver a preguntar cada 30 s, ocho veces como mucho, y SHALL dejar de hacerlo en cuanto la respuesta sea otra.

#### Scenario: Una comprobación al entrar y ninguna más
- **GIVEN** el Resumen abierto con la pestaña visible, usando el gancho real de la salud del modelo, y el modelo despierto
- **WHEN** pasan diez minutos
- **THEN** hubo una sola petición a `/llm/health`, y varias a `/admin/dashboard`
- **Verificado por**: `frontend/src/pages/admin/__pruebas__/resumen-no-despierta-al-modelo.test.tsx` («comprueba el modelo una vez al entrar y no vuelve a preguntar solo»)

#### Scenario: «Actualizar» y «Reintentar» vuelven a comprobar
- **WHEN** el administrador pulsa «Actualizar», o «Reintentar» cuando las cifras no cargaron
- **THEN** sale una segunda petición a `/llm/health`
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («“Actualizar” vuelve a comprobarlo» y «“Reintentar”, cuando las cifras no cargaron, también comprueba el modelo»)

#### Scenario: Mientras despierta, se le sigue, y al responder se para
- **GIVEN** un modelo que responde «despertando» dos veces y después «despierto»
- **WHEN** pasa el tiempo
- **THEN** hay una petición más a los 30 s y otra a los 60 s, y ninguna en los diez minutos siguientes
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («si el modelo estaba despertando, vuelve a preguntar hasta que responde, y ahí se detiene»)

#### Scenario: El seguimiento tiene tope
- **GIVEN** un modelo que nunca termina de despertar
- **WHEN** pasan veinte minutos
- **THEN** hubo nueve peticiones a `/llm/health`: la de entrada y ocho de seguimiento
- **Verificado por**: `resumen-no-despierta-al-modelo.test.tsx` («si no llega a despertar, deja de preguntar a los cuatro minutos»)

#### Scenario: Guardas invertidas
- **WHEN** el Resumen vuelve a pasar un intervalo de sondeo, «Actualizar» deja de comprobar, el seguimiento pierde su tope, deja de preguntar o corre con el modelo despierto
- **THEN** cae la prueba correspondiente
- **Verificado por**: mutaciones A1-M16, A1-M17 y A1-M21 a A1-M23 (`tasks.md`, grupo 6)
