# integracion-continua Specification

## Purpose
Qué comprueba el CI de GitHub Actions en cada push y en qué condiciones corre. Creada al archivar `red-de-pruebas-y-ci` (2026-09-26).

## Requirements
### Requirement: El job de backend corre desde una copia limpia
El job de backend del CI SHALL recolectar y ejecutar toda la suite de pytest partiendo de una copia del repositorio sin `.env`. Las variables que la aplicación exige para importarse (`DATABASE_URL`, `JWT_SECRET`) SHALL estar definidas a nivel de job, con valores ficticios que no son secretos, y no solo en un paso.

#### Scenario: Copia limpia sin .env
- **GIVEN** una copia del repositorio sin `backend/.env`
- **WHEN** se ejecutan los pasos del job `backend` con su entorno de job
- **THEN** pytest recolecta todos los archivos de prueba, sin ningún `ValidationError` de configuración, y sale con código 0 si las pruebas pasan
- **Verificado por**: reproducción del job en una copia limpia (tarea 2.2) y el job `backend` en verde en GitHub Actions, que confirma el PO

#### Scenario: Guarda invertida
- **GIVEN** que alguien devuelve las variables al paso «La aplicación arranca»
- **WHEN** corre el job en una copia limpia
- **THEN** la recolección falla con código 2, igual que hoy
- **Verificado por**: la misma reproducción con el `env:` movido de vuelta (tarea 2.3)

### Requirement: El lint del CI cubre todo el código Python mantenido y tiene techo en el frontend
El CI SHALL ejecutar `ruff check app tests scripts` en el backend. En el frontend SHALL ejecutar ESLint con `--max-warnings=20`, de modo que superar la línea base haga fallar el job. Es un techo y no un trinquete: quien arregle avisos MUST bajar el número en el mismo commit, para que el hueco no lo ocupe un aviso nuevo.

#### Scenario: Un aviso de ESLint más que la línea base
- **GIVEN** la línea base de 20 avisos de ESLint
- **WHEN** un cambio añade un aviso nuevo
- **THEN** el paso ESLint del job `frontend` falla
- **Verificado por**: ejecutar localmente `npx eslint . --max-warnings=20` con un aviso añadido a propósito (tarea 2.4)

#### Scenario: Un error de ruff en scripts/
- **GIVEN** un error de ruff introducido a propósito en `backend/scripts/`
- **WHEN** corre el paso de lint del backend
- **THEN** el paso falla
- **Verificado por**: `ruff check app tests scripts` local con el error a propósito (tarea 2.4)

