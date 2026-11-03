import EscudoDeLaInstitucion from '../ui/EscudoDeLaInstitucion'

// El escudo de la institución junto a cada grupo de mensajes de Mabel. El PO revisó el retrato
// del personaje en pantalla (P1) y prefirió volver a la marca institucional:
// el personaje se queda en el panel lateral y en Home, donde tiene tamaño
// suficiente para leerse como ilustración.
export default function AssistantAvatar() {
  return <EscudoDeLaInstitucion size={32} style={{ marginTop: 2 }} />
}
