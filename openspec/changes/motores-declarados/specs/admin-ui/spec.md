## ADDED Requirements

### Requirement: La sección «Modelo de lenguaje» muestra las fichas declaradas
La sección «Modelo de lenguaje» de `/admin/config` SHALL pintar lo que recibe de `GET /admin/llm-info`, sin ningún motor escrito en el cliente:
- una entrada por ficha declarada, con su nombre y su descripción, y cuál responde ahora;
- la ficha entera del motor activo: modelo, dirección, clave enmascarada, tiempo de espera, plazo del arranque en frío, topes, ventana, cómo se apaga su razonamiento, el prompt (plegado) y los nombres que el filtro de identidad no le deja decir, y, en cada valor que sale del entorno, la variable de la que sale;
- la última prueba de conexión, el botón para repetirla y el aviso cuando se probó otro modelo.

Para elegir otro motor, cada ficha no activa SHALL ofrecer un botón que manda su id a `PATCH /admin/config/llm_provider_active`. Si la ficha declara un aviso, SHALL preguntarse antes; si el administrador no confirma, NO SHALL mandarse nada. El nombre del motor activo que pinta el chip del Resumen SHALL ser el `provider_label` que manda el servidor.

#### Scenario: Pinta los motores que declara el servidor
- **GIVEN** un servidor que declara un motor con un nombre que el cliente no conoce
- **WHEN** el administrador abre la sección
- **THEN** ve ese motor con su nombre, y cuál responde ahora
- **Verificado por**: `frontend/src/components/admin/__pruebas__/seccion-del-modelo.test.tsx` › «pinta los motores que declara el servidor»

#### Scenario: Elegir un motor
- **WHEN** el administrador pulsa el botón de una ficha no activa
- **THEN** sale un `PATCH` con su id; si la ficha declara aviso, antes se pregunta, y si no confirma, no sale nada
- **Verificado por**: `seccion-del-modelo.test.tsx` › «al elegir un motor manda su id» y «un motor con aviso pregunta antes de activarse»

#### Scenario: El chip pinta el nombre de la ficha
- **WHEN** la salud del modelo trae `provider_label`
- **THEN** el chip dice «Motor activo» con ese nombre, y no con el id
- **Verificado por**: `frontend/src/components/chat/__pruebas__/chip-con-el-nombre-de-la-ficha.test.tsx`

#### Scenario: En el navegador, sin violaciones
- **WHEN** el administrador abre Configuración contra el servidor de verdad
- **THEN** ve las fichas declaradas, cuál responde, puede elegir otra y volver, y axe no encuentra violaciones
- **Verificado por**: `frontend/e2e/motores-declarados.spec.ts`

#### Scenario: Guardas invertidas
- **WHEN** la sección pinta una lista escrita en el cliente, elegir un motor con aviso no pregunta, el cambio manda el nombre en vez del id, o el chip pinta el id
- **THEN** falla la prueba correspondiente
- **Verificado por**: mutaciones C1-M19, C1-M20, C1-M21 y C1-M22 del diseño
