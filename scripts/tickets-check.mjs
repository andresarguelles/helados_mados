#!/usr/bin/env node
/**
 * Guardarraíl de `src/lib/palabrasDeTicket.ts` (MVP 0, Story 5.4; decisiones 176 y 177). No escribe
 * nada: transpila el archivo con el `typescript` del repo, lo importa y afirma las reglas de las
 * palabras de ticket: la forma (COMETA482), el reparto de lo que se pega de producción (espacios,
 * comas, renglones, minúsculas, repetidas, sin forma) y su conteo contra «Cupones en tickets», la
 * palabra que llega por el QR (`/generar?palabra=`) con basura, el texto de cada razón de
 * `redeem_keyword` (las de antes sin cambio y las tres nuevas) y los conteos en singular y plural.
 *
 * Corre en `npm run build`, justo después de `escaner:check`. Mismo estilo ✓/✗; sale con código 1
 * si hubo algún ✗, listando todos los fallos de un jalón. El sitio no tiene corredor de pruebas:
 * esto es lo que lo reemplaza para este módulo.
 *
 * Uso: `node scripts/tickets-check.mjs [ruta a palabrasDeTicket.ts]`.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { ROOT, die } from './lib/db.mjs'

const ARCHIVO = path.resolve(process.argv[2] ?? path.join(ROOT, 'src', 'lib', 'palabrasDeTicket.ts'))

let fallos = 0
let checks = 0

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

if (!fs.existsSync(ARCHIVO)) die(`No encuentro ${ARCHIVO}.`)

const { outputText, diagnostics } = ts.transpileModule(fs.readFileSync(ARCHIVO, 'utf8'), {
  fileName: path.basename(ARCHIVO),
  reportDiagnostics: true,
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
})
if (diagnostics?.length) {
  die(
    `${path.relative(ROOT, ARCHIVO)} no transpila:\n` +
      diagnostics.map(d => `  - ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`).join('\n')
  )
}

let mod
try {
  mod = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
} catch (e) {
  die(
    `No pude importar ${path.relative(ROOT, ARCHIVO)} transpilado: ${e.message}\n\n` +
      '  Este chequeo lo carga solo, sin sus vecinos: palabrasDeTicket.ts no debe importar nada.'
  )
}

const {
  esPalabraDeTicket, esPalabraInterna, palabraVisible, analizarPegadas, listasParaCrear, resumenDePegadas,
  cuponesValidos, palabraDeUrl, mensajeDeCanje, mensajeDeTickets, resumenDeConteo, resumenDePalabras,
} = mod
for (const [nombre, valor] of Object.entries({
  esPalabraDeTicket, esPalabraInterna, palabraVisible, analizarPegadas, listasParaCrear, resumenDePegadas,
  cuponesValidos, palabraDeUrl, mensajeDeCanje, mensajeDeTickets, resumenDeConteo, resumenDePalabras,
})) {
  if (!valor) die(`${path.relative(ROOT, ARCHIVO)} no exporta ${nombre}.`)
}

const mostrar = v => JSON.stringify(v)

/** Corre `fn` y compara su resultado con `esperado` (por JSON); un `throw` es un fallo. */
function igual(fn, esperado) {
  let real
  try {
    real = fn()
  } catch (e) {
    return [`lanzó: ${e.message}`]
  }
  return mostrar(real) === mostrar(esperado) ? [] : [`dio ${mostrar(real)}, esperaba ${mostrar(esperado)}`]
}

function tabla(titulo, casos) {
  for (const [nombre, fn, esperado] of casos) verificar(`${titulo}: ${nombre}`, igual(fn, esperado))
}

// ─── 1. La forma de una palabra de ticket ─────────────────────────────────────────────

tabla('forma', [
  ['COMETA482', () => esPalabraDeTicket('COMETA482'), true],
  ['minúsculas y orillas', () => esPalabraDeTicket('  cometa482 '), true],
  ['4 letras', () => esPalabraDeTicket('ORBE234'), true],
  ['9 letras', () => esPalabraDeTicket('NEBULOSAS999'), true],
  ['3 letras', () => esPalabraDeTicket('SOL234'), false],
  ['10 letras', () => esPalabraDeTicket('ASTRONAUTA234'), false],
  ['2 dígitos (la forma vieja)', () => esPalabraDeTicket('COMETA48'), false],
  ['4 dígitos', () => esPalabraDeTicket('COMETA4823'), false],
  ['con 1', () => esPalabraDeTicket('COMETA481'), false],
  ['con 0', () => esPalabraDeTicket('COMETA402'), false],
  ['palabra pública', () => esPalabraDeTicket('LIMONADA'), false],
  ['espacio en medio', () => esPalabraDeTicket('COMETA 482'), false],
  ['interna', () => esPalabraInterna('TICKETS-ABCDEF234567'), true],
  ['interna corta', () => esPalabraInterna('TICKETS-ABC'), false],
  ['TICKETS a secas', () => esPalabraInterna('TICKETS'), false],
  ['pública no es interna', () => esPalabraInterna('LIMONADA'), false],
  ['se ve TICKETS', () => palabraVisible('TICKETS-ABCDEF234567'), 'TICKETS'],
  ['se ve TICKETS por la lista', () => palabraVisible('OTRA', true), 'TICKETS'],
  ['la pública se ve igual', () => palabraVisible('LIMONADA'), 'LIMONADA'],
])

// ─── 2. Lo que se pega de producción ──────────────────────────────────────────────────

const DIEZ = 'COMETA482 NEBULOSA735 ORBITA268 GALAXIA947 PULSAR352 AURORA829 SATURNO463 COHETE596 ECLIPSE274 PEGASO638'
const LISTA = DIEZ.split(' ')

tabla('pegadas', [
  ['espacios', () => analizarPegadas(DIEZ).palabras, LISTA],
  ['comas, renglones, tabuladores y punto y coma',
    () => analizarPegadas(`${LISTA.slice(0, 3).join(', ')}\n${LISTA.slice(3, 6).join('\r\n')}\t${LISTA.slice(6, 8).join(';')} ,, ${LISTA.slice(8).join('\n\n')}`).palabras,
    LISTA],
  ['minúsculas', () => analizarPegadas('cometa482 Nebulosa735').palabras, ['COMETA482', 'NEBULOSA735']],
  ['vacío', () => analizarPegadas('  \n , ').palabras, []],
  ['repetidas', () => analizarPegadas('COMETA482 cometa482 ORBITA268').repetidas, ['COMETA482']],
  ['repetidas cuentan en el total', () => analizarPegadas('COMETA482 cometa482 ORBITA268').palabras.length, 3],
  ['sin forma', () => analizarPegadas('COMETA48 LIMONADA ORBITA268').sinForma, ['COMETA48', 'LIMONADA']],
  ['10 listas para 10', () => listasParaCrear(analizarPegadas(DIEZ), 10), true],
  ['10 no sirven para 9', () => listasParaCrear(analizarPegadas(DIEZ), 9), false],
  ['9 no sirven para 10', () => listasParaCrear(analizarPegadas(LISTA.slice(0, 9).join(' ')), 10), false],
  ['con una repetida no', () => listasParaCrear(analizarPegadas(`${LISTA.slice(0, 9).join(' ')} COMETA482`), 10), false],
  ['con una sin forma no', () => listasParaCrear(analizarPegadas(`${LISTA.slice(0, 9).join(' ')} COMETA48`), 10), false],
  ['vacío no sirve', () => listasParaCrear(analizarPegadas(''), 10), false],
])

tabla('línea bajo la caja', [
  ['10 listas', () => resumenDePegadas(analizarPegadas(DIEZ), 10),
    { listo: true, texto: '10 palabras listas, todas con el formato de ticket' }],
  ['1 lista', () => resumenDePegadas(analizarPegadas('COMETA482'), 1),
    { listo: true, texto: '1 palabra lista, con el formato de ticket' }],
  ['no cuadra con los cupones', () => resumenDePegadas(analizarPegadas(DIEZ), 12),
    { listo: false, texto: '10 palabras, todas con el formato de ticket; «Cupones en tickets» dice 12' }],
  ['cupones inválidos', () => resumenDePegadas(analizarPegadas(DIEZ), null).listo, false],
  ['sin forma', () => resumenDePegadas(analizarPegadas('COMETA48 ORBITA268'), 2),
    { listo: false, texto: '2 palabras; sin el formato de ticket: COMETA48' }],
  ['repetidas', () => resumenDePegadas(analizarPegadas('ORBITA268 orbita268'), 2),
    { listo: false, texto: '2 palabras; repetidas: ORBITA268' }],
  ['muchas sin forma', () => resumenDePegadas(analizarPegadas('A B C D E'), 5).texto,
    '5 palabras; sin el formato de ticket: A, B, C y 2 más'],
  ['vacío', () => resumenDePegadas(analizarPegadas(''), 10), { listo: false, texto: 'Todavía no hay palabras pegadas.' }],
])

tabla('cupones en tickets', [
  ['10', () => cuponesValidos('10'), 10],
  ['1', () => cuponesValidos('1'), 1],
  ['50', () => cuponesValidos('50'), 50],
  ['orillas', () => cuponesValidos(' 7 '), 7],
  ['0', () => cuponesValidos('0'), null],
  ['51', () => cuponesValidos('51'), null],
  ['100', () => cuponesValidos('100'), null],
  ['negativo', () => cuponesValidos('-1'), null],
  ['decimal', () => cuponesValidos('1.5'), null],
  ['vacío', () => cuponesValidos(''), null],
  ['letras', () => cuponesValidos('diez'), null],
])

// ─── 3. La palabra del QR (`/generar?palabra=`) ───────────────────────────────────────

tabla('palabra de la URL', [
  ['tal cual', () => palabraDeUrl('COMETA482'), 'COMETA482'],
  ['minúsculas', () => palabraDeUrl('cometa482'), 'COMETA482'],
  ['espacios', () => palabraDeUrl('  COMETA 482  '), 'COMETA482'],
  ['signos y etiquetas', () => palabraDeUrl('<b>cometa-482</b>";'), 'BCOMETA482B'],
  ['más de 30', () => palabraDeUrl('A'.repeat(40)), 'A'.repeat(30)],
  ['solo basura', () => palabraDeUrl('%%% !! --'), null],
  ['vacía', () => palabraDeUrl(''), null],
  ['ausente', () => palabraDeUrl(null), null],
  ['indefinida', () => palabraDeUrl(undefined), null],
])

// ─── 4. Los textos de cada razón ──────────────────────────────────────────────────────

tabla('razón del canje', [
  ['invalid (sin cambio)', () => mensajeDeCanje('invalid'), 'La palabra ya no está activa.'],
  ['expired (sin cambio)', () => mensajeDeCanje('expired'), 'Este entrenamiento ha expirado.'],
  ['already_redeemed (sin cambio)', () => mensajeDeCanje('already_redeemed'), '¡Ya usaste esta palabra secreta! Solo una vez por entrenamiento.'],
  ['not_authenticated (sin cambio)', () => mensajeDeCanje('not_authenticated'), 'Tu sesión expiró. Inicia sesión de nuevo.'],
  ['no_username (sin cambio)', () => mensajeDeCanje('no_username'), 'Primero elige tu apodo para poder usar la palabra secreta.'],
  ['palabra_usada', () => mensajeDeCanje('palabra_usada'), 'Esta palabra ya se usó: cada palabra de ticket da un solo Cupón.'],
  ['ya_tienes_cupon', () => mensajeDeCanje('ya_tienes_cupon'), 'Ya tienes el Cupón de este entrenamiento. La palabra sigue libre: regálasela a alguien.'],
  ['demasiados_intentos', () => mensajeDeCanje('demasiados_intentos'), 'Demasiados intentos con palabras que no existen. Espera una hora y vuelve a intentar.'],
  ['desconocida', () => mensajeDeCanje('otra_cosa'), 'Error inesperado.'],
  ['error de red', () => mensajeDeCanje('error'), 'Error inesperado.'],
])

tabla('razón al crear', [
  ['palabras_invalidas dice que no se creó nada', () => mensajeDeTickets('palabras_invalidas').endsWith('No se creó nada.'), true],
  ['fechas', () => mensajeDeTickets('fechas_invalidas'), 'La fecha de fin debe ser posterior a la de inicio.'],
  ['cupones', () => mensajeDeTickets('cupones_invalidos'), 'Los cupones en tickets van de 1 a 50.'],
  ['permiso', () => mensajeDeTickets('sin_permiso'), 'Solo el Superadmin crea entrenamientos de tickets y ve sus palabras.'],
  ['con referencia', () => mensajeDeTickets('error_interno', 'E-123'), 'Algo falló en el servidor. Referencia: E-123'],
  ['desconocida', () => mensajeDeTickets('otra_cosa'), 'No se pudo completar. Revisa tu conexión e intenta otra vez.'],
])

// ─── 5. Conteos en singular y plural ──────────────────────────────────────────────────

const p = (estado, impresa_en = null) => ({ estado, impresa_en })

tabla('conteos', [
  ['tarjeta', () => resumenDeConteo(10, 4, 1), '10 cupones en tickets · 4 impresos · 1 canjeado'],
  ['tarjeta en singular', () => resumenDeConteo(1, 1, 0), '1 cupón en tickets · 1 impreso · 0 canjeados'],
  ['lista nueva', () => resumenDePalabras(Array.from({ length: 10 }, () => p('libre'))), '10 palabras · ninguna impresa todavía'],
  ['lista en curso', () => resumenDePalabras([
    p('canjeada', '2026-12-14T10:00:00Z'), p('impresa', 'x'), p('impresa', 'x'), p('libre'), p('impresa', 'x'),
    ...Array.from({ length: 5 }, () => p('libre')),
  ]), '10 palabras · 4 impresas · 1 canjeada'],
  ['canjeada en producción sin imprimir allá', () => resumenDePalabras([p('canjeada'), p('libre')]),
    '2 palabras · 0 impresas · 1 canjeada'],
  ['una sola', () => resumenDePalabras([p('impresa', 'x')]), '1 palabra · 1 impresa'],
])

// ─── Resumen ─────────────────────────────────────────────────────────────────────────

console.log()
if (fallos > 0) {
  console.log(`✖ ${fallos} de ${checks} checks fallaron`)
  process.exit(1)
}
console.log(`✓ ${checks} de ${checks} checks pasaron`)
