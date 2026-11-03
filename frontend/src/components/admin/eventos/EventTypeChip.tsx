import Chip from '../Chip'
import { formatEventType } from '../../../constants/eventTypes'

export default function EventTypeChip({ eventType }: { eventType: string }) {
  // Sin monoespaciada: dejó de ser un identificador y pasó a ser una frase.
  // La tipografía de código anunciaba «esto es un dato del sistema», que era
  // justo la lectura que había que quitar.
  return <Chip tono="neutro">{formatEventType(eventType)}</Chip>
}
