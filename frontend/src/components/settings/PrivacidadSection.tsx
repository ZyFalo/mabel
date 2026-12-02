import SectionHeader from './primitives/SectionHeader'
import { TEXTO_DE_SECCION } from './textosDeAjustes'
import SettingsGroup from './primitives/SettingsGroup'
import SettingsRow from './primitives/SettingsRow'
import Interruptor from './primitives/Interruptor'
import SecondaryButton from './primitives/SecondaryButton'

interface PrivacidadSectionProps {
  saveHistory: boolean
  setSaveHistory: (v: boolean) => void
  checkinEnabled: boolean
  setCheckinEnabled: (v: boolean) => void
  onIrAMisDatos: () => void
}

export default function PrivacidadSection({
  saveHistory,
  setSaveHistory,
  checkinEnabled,
  setCheckinEnabled,
  onIrAMisDatos,
}: PrivacidadSectionProps) {
  // Una sola constante para el nombre de la región y para el encabezado que
  // se ve. `SectionHeader` ya pinta un `<h2>` con este mismo texto, pero no
  // le pone `id`, así que desde aquí no hay nada a lo que apuntar con
  // `aria-labelledby` sin tocar ese primitivo compartido —y este encargo se
  // limita a las cuatro vistas—. Con la constante, el nombre anunciado y el
  // encabezado visible no pueden separarse aunque uno cambie.
  const sectionTitle = TEXTO_DE_SECCION.privacy.titulo
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc={TEXTO_DE_SECCION.privacy.descripcion} />

      <SettingsGroup titulo="Qué guarda Mabel">
        <SettingsRow
          etiqueta="Guardar historial de conversaciones"
          ayuda="Tus conversaciones quedan en la barra lateral para volver a leerlas. Si lo apagas, te preguntamos antes de ocultarlas o borrarlas."
          control={
            <Interruptor
              checked={saveHistory}
              onChange={setSaveHistory}
              etiqueta="Guardar historial de conversaciones"
            />
          }
        />
        <SettingsRow
          etiqueta="Check-in emocional al inicio"
          ayuda="Siete preguntas breves, todas opcionales, sobre cómo llegas al empezar una conversación."
          control={
            <Interruptor
              checked={checkinEnabled}
              onChange={setCheckinEnabled}
              etiqueta="Check-in emocional al inicio"
            />
          }
        />
      </SettingsGroup>

      {/* Antes, una nota de texto con el nombre de la pestaña en negrita: se
          leía como un enlace y no llevaba a ningún sitio. */}
      <SettingsGroup titulo="Tus datos">
        <SettingsRow
          etiqueta="Descargar tus datos o revocar tu consentimiento"
          control={<SecondaryButton onClick={onIrAMisDatos}>Ir a Mis datos</SecondaryButton>}
        />
      </SettingsGroup>
    </section>
  )
}
