import { Volume2 } from 'lucide-react'
import SectionHeader from './primitives/SectionHeader'
import { TEXTO_DE_SECCION } from './textosDeAjustes'
import SettingsGroup from './primitives/SettingsGroup'
import SettingsRow from './primitives/SettingsRow'
import Interruptor from './primitives/Interruptor'
import SecondaryButton from './primitives/SecondaryButton'

interface VoiceSectionProps {
  voiceEnabled: boolean
  setVoiceEnabled: (v: boolean) => void
  voiceModeEnabled: boolean
  setVoiceModeEnabled: (v: boolean) => void
  ttsEnabled: boolean
  setTtsEnabled: (v: boolean) => void
  previewPlaying: boolean
  previewVoice: () => void
}

export default function VoiceSection({
  voiceEnabled,
  setVoiceEnabled,
  voiceModeEnabled,
  setVoiceModeEnabled,
  ttsEnabled,
  setTtsEnabled,
  previewPlaying,
  previewVoice,
}: VoiceSectionProps) {
  const sectionTitle = TEXTO_DE_SECCION.voice.titulo
  return (
    <section aria-label={sectionTitle}>
      <SectionHeader title={sectionTitle} desc={TEXTO_DE_SECCION.voice.descripcion} />

      {/* Un solo grupo: la voz general arriba y, colgando de ella, lo que
          depende de ella. Hasta el 2026-09-15 los cuatro controles iban en
          una lista plana y la dependencia solo se expresaba bajando la
          opacidad —0,5 del envoltorio por 0,55 del interruptor—, con el
          texto en un contraste de 1,5:1 y «Probar voz» como el botón rojo
          más llamativo del panel.

          Con la voz apagada los hijos no se muestran. No hay nada que
          previsualizar: al apagarla se guardan en falso y no recuperan su
          valor al volver a encenderla. */}
      <SettingsGroup>
        <SettingsRow
          etiqueta="Voz de Mabel"
          ayuda={
            voiceEnabled
              ? 'Mabel puede leerte sus respuestas en voz alta.'
              : 'Actívala para que Mabel lea sus respuestas, resalte lo que dice y abra el modo voz.'
          }
          control={
            <Interruptor
              checked={voiceEnabled}
              onChange={setVoiceEnabled}
              etiqueta="Voz de Mabel"
            />
          }
        />
        {voiceEnabled && (
          <>
            <SettingsRow
              anidada
              etiqueta="Escuchar un ejemplo"
              ayuda="Así suena Mabel en este dispositivo."
              control={
                <SecondaryButton
                  onClick={previewVoice}
                  disabled={previewPlaying}
                  icon={<Volume2 size={14} />}
                >
                  {previewPlaying ? 'Sonando…' : 'Probar voz'}
                </SecondaryButton>
              }
            />
            <SettingsRow
              anidada
              etiqueta="Mabel lee sus respuestas en el chat"
              ayuda="Lee en voz alta cada respuesta sin que se lo pidas. Es lo mismo que el botón «Voz activa» del chat."
              control={
                <Interruptor
                  checked={ttsEnabled}
                  onChange={setTtsEnabled}
                  etiqueta="Mabel lee sus respuestas en el chat"
                />
              }
            />
            <SettingsRow
              anidada
              etiqueta="Modo voz"
              ayuda="Muestra el botón «Modo voz» en la cabecera del chat, para conversar hablando."
              control={
                <Interruptor
                  checked={voiceModeEnabled}
                  onChange={setVoiceModeEnabled}
                  etiqueta="Modo voz"
                />
              }
            />
          </>
        )}
      </SettingsGroup>
    </section>
  )
}
