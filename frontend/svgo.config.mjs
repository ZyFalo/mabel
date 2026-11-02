/**
 * Cómo se optimizan las capas del avatar (E-3b, cambio `rendimiento`).
 *
 * Las 22 capas de `public/avatar/capasAvatar/` salen del programa de diseño en crudo:
 * comandos absolutos con hasta 8 decimales (284 960 números con más de 2), que son
 * el 82 % de lo estático que baja la primera visita a Home. Esto las deja en
 * 2 decimales. Se corre a mano cuando el equipo vuelva a exportar capas:
 *
 *     npm run optimizar-avatar
 *
 * y la prueba `peso-del-avatar.test.tsx` falla si alguna capa llega sin pasar por
 * aquí (ningún número con más de dos decimales; lo que pide Home, 250 KiB con gzip
 * como mucho).
 *
 * Por qué cada ajuste:
 *
 * - `floatPrecision: 2`. Medido en Chromium con SVGO 4.1.0, la figura en reposo
 *   difiere en el 0,0027 % de los píxeles (los que pasan de 16/255 en algún
 *   canal), y lo que pide Home baja de 810,5 a 232,9 KiB con gzip. 3 decimales
 *   (el valor por defecto) da la misma fidelidad con 77 KiB más; 1 decimal multiplica
 *   por diez los píxeles distintos; con enteros ya se ve (hasta el 0,9 %). Si
 *   alguna vez se ve una diferencia, subir a 3 es cambiar este número.
 * - `multipass`: repite hasta que no hay más que quitar.
 * - `preset-default` SIN `removeViewBox` ni `removeDimensions`: SVGO 4 ya no los
 *   incluye en el preset, y no se añaden. El `viewBox`, el `width` y el `height` de
 *   cada capa tienen que quedar exactos: las capas se apilan con
 *   `aspect-ratio: 912/1173` y `object-fit: fill`, y dos de ellas (`bata.svg`,
 *   922×1174, y `pelo.svg`, 912×1174) se estiran al lienzo común desde que
 *   existen; cambiarles el lienzo movería el dibujo. Una prueba fija la tabla.
 * - Nada que hacer con los `id` ni las clases: las capas no llevan ninguno, y
 *   cargadas como `<img>` el CSS de la página no las alcanza.
 *
 * `SonrisaBase.svg` lleva un mapa de bits incrustado que SVGO no reduce (también lo
 * llevaba `Sorpresa.svg`, que se retiró el 2026-10-18 con el estado «sorprendida»).
 */
export default {
  multipass: true,
  floatPrecision: 2,
  plugins: ['preset-default'],
}
