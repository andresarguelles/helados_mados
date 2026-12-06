#!/usr/bin/env node
/**
 * Guardarraíl de `src/lib/escaner.ts` (MVP 0, Stories 7.1 y 7.4; AR-35, AD-12 y AD-18). No escribe
 * nada: transpila el archivo con el `typescript` del repo, lo importa y afirma lo que el escáner H-03
 * entiende del Canje: los seis motivos de hoy conservan su título y su texto, y los tres del Canje
 * (`cupon_propio`, `cupon_de_equipo`, `sin_estacion`) traen el de su tablero; cualquier otro se ve como
 * «No se pudo canjear» con su código para el Admin, y uno vacío o ausente, igual pero sin código; las
 * respuestas de `ver_cupon` y `canjear_cupon` a las que les falte algo nunca lanzan; el armado de
 * bolitas sigue «Armar un Artículo» (Doble, Triple y Medio litro); y la carga del canje solo sale
 * completa, con el id del cliente.
 *
 * Corre en `npm run build`, justo después de `roles:check`. Mismo estilo ✓/✗; sale con código 1
 * si hubo algún ✗, listando todos los fallos de un jalón. El sitio no tiene corredor de pruebas:
 * esto es lo que lo reemplaza para este módulo.
 *
 * Uso: `node scripts/escaner-check.mjs [ruta a escaner.ts]` (por omisión, `src/lib/escaner.ts`).
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { ROOT, die } from './lib/db.mjs'

const ESCANER_TS = path.resolve(process.argv[2] ?? path.join(ROOT, 'src', 'lib', 'escaner.ts'))

let fallos = 0
let checks = 0

/** `problemas`: array de strings. Vacío = pasa; si no, imprime uno por línea y cuenta un solo ✗. */
function verificar(titulo, problemas) {
  checks++
  if (problemas.length === 0) {
    console.log(`✓ ${titulo}`)
    return
  }
  fallos++
  console.log(`✗ ${titulo}`)
  for (const p of problemas) console.log(`    - ${p}`)
}

// ─── Carga de escaner.ts ───────────────────────────────────────────────────────────────

if (!fs.existsSync(ESCANER_TS)) die(`No encuentro ${ESCANER_TS}.`)

const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(ESCANER_TS, 'utf8'), {
  fileName: path.basename(ESCANER_TS),
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
})
if (diagnostics?.length) {
  die(
    `${path.relative(ROOT, ESCANER_TS)} no transpila:\n` +
      diagnostics.map(d => `  - ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`).join('\n')
  )
}

let mod
try {
  mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
} catch (e) {
  die(
    `No pude importar ${path.relative(ROOT, ESCANER_TS)} transpilado: ${e.message}\n\n` +
      '  Este chequeo lo carga solo, sin sus vecinos: escaner.ts no debe importar nada más que tipos.'
  )
}

const {
  mensajeDeRechazo, NADA_CANJEADO, GENERICO, leerConsulta, leerCanje, modoDe, armadoInicial, tocarSabor, tocarBolita,
  pasarBolita, faltan, textoDeCanjear, cargaDeCanje, nuevoId, textoDelPremio, textoDeQueda, textoDeEntrega,
} = mod
for (const [nombre, valor] of Object.entries({
  mensajeDeRechazo, NADA_CANJEADO, GENERICO, leerConsulta, leerCanje, modoDe, armadoInicial, tocarSabor, tocarBolita,
  pasarBolita, faltan, textoDeCanjear, cargaDeCanje, nuevoId, textoDelPremio, textoDeQueda, textoDeEntrega,
})) {
  if (!valor) die(`${path.relative(ROOT, ESCANER_TS)} no exporta ${nombre}.`)
}

const mostrar = v => JSON.stringify(v)

/** Corre `fn` y compara cada llave de `esperado` con lo que devolvió; un `throw` es un fallo. */
function comparar(fn, esperado) {
  const problemas = []
  let real
  try {
    real = fn()
  } catch (e) {
    return [`lanzó: ${e.message}`]
  }
  if (typeof real !== 'object' || real === null) return [`devolvió ${mostrar(real)}`]
  const llaves = new Set([...Object.keys(esperado), ...Object.keys(real)])
  for (const k of llaves) {
    if (real[k] !== esperado[k]) problemas.push(`${k} = ${mostrar(real[k])}, esperaba ${mostrar(esperado[k])}`)
  }
  return problemas
}

// ─── 1. Los textos fijos ────────────────────────────────────────────────────────────────

verificar(
  '«No se canjeó nada: el cupón sigue igual.» y el genérico, letra por letra',
  [
    ...(NADA_CANJEADO === 'No se canjeó nada: el cupón sigue igual.' ? [] : [`NADA_CANJEADO = ${mostrar(NADA_CANJEADO)}`]),
    ...(GENERICO.titulo === 'No se pudo canjear' ? [] : [`GENERICO.titulo = ${mostrar(GENERICO.titulo)}`]),
    ...(GENERICO.texto ===
    'El sistema respondió algo que esta pantalla todavía no conoce. Intenta de nuevo; si se repite, avisa a un Admin.'
      ? []
      : [`GENERICO.texto = ${mostrar(GENERICO.texto)}`]),
  ]
)

// ─── 2. Los seis motivos de hoy conservan título y texto, sin código ────────────────────

const DE_HOY = [
  ['not_found', 'QR no encontrado', 'Este código QR no existe en el sistema.'],
  ['already_used', 'Cupón ya canjeado', 'Este cupón ya fue utilizado anteriormente.'],
  ['expired', 'Cupón expirado', 'La vigencia de este entrenamiento ha terminado.'],
  ['stock_empty', 'Stock agotado', 'No quedan premios disponibles para este entrenamiento.'],
  ['forbidden', 'Sin permiso', 'Tu sesión no tiene acceso de personal.'],
  ['error', 'Error inesperado', 'Intenta escanear de nuevo.'],
]
for (const [motivo, titulo, texto] of DE_HOY) {
  verificar(`motivo de hoy ${motivo} → «${titulo}», sin código`, comparar(() => mensajeDeRechazo(motivo), { titulo, texto, codigo: null }))
}

// ─── 3. Un motivo nuevo: el genérico con su código para el Admin ────────────────────────

// Story 7.4: los tres rechazos del Canje ya no caen en el genérico, traen el texto de su tablero.
const DEL_CANJE = [
  ['cupon_propio', 'Es tu propio cupón', 'Nadie canjea un cupón de su propia cuenta. Pídele a otra persona del equipo que lo escanee.'],
  ['cupon_de_equipo', 'Cupón de alguien del equipo', 'Los cupones de las cuentas del equipo solo los canjea un Admin.'],
  [
    'sin_estacion',
    '¿En qué Estación estás?',
    'Hoy no tienes asistencia y tienes más de una Estación, así que no se sabe dónde registrar el Premio. Pon tu PIN en la tableta de tu Estación y vuelve a escanear.',
  ],
]
for (const [motivo, titulo, texto] of DEL_CANJE) {
  verificar(`motivo del Canje ${motivo} → «${titulo}», sin código`, comparar(() => mensajeDeRechazo(motivo), { titulo, texto, codigo: null }))
}

const generico = codigo => ({ titulo: GENERICO.titulo, texto: GENERICO.texto, codigo })
for (const motivo of ['premio_sin_definir', 'sabores_invalidos', 'actualizar_app', 'motivo_nuevo', 'constructor', 'toString', '__proto__']) {
  verificar(`motivo nuevo ${motivo} → «No se pudo canjear», código ${motivo}`, comparar(() => mensajeDeRechazo(motivo), generico(motivo)))
}
verificar(
  'motivo nuevo de más de 80 símbolos → código recortado a 80',
  comparar(() => mensajeDeRechazo('x'.repeat(200)), generico('x'.repeat(80)))
)

// ─── 4. Sin motivo: el genérico sin la línea del código ─────────────────────────────────

for (const [nombre, valor] of [
  ['ausente', undefined],
  ['nulo', null],
  ['vacío', ''],
  ['solo espacios', '   '],
  ['un número', 42],
  ['un objeto', { reason: 'x' }],
]) {
  verificar(`motivo ${nombre} → «No se pudo canjear», sin código`, comparar(() => mensajeDeRechazo(valor), generico(null)))
}

// ─── 5. Comparar estructuras completas ──────────────────────────────────────────────────

/** Texto canónico (llaves ordenadas) para comparar objetos y arreglos anidados. */
const canon = v =>
  Array.isArray(v)
    ? `[${v.map(canon).join(',')}]`
    : v !== null && typeof v === 'object'
      ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`
      : JSON.stringify(v)

/** Corre `fn` y compara todo lo que devolvió con `esperado`; un `throw` es un fallo. */
function igual(fn, esperado) {
  let real
  try {
    real = fn()
  } catch (e) {
    return [`lanzó: ${e.message}`]
  }
  return canon(real) === canon(esperado) ? [] : [`devolvió ${canon(real)}`, `esperaba  ${canon(esperado)}`]
}

// ─── 6. La respuesta de ver_cupon, sin confiar en su forma ──────────────────────────────

const PRES_DOBLE = { clave: 'doble', nombre: 'Doble', bolitas: 2, max_sabores: 2 }
const PRES_MEDIO = { clave: 'medio-litro', nombre: 'Medio litro', bolitas: 7, max_sabores: 4 }
const ACTIVOS = [{ slug: 'fresa', nombre: 'Fresa' }, { slug: 'limon', nombre: 'Limón' }]
const consulta = (premio, extra = {}) => ({
  success: true, cupon_id: 'c', cliente: { apodo: 'lupita_23' },
  dinamica: { id: 'd', descripcion: 'Reto de octubre', premio_texto: 'Gorra de la dinámica' },
  premio, sabores_activos: ACTIVOS, estacion: { codigo: 'E1', nombre: 'Estación 1' }, puntos: 10, ...extra,
})
const cupon = (premio, extra = {}) => ({
  ok: true,
  cupon: {
    apodo: 'lupita_23', dinamica: 'Reto de octubre', premio, saboresActivos: ACTIVOS, estacion: 'Estación 1', puntos: 10, ...extra,
  },
})
const DOBLE = { clave: 'doble', nombre: 'Doble', bolitas: 2, maxSabores: 2 }
const MEDIO = { clave: 'medio-litro', nombre: 'Medio litro', bolitas: 7, maxSabores: 4 }
const FIJO = { tipo: 'helado', aElegir: false, presentacion: DOBLE, sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 2 }], nombre: null }
const sinPremio = { ok: false, reason: null }

const CONSULTAS = [
  [
    'fijo',
    consulta({ tipo: 'helado', a_elegir: false, presentacion: PRES_DOBLE, sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 2 }], nombre: null }),
    cupon(FIJO),
  ],
  [
    'Medio litro a elegir',
    consulta({ tipo: 'helado', a_elegir: true, presentacion: PRES_MEDIO, sabores: [], nombre: null }),
    cupon({ tipo: 'helado', aElegir: true, presentacion: MEDIO, sabores: [], nombre: null }),
  ],
  [
    'de otro tipo',
    consulta({ tipo: 'otro', a_elegir: false, presentacion: null, sabores: [], nombre: 'Gorra Helados Mados' }),
    cupon({ tipo: 'otro', aElegir: false, presentacion: null, sabores: [], nombre: 'Gorra Helados Mados' }),
  ],
  [
    'de otro tipo sin nombre: el texto de la dinámica',
    consulta({ tipo: 'otro', a_elegir: true, presentacion: null, sabores: [] }),
    cupon({ tipo: 'otro', aElegir: false, presentacion: null, sabores: [], nombre: 'Gorra de la dinámica' }),
  ],
  [
    'Estación sin nombre, cliente nulo, sin dinámica, sin puntos y sabores que no son arreglo',
    consulta(
      { tipo: 'helado', a_elegir: false, presentacion: PRES_DOBLE, sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 2 }, { slug: 7 }, null] },
      { estacion: { codigo: 'E1', nombre: null }, cliente: null, dinamica: null, puntos: undefined, sabores_activos: 'x' }
    ),
    cupon(FIJO, { estacion: 'Estación E1', apodo: null, dinamica: null, saboresActivos: [] }),
  ],
  [
    'Estación con nombre suelto',
    consulta({ tipo: 'helado', a_elegir: false, presentacion: PRES_DOBLE, sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 2 }] }, { estacion: { codigo: 'E2', nombre: 'Centro' } }),
    cupon(FIJO, { estacion: 'Estación Centro' }),
  ],
  [
    'max_sabores de más se recorta a las bolitas',
    consulta({ tipo: 'helado', a_elegir: true, presentacion: { ...PRES_DOBLE, max_sabores: 9 }, sabores: [] }),
    cupon({ tipo: 'helado', aElegir: true, presentacion: DOBLE, sabores: [], nombre: null }),
  ],
  ['éxito sin premio', consulta(undefined), sinPremio],
  ['premio de un tipo desconocido', consulta({ tipo: 'puntos' }), sinPremio],
  ['helado sin Presentación', consulta({ tipo: 'helado', a_elegir: true, presentacion: null }), sinPremio],
  ['Presentación con 0 bolitas', consulta({ tipo: 'helado', a_elegir: true, presentacion: { ...PRES_DOBLE, bolitas: 0 } }), sinPremio],
  ['Presentación con bolitas en texto', consulta({ tipo: 'helado', a_elegir: true, presentacion: { ...PRES_DOBLE, bolitas: '2' } }), sinPremio],
  ['rechazo nuevo', { success: false, reason: 'cupon_de_equipo' }, { ok: false, reason: 'cupon_de_equipo' }],
  ['rechazo sin reason', { success: false }, sinPremio],
  ['success que no es true', { ...consulta(PRES_DOBLE), success: 'true' }, sinPremio],
  ['un texto', 'hola', sinPremio],
  ['un número', 42, sinPremio],
  ['un arreglo', [], sinPremio],
  ['nulo', null, sinPremio],
]
for (const [nombre, data, esperado] of CONSULTAS) {
  verificar(`leerConsulta: ${nombre}`, igual(() => leerConsulta(data), esperado))
}

// ─── 7. La respuesta de canjear_cupon: un éxito ya canjeó y se pinta con lo que traiga ──

const CANJE = {
  success: true, canje_id: 'k', cliente: { apodo: 'lupita_23' },
  premio: {
    tipo: 'helado', presentacion: { clave: 'doble', nombre: 'Doble' }, nombre: null,
    sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 1 }, { slug: 'picafresa', nombre: 'Picafresa', bolitas: 1 }],
  },
  bolitas: 2, puntos: { sumados: 10, total: 140 }, estacion: { codigo: 'E1', nombre: 'Estación 1' },
  persona: { nombre: 'Marvin' }, hora: '2026-11-21T21:15:00Z',
}
const HECHO = {
  apodo: 'lupita_23', tipo: 'helado', presentacion: 'Doble', nombre: null,
  sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 1 }, { slug: 'picafresa', nombre: 'Picafresa', bolitas: 1 }],
  bolitas: 2, puntosSumados: 10, puntosTotal: 140, estacion: 'Estación 1', persona: 'Marvin', hora: '2026-11-21T21:15:00Z',
}
const VACIO = {
  apodo: null, tipo: null, presentacion: null, nombre: null, sabores: [], bolitas: null,
  puntosSumados: null, puntosTotal: null, estacion: null, persona: null, hora: null,
}
for (const [nombre, data, esperado] of [
  ['éxito completo', CANJE, { ok: true, canje: HECHO }],
  ['éxito sin nada más', { success: true }, { ok: true, canje: VACIO }],
  [
    'éxito con campos de otro tipo',
    { success: true, cliente: 'x', premio: { tipo: 'puntos', sabores: 'x' }, bolitas: -1, puntos: { total: '140' }, persona: null, hora: 5 },
    { ok: true, canje: VACIO },
  ],
  ['rechazo del servidor', { success: false, reason: 'already_used' }, { ok: false, reason: 'already_used' }],
  ['rechazo sin reason', { success: false }, sinPremio],
  ['un texto', 'hola', sinPremio],
  ['nulo', null, sinPremio],
]) {
  verificar(`leerCanje: ${nombre}`, igual(() => leerCanje(data), esperado))
}

// ─── 8. El armado de bolitas: las reglas de «Armar un Artículo» ─────────────────────────

const mDoble = modoDe(DOBLE)
const mTriple = modoDe({ clave: 'triple', nombre: 'Triple', bolitas: 3, maxSabores: 3 })
const mMedio = modoDe(MEDIO)
const tocar = (modo, ...slugs) => slugs.reduce((a, s) => tocarSabor(a, modo, s), armadoInicial(modo))
const cuenta = a => {
  const c = {}
  for (const s of a.bolitas) if (s !== null) c[s] = (c[s] ?? 0) + 1
  return c
}

verificar('modoDe: solo el Medio litro reparte', igual(() => [mDoble.medio, mTriple.medio, mMedio.medio, mMedio.maxSabores, mMedio.bolitas], [false, false, true, 4, 7]))
verificar('Doble con un toque: las dos bolitas', igual(() => tocar(mDoble, 'limon').bolitas, ['limon', 'limon']))
verificar('Doble con dos toques: uno y uno', igual(() => tocar(mDoble, 'limon', 'fresa').bolitas, ['limon', 'fresa']))
verificar('Doble con tres toques: el tercero cambia la última', igual(() => tocar(mDoble, 'limon', 'fresa', 'mango').bolitas, ['limon', 'mango']))
verificar(
  'Triple: Oreo → Oreo, Nuez, Nuez → Oreo, Nuez, Mamey',
  igual(() => [tocar(mTriple, 'oreo').bolitas, tocar(mTriple, 'oreo', 'nuez').bolitas, tocar(mTriple, 'oreo', 'nuez', 'mamey').bolitas], [
    ['oreo', 'oreo', 'oreo'], ['oreo', 'nuez', 'nuez'], ['oreo', 'nuez', 'mamey'],
  ])
)
verificar(
  'tocar una bolita y luego un Sabor cambia solo esa',
  igual(() => tocarSabor(tocarBolita(tocar(mDoble, 'limon', 'fresa'), mDoble, 0), mDoble, 'mango').bolitas, ['mango', 'fresa'])
)
verificar(
  'tocar la misma bolita dos veces la suelta',
  igual(() => tocarBolita(tocarBolita(armadoInicial(mDoble), mDoble, 1), mDoble, 1).bolita, null)
)
verificar(
  'una bolita suelta llenada: falta la otra',
  igual(() => {
    const a = tocarSabor(tocarBolita(armadoInicial(mDoble), mDoble, 1), mDoble, 'fresa')
    return [a.bolitas, faltan(a, mDoble), textoDeCanjear(faltan(a, mDoble))]
  }, [[null, 'fresa'], 1, 'Falta 1 sabor'])
)
verificar(
  'el botón: «Falta 3 sabores», «Falta 1 sabor» y «Canjear»',
  igual(() => [textoDeCanjear(faltan(armadoInicial(mTriple), mTriple)), textoDeCanjear(1), textoDeCanjear(0)], ['Falta 3 sabores', 'Falta 1 sabor', 'Canjear'])
)
verificar('Medio litro sin Sabores: «Falta 1 sabor»', igual(() => textoDeCanjear(faltan(armadoInicial(mMedio), mMedio)), 'Falta 1 sabor'))
verificar('Medio litro con 1 Sabor: las 7 bolitas', igual(() => { const a = tocar(mMedio, 'limon'); return [a.bolitas.length, cuenta(a), faltan(a, mMedio)] }, [7, { limon: 7 }, 0]))
verificar('Medio litro con 2 Sabores: 4 y 3', igual(() => tocar(mMedio, 'limon', 'fresa').bolitas, ['limon', 'limon', 'limon', 'limon', 'fresa', 'fresa', 'fresa']))
verificar('Medio litro con 4 Sabores: 2, 2, 2 y 1', igual(() => cuenta(tocar(mMedio, 'limon', 'fresa', 'mango', 'oreo')), { limon: 2, fresa: 2, mango: 2, oreo: 1 }))
verificar(
  'Medio litro: un quinto Sabor avisa y no cambia nada',
  igual(() => {
    const a = tocar(mMedio, 'limon', 'fresa', 'mango', 'oreo')
    const b = tocarSabor(a, mMedio, 'nuez')
    return [b.aviso, canon(b.bolitas) === canon(a.bolitas)]
  }, [true, true])
)
verificar('Medio litro: quitar un Sabor reparte otra vez', igual(() => cuenta(tocar(mMedio, 'limon', 'fresa', 'mango', 'oreo', 'fresa')), { limon: 3, mango: 2, oreo: 2 }))
verificar('Medio litro: quitar el único deja todo por llenar', igual(() => { const a = tocar(mMedio, 'limon', 'limon'); return [a.bolitas.every(s => s === null), faltan(a, mMedio)] }, [true, 1]))
verificar('Medio litro: la pastilla de Fresa le pasa una bolita de Limón', igual(() => cuenta(pasarBolita(tocar(mMedio, 'limon', 'fresa'), mMedio, 'fresa')), { limon: 3, fresa: 4 }))
verificar(
  'Medio litro: el donador es el que tiene más (empate, el primero)',
  igual(() => cuenta(pasarBolita(tocar(mMedio, 'limon', 'fresa', 'mango', 'oreo'), mMedio, 'oreo')), { limon: 1, fresa: 2, mango: 2, oreo: 2 })
)
verificar(
  'Medio litro: nadie baja de 1 bolita',
  igual(() => {
    let a = tocar(mMedio, 'limon', 'fresa')
    for (let i = 0; i < 6; i++) a = pasarBolita(a, mMedio, 'limon')
    return [cuenta(a), a.bolitas.length]
  }, [{ limon: 6, fresa: 1 }, 7])
)
verificar('Medio litro: pasar a un Sabor que no está no cambia nada', igual(() => cuenta(pasarBolita(tocar(mMedio, 'limon', 'fresa'), mMedio, 'oreo')), { limon: 4, fresa: 3 }))
verificar('Medio litro: no hay bolitas sueltas', igual(() => tocarBolita(tocar(mMedio, 'limon'), mMedio, 0).bolita, null))
verificar('fuera del Medio litro no se pasan bolitas', igual(() => pasarBolita(tocar(mDoble, 'limon', 'fresa'), mDoble, 'fresa').bolitas, ['limon', 'fresa']))

// ─── 9. La carga de canjear_cupon ───────────────────────────────────────────────────────

const A_ELEGIR_DOBLE = { tipo: 'helado', aElegir: true, presentacion: DOBLE, sabores: [], nombre: null }
const A_ELEGIR_MEDIO = { tipo: 'helado', aElegir: true, presentacion: MEDIO, sabores: [], nombre: null }
const OTRO = { tipo: 'otro', aElegir: false, presentacion: null, sabores: [], nombre: 'Gorra' }
for (const [nombre, fn, esperado] of [
  ['fijo: sin Sabores', () => cargaDeCanje('i', 'c', FIJO, null), { p_id: 'i', p_cupon_id: 'c', p_sabores: [] }],
  ['de otro tipo: sin Sabores', () => cargaDeCanje('i', 'c', OTRO, null), { p_id: 'i', p_cupon_id: 'c', p_sabores: [] }],
  ['Doble a elegir completo: un slug por bolita', () => cargaDeCanje('i', 'c', A_ELEGIR_DOBLE, tocar(mDoble, 'limon', 'fresa')), { p_id: 'i', p_cupon_id: 'c', p_sabores: ['limon', 'fresa'] }],
  ['Doble a elegir incompleto: no se manda', () => cargaDeCanje('i', 'c', A_ELEGIR_DOBLE, tocarSabor(tocarBolita(armadoInicial(mDoble), mDoble, 1), mDoble, 'fresa')), null],
  ['a elegir sin armado: no se manda', () => cargaDeCanje('i', 'c', A_ELEGIR_DOBLE, null), null],
  ['a elegir con bolitas de más: no se manda', () => cargaDeCanje('i', 'c', A_ELEGIR_DOBLE, tocar(mTriple, 'limon')), null],
  ['Medio litro de 2 Sabores: las 7 bolitas', () => cargaDeCanje('i', 'c', A_ELEGIR_MEDIO, tocar(mMedio, 'limon', 'fresa')), {
    p_id: 'i', p_cupon_id: 'c', p_sabores: ['limon', 'limon', 'limon', 'limon', 'fresa', 'fresa', 'fresa'],
  }],
  ['Medio litro sin Sabores: no se manda', () => cargaDeCanje('i', 'c', A_ELEGIR_MEDIO, armadoInicial(mMedio)), null],
]) {
  verificar(`cargaDeCanje: ${nombre}`, igual(fn, esperado))
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
verificar('nuevoId: uuid v4, distinto cada vez', igual(() => { const a = nuevoId(); const b = nuevoId(); return [UUID_V4.test(a), UUID_V4.test(b), a !== b] }, [true, true, true]))
verificar('nuevoId sin randomUUID (contexto no seguro): uuid v4 con getRandomValues', igual(() => {
  Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
  try {
    const a = nuevoId()
    return [UUID_V4.test(a), a !== nuevoId()]
  } finally {
    delete globalThis.crypto.randomUUID
  }
}, [true, true]))

// ─── 10. Los textos del Premio ──────────────────────────────────────────────────────────

const cuponDe = premio => cupon(premio).cupon
for (const [nombre, fn, esperado] of [
  ['queda, fijo', () => textoDeQueda(cuponDe(FIJO)), 'Queda en la Estación 1 a tu nombre y descuenta 2 bolitas de los botes abiertos.'],
  ['queda, otro', () => textoDeQueda(cuponDe(OTRO)), 'No es helado: no descuenta bolitas. Queda en la Estación 1 a tu nombre.'],
  ['premio entregado, Doble de dos Sabores', () => textoDelPremio(HECHO), 'Doble · Limón y Picafresa'],
  ['premio entregado, Doble fijo', () => textoDelPremio({ ...HECHO, sabores: [{ slug: 'limon', nombre: 'Limón', bolitas: 2 }] }), 'Doble · Limón'],
  [
    'premio entregado, Medio litro',
    () => textoDelPremio({ ...HECHO, presentacion: 'Medio litro', sabores: [{ slug: 'fresa', nombre: 'Fresa', bolitas: 3 }, { slug: 'limon', nombre: 'Limón', bolitas: 4 }] }),
    'Medio litro · Fresa (3) y Limón (4)',
  ],
  ['premio entregado, otro', () => textoDelPremio({ ...VACIO, tipo: 'otro', nombre: 'Gorra' }), 'Gorra'],
  ['entrega sin hora', () => textoDeEntrega({ ...HECHO, hora: null }), 'Quedó en la Estación 1 a nombre de Marvin. Las 2 bolitas salieron de los botes abiertos de Limón y Picafresa.'],
  ['entrega de otro tipo', () => textoDeEntrega({ ...VACIO, tipo: 'otro', estacion: 'Estación 1', persona: 'Marvin' }), 'Quedó en la Estación 1 a nombre de Marvin.'],
  ['entrega con hora', () => textoDeEntrega(HECHO).startsWith('Quedó en la Estación 1 a nombre de Marvin, a las '), true],
]) {
  verificar(`texto: ${nombre}`, igual(fn, esperado))
}

// ─── Resumen ─────────────────────────────────────────────────────────────────────────

console.log()
if (fallos > 0) {
  console.log(`✖ ${fallos} de ${checks} checks fallaron`)
  process.exit(1)
}
console.log(`✓ ${checks} de ${checks} checks pasaron`)
