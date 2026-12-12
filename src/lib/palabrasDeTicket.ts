// Las palabras de ticket (MVP 0, Story 5.4; decisiones 176 y 177 de Andrés). Reglas puras, sin React
// ni Supabase, para que `scripts/tickets-check.mjs` las pruebe en cada build: la forma de una palabra,
// el reparto de lo que se pega de producción, la palabra que llega por el QR (`/generar?palabra=`) y
// los textos de cada razón. Las llamadas a la base viven en `tickets.ts` y `store.ts`.

/**
 * Una palabra de ticket: de 4 a 9 letras y 3 dígitos del 2 al 9 (sin 0 ni 1, que se confunden con O,
 * I y L), como COMETA482. Es la misma forma que exigen `crear_dinamica_de_tickets` y `redeem_keyword`
 * (migración 0181 del backend).
 */
export const FORMA_DE_PALABRA = /^[A-Z]{4,9}[2-9]{3}$/

/** La palabra pública que el servidor le pone a una Dinámica de tickets: no se muestra nunca (177 (4)). */
const PALABRA_INTERNA = /^TICKETS-[A-Z0-9]{12}$/

/** Cuántos Cupones puede llevar una Dinámica de tickets (`cupones_invalidos` fuera de esto). */
export const CUPONES_MINIMO = 1
export const CUPONES_MAXIMO = 50
export const CUPONES_POR_OMISION = 10

/** Lo más largo que acepta la caja de /generar. */
export const LARGO_MAXIMO = 30

/** Si lo escrito tiene la forma de una palabra de ticket (sin importar mayúsculas ni orillas). */
export function esPalabraDeTicket(texto: string): boolean {
  return FORMA_DE_PALABRA.test(texto.trim().toUpperCase())
}

/** Si es la palabra interna de una Dinámica de tickets, que nunca se enseña. */
export function esPalabraInterna(keyword: string): boolean {
  return PALABRA_INTERNA.test(keyword)
}

/** Lo que se enseña en lugar de la palabra de una Dinámica: TICKETS si es de tickets. */
export function palabraVisible(keyword: string, deTickets = false): string {
  return deTickets || esPalabraInterna(keyword) ? 'TICKETS' : keyword
}

/** El reparto de lo que se pega en «Pegar las de producción». */
export interface Pegadas {
  /** Todas, en mayúsculas y en el orden en que se pegaron (con repetidas y sin forma). */
  palabras: string[]
  /** Las que no tienen la forma de ticket, sin repetir. */
  sinForma: string[]
  /** Las que aparecen más de una vez, sin repetir. */
  repetidas: string[]
}

/** Separa por espacios, comas, puntos y comas o renglones, y pasa a mayúsculas. */
export function analizarPegadas(texto: string): Pegadas {
  const palabras = texto.toUpperCase().split(/[\s,;]+/).filter(p => p !== '')
  const vistas = new Set<string>()
  const repetidas = new Set<string>()
  const sinForma = new Set<string>()
  for (const p of palabras) {
    if (vistas.has(p)) repetidas.add(p)
    vistas.add(p)
    if (!FORMA_DE_PALABRA.test(p)) sinForma.add(p)
  }
  return { palabras, sinForma: [...sinForma], repetidas: [...repetidas] }
}

/** Si lo pegado alcanza para crear: tantas como cupones, todas con forma y ninguna repetida. */
export function listasParaCrear(a: Pegadas, cupones: number): boolean {
  return a.palabras.length === cupones && a.sinForma.length === 0 && a.repetidas.length === 0
}

function palabrasEn(n: number): string {
  return n === 1 ? '1 palabra' : `${n} palabras`
}

function lista(palabras: string[]): string {
  const muestra = palabras.slice(0, 3).join(', ')
  return palabras.length > 3 ? `${muestra} y ${palabras.length - 3} más` : muestra
}

/**
 * La línea bajo la caja: cuántas hay y si todas tienen la forma. `cupones` nulo si el número de
 * «Cupones en tickets» todavía no es válido.
 */
export function resumenDePegadas(a: Pegadas, cupones: number | null): { listo: boolean; texto: string } {
  const n = a.palabras.length
  if (n === 0) return { listo: false, texto: 'Todavía no hay palabras pegadas.' }
  if (a.sinForma.length > 0) {
    return { listo: false, texto: `${palabrasEn(n)}; sin el formato de ticket: ${lista(a.sinForma)}` }
  }
  if (a.repetidas.length > 0) {
    return { listo: false, texto: `${palabrasEn(n)}; repetidas: ${lista(a.repetidas)}` }
  }
  if (cupones !== null && n !== cupones) {
    return {
      listo: false,
      texto: `${palabrasEn(n)}, todas con el formato de ticket; «Cupones en tickets» dice ${cupones}`,
    }
  }
  return {
    listo: cupones !== null,
    texto: n === 1 ? '1 palabra lista, con el formato de ticket' : `${n} palabras listas, todas con el formato de ticket`,
  }
}

/** «Cupones en tickets» como número, o nulo si no es un entero de 1 a 50. */
export function cuponesValidos(texto: string): number | null {
  const t = texto.trim()
  if (!/^\d{1,2}$/.test(t)) return null
  const n = Number(t)
  return n >= CUPONES_MINIMO && n <= CUPONES_MAXIMO ? n : null
}

/**
 * La palabra que llega en `/generar?palabra=` (el QR del ticket), lista para la caja: en mayúsculas,
 * solo letras y dígitos (sin espacios ni signos) y hasta 30 caracteres. Vacía o ausente, nula.
 */
export function palabraDeUrl(valor: string | null | undefined): string | null {
  if (typeof valor !== 'string') return null
  const limpia = valor.toUpperCase().replace(/[^\p{L}\p{N}]/gu, '').slice(0, LARGO_MAXIMO)
  return limpia === '' ? null : limpia
}

/** El texto de cada razón de `redeem_keyword` en /generar; las de antes de la 0181 no cambian. */
export function mensajeDeCanje(reason: string): string {
  switch (reason) {
    case 'invalid':
      return 'La palabra ya no está activa.'
    case 'expired':
      return 'Este entrenamiento ha expirado.'
    case 'already_redeemed':
      return '¡Ya usaste esta palabra secreta! Solo una vez por entrenamiento.'
    case 'not_authenticated':
      return 'Tu sesión expiró. Inicia sesión de nuevo.'
    case 'no_username':
      return 'Primero elige tu apodo para poder usar la palabra secreta.'
    case 'palabra_usada':
      return 'Esta palabra ya se usó: cada palabra de ticket da un solo Cupón.'
    case 'ya_tienes_cupon':
      return 'Ya tienes el Cupón de este entrenamiento. La palabra sigue libre: regálasela a alguien.'
    case 'demasiados_intentos':
      return 'Demasiados intentos con palabras que no existen. Espera una hora y vuelve a intentar.'
    default:
      return 'Error inesperado.'
  }
}

/** El texto de cada razón de las tres RPC de Dinámicas de tickets (8.9) en el panel. */
export function mensajeDeTickets(reason: string, ref?: string): string {
  switch (reason) {
    case 'fechas_invalidas':
      return 'La fecha de fin debe ser posterior a la de inicio.'
    case 'texto_invalido':
      return 'Describe el premio.'
    case 'stock_invalido':
      return 'Indica el stock físico (mínimo 1).'
    case 'cupones_invalidos':
      return `Los cupones en tickets van de ${CUPONES_MINIMO} a ${CUPONES_MAXIMO}.`
    case 'palabras_invalidas':
      return 'Las palabras no sirven: revisa que tengan el formato de ticket (como COMETA482), que no se repitan, que no se hayan usado en otro entrenamiento y que sean tantas como los cupones. No se creó nada.'
    case 'no_autorizado':
    case 'sin_permiso':
      return 'Solo el Superadmin crea entrenamientos de tickets y ve sus palabras.'
    case 'sin_sesion':
      return 'Tu sesión terminó. Vuelve a entrar.'
    case 'actualizar_app':
      return 'Hay una versión nueva del sitio. Recarga la página.'
    case 'no_encontrado':
      return 'Este entrenamiento no es de tickets o ya no existe.'
    case 'error_interno':
      return ref ? `Algo falló en el servidor. Referencia: ${ref}` : 'Algo falló en el servidor. Intenta otra vez.'
    default:
      return 'No se pudo completar. Revisa tu conexión e intenta otra vez.'
  }
}

function cuenta(n: number, uno: string, varios: string): string {
  return n === 1 ? `1 ${uno}` : `${n} ${varios}`
}

/** La línea de la tarjeta, solo para el Superadmin: «10 cupones en tickets · 4 impresos · 1 canjeado». */
export function resumenDeConteo(cupones: number, impresas: number, canjeadas: number): string {
  return [
    cuenta(cupones, 'cupón en tickets', 'cupones en tickets'),
    cuenta(impresas, 'impreso', 'impresos'),
    cuenta(canjeadas, 'canjeado', 'canjeados'),
  ].join(' · ')
}

export type EstadoDePalabra = 'libre' | 'impresa' | 'canjeada'

/**
 * El resumen de «Palabras de los tickets»: «10 palabras · ninguna impresa todavía» o «10 palabras · 4
 * impresas · 1 canjeada». Una canjeada cuenta como impresa solo si tiene `impresa_en`: en producción
 * se canjean palabras que se imprimieron en pruebas (176 (6)).
 */
export function resumenDePalabras(palabras: { estado: EstadoDePalabra; impresa_en: string | null }[]): string {
  const total = palabrasEn(palabras.length)
  const impresas = palabras.filter(p => p.estado === 'impresa' || p.impresa_en !== null).length
  const canjeadas = palabras.filter(p => p.estado === 'canjeada').length
  if (impresas === 0 && canjeadas === 0) return `${total} · ninguna impresa todavía`
  const partes = [total, cuenta(impresas, 'impresa', 'impresas')]
  if (canjeadas > 0) partes.push(cuenta(canjeadas, 'canjeada', 'canjeadas'))
  return partes.join(' · ')
}
