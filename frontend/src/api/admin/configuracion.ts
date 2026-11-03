/**
 * La configuración del sistema (`/admin/config`, `/admin/consent-versions`,
 * `/admin/services-health`, `/admin/llm-info`). Solo la administración.
 *
 * Los parámetros de ejecución (`system_config`) se leen todos de una vez y se guardan de
 * uno en uno, por clave. Qué es cada motor de lenguaje lo declara el servidor; aquí solo
 * se pregunta cuál responde y se cambia.
 */
import apiClient from '../client'
import type {
  DatosDeBorradorDeConsentimiento,
  ElementoDeConfiguracion,
  EstadoDelSistema,
  InfoDelModelo,
  ResultadoDeLaPrueba,
  VersionDeConsentimiento,
} from '../tipos'

/** Todas las claves de `system_config`, con su valor. */
export async function leerConfiguracion(): Promise<ElementoDeConfiguracion[]> {
  const res = await apiClient.get<ElementoDeConfiguracion[]>('/admin/config')
  return res.data
}

/**
 * Guarda el valor de una clave. Con `saltarElBloqueo` definido manda además —o no— la
 * cabecera con que la administración confirma que quiere cambiar la detección de riesgo
 * con el bloqueo de estudio puesto; sin él, la petición va sin tercer argumento.
 */
export async function guardarConfiguracion(
  clave: string,
  valor: unknown,
  saltarElBloqueo?: boolean,
): Promise<void> {
  const ruta = `/admin/config/${clave}`
  if (saltarElBloqueo === undefined) {
    await apiClient.patch(ruta, { value: valor })
    return
  }
  await apiClient.patch(
    ruta,
    { value: valor },
    saltarElBloqueo ? { headers: { 'X-Study-Lock-Override': 'true' } } : undefined,
  )
}

/** Todas las versiones del consentimiento, con su texto: la activa, los borradores y las archivadas. */
export async function leerVersionesDeConsentimiento(): Promise<VersionDeConsentimiento[]> {
  const res = await apiClient.get<VersionDeConsentimiento[]>('/admin/consent-versions')
  return res.data
}

/** Crea un borrador de consentimiento. */
export async function crearBorradorDeConsentimiento(
  datos: DatosDeBorradorDeConsentimiento,
): Promise<VersionDeConsentimiento> {
  const res = await apiClient.post<VersionDeConsentimiento>('/admin/consent-versions', datos)
  return res.data
}

/** Publica un borrador como la versión activa. */
export async function publicarVersionDeConsentimiento(versionId: string): Promise<void> {
  await apiClient.post(`/admin/consent-versions/${versionId}/publish`)
}

/** Elimina un borrador que no se publicó. */
export async function eliminarBorradorDeConsentimiento(versionId: string): Promise<void> {
  await apiClient.delete(`/admin/consent-versions/${versionId}`)
}

/** El estado real de cada dependencia: base de datos, modelo, tiempo en marcha… */
export async function leerEstadoDelSistema(): Promise<EstadoDelSistema> {
  const res = await apiClient.get<EstadoDelSistema>('/admin/services-health')
  return res.data
}

/** El motor activo, la última prueba y las fichas de los motores que el servidor declara. */
export async function leerInfoDelModelo(): Promise<InfoDelModelo> {
  const res = await apiClient.get<InfoDelModelo>('/admin/llm-info')
  return res.data
}

/** Elige qué motor responde; vale desde el próximo mensaje. */
export async function cambiarMotorActivo(motorId: string): Promise<void> {
  await guardarConfiguracion('llm_provider_active', motorId)
}

/** Prueba la conexión con el motor activo; el servidor guarda el resultado. */
export async function probarElModelo(): Promise<ResultadoDeLaPrueba> {
  const res = await apiClient.post<ResultadoDeLaPrueba>('/admin/config/llm/test')
  return res.data
}
