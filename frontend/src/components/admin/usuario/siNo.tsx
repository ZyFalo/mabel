/** «Sí», «No» o, cuando el dato no llegó, «Sin datos» en vez de un «No» que no se midió. */
export function siNo(valor: boolean | null | undefined, si = 'Sí', no = 'No'): React.ReactNode {
  if (valor == null) {
    return <span style={{ color: 'var(--ink-500)', fontWeight: 400 }}>Sin datos</span>
  }
  return valor ? si : no
}
