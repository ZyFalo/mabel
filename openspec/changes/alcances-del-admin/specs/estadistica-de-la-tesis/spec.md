## REMOVED Requirements

### Requirement: El intervalo de confianza del 95 % de la media usa t de Student
**Reason**: `_ci95` solo lo usaba el resumen del ánimo de la pestaña Bienestar, que sale del panel con el resto del check-in (cambio `alcances-del-admin`, decisión 35 del PO). Sin nadie que la llame, la función y su prueba se retiran.
**Migration**: Los check-ins de la tesis salen de `backend/scripts/checkins_de_la_tesis.py`, al cierre, por participante. Sus intervalos se calculan en el análisis de la tesis, con t de Student.
