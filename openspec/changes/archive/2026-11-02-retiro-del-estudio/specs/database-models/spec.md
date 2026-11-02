## REMOVED Requirements

### Requirement: Survey responses model (9 columns)
**Reason**: La tabla `survey_responses` y su modelo se retiran con el cambio `retiro-del-estudio` (migración `016_retiro_del_estudio`, decisión 63 del PO: los cuestionarios del estudio se hacen y se analizan fuera de la aplicación). Nada la escribe ni la lee desde que se retira la importación y la pestaña «Estudio».
**Migration**: Ninguna en el modelo. La migración `016` borra la tabla; su bajada la recrea vacía, con la estructura de la 015 (ver `database-migrations`).

### Requirement: All 20 explicit indices from DDL
**Reason**: Enumeraba los 20 índices del DDL de la fase 1, dos de ellos de `survey_responses` (`idx_survey_instrument_phase` e `idx_survey_user`), que se retiran con la tabla. La lista ya estaba incompleta (el esquema vigente tiene más índices que esos veinte).
**Migration**: El catálogo vigente de índices, con su medición contra la base, está en `docs/DB_SCHEMA.md` (§1 y §2). Dos de los veinte desaparecen con la 016: quedan 18 de los de la fase 1.

### Requirement: All 7 UNIQUE constraints
**Reason**: Enumeraba las 7 restricciones UNIQUE de la fase 1, una de ellas `uq_survey_user_instrument_phase` de `survey_responses`, que se retira con la tabla. `empathy_ratings` (con `uq_empathy_ratings_message_rater`) no estaba en la lista y se retira también.
**Migration**: El catálogo vigente está en `docs/DB_SCHEMA.md` §1 (de 7 a 5 UNIQUE con la 016, medido contra una base creada con las migraciones).

## ADDED Requirements

### Requirement: El modelo no define las tablas del estudio
`Base.metadata` SHALL NOT contener las tablas `survey_responses` ni `empathy_ratings`, y `app.models` SHALL NOT exportar `SurveyResponse` ni `EmpathyRating`. Los instrumentos del estudio se hacen y se analizan fuera de la aplicación (decisión 63 del PO); si algún día vuelven a guardarse en la base, es una decisión nueva con su propia migración, no la restauración de estas.

#### Scenario: El modelo no tiene las tablas
- **WHEN** se importa `app.models` y se lee `Base.metadata.tables`
- **THEN** no están `survey_responses` ni `empathy_ratings`, y no existen los módulos `app.models.survey_response` ni `app.models.empathy_rating`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElEsquema`

#### Scenario: Ninguna tabla queda con una clave foránea hacia ellas
- **WHEN** se recorren las claves foráneas de todas las tablas del modelo
- **THEN** ninguna apunta a `survey_responses` ni a `empathy_ratings`
- **Verificado por**: `backend/tests/test_retiro_del_estudio.py::TestElEsquema`

#### Scenario: Guarda invertida
- **WHEN** vuelve el modelo de cualquiera de las dos tablas
- **THEN** cae la prueba
- **Verificado por**: mutación RE-M9 de `design.md`
