#!/usr/bin/env node
/**
 * Guardarraíl de `src/lib/escaner.ts` (MVP 0, Story 7.1; AR-35 y AD-18). No escribe nada: transpila
 * el archivo con el `typescript` del repo, lo importa y afirma lo que el escáner entiende de
 * `scan_coupon`: los seis motivos de hoy conservan su título y su texto; un motivo nuevo (los que
 * traerá la Story 7.5) se ve como «No se pudo canjear» con su código para el Admin; un motivo
 * vacío o ausente, igual pero sin código; y una respuesta a la que le falte algo nunca lanza.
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

const { mensajeDeRechazo, leerRespuestaDeEscaneo, NADA_CANJEADO, GENERICO } = mod
for (const [nombre, valor] of Object.entries({ mensajeDeRechazo, leerRespuestaDeEscaneo, NADA_CANJEADO, GENERICO })) {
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

const generico = codigo => ({ titulo: GENERICO.titulo, texto: GENERICO.texto, codigo })
for (const motivo of ['cupon_propio', 'cupon_de_equipo', 'sin_estacion', 'constructor', 'toString', '__proto__']) {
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

// ─── 5. La respuesta de scan_coupon, sin confiar en su forma ────────────────────────────

const exito = (apodo, premio, puntos) => ({ success: true, apodo, premio, puntos })
const rechazo = reason => ({ success: false, reason })
const RESPUESTAS = [
  [
    'éxito completo',
    { success: true, user: { id: 'u', username: 'lupita_23', total_points: 140 }, dynamic: { prize_label: 'Doble' } },
    exito('lupita_23', 'Doble', 140),
  ],
  ['éxito sin user', { success: true, dynamic: { prize_label: 'Doble' } }, exito(null, 'Doble', null)],
  ['éxito con user nulo', { success: true, user: null, dynamic: { prize_label: 'Doble' } }, exito(null, 'Doble', null)],
  ['éxito sin dynamic', { success: true, user: { username: 'lupita_23', total_points: 140 } }, exito('lupita_23', null, 140)],
  [
    'éxito con dynamic sin prize_label',
    { success: true, user: { username: 'lupita_23', total_points: 140 }, dynamic: { id: 'd' } },
    exito('lupita_23', null, 140),
  ],
  [
    'éxito con campos de otro tipo',
    { success: true, user: { username: 7, total_points: '140' }, dynamic: { prize_label: ['Doble'] } },
    exito(null, null, null),
  ],
  ['éxito sin nada más', { success: true }, exito(null, null, null)],
  ['rechazo de hoy', { success: false, reason: 'already_used' }, rechazo('already_used')],
  ['rechazo nuevo', { success: false, reason: 'cupon_propio' }, rechazo('cupon_propio')],
  ['rechazo sin reason', { success: false }, rechazo(null)],
  ['rechazo con reason que no es texto', { success: false, reason: 5 }, rechazo(null)],
  ['success que no es true', { success: 'true', user: {}, dynamic: {} }, rechazo(null)],
  ['un texto', 'hola', rechazo(null)],
  ['un número', 42, rechazo(null)],
  ['un arreglo', [], rechazo(null)],
  ['nulo', null, rechazo(null)],
]
for (const [nombre, data, esperado] of RESPUESTAS) {
  verificar(`leerRespuestaDeEscaneo: ${nombre}`, comparar(() => leerRespuestaDeEscaneo(data), esperado))
}

// ─── Resumen ─────────────────────────────────────────────────────────────────────────

console.log()
if (fallos > 0) {
  console.log(`✖ ${fallos} de ${checks} checks fallaron`)
  process.exit(1)
}
console.log(`✓ ${checks} de ${checks} checks pasaron`)
