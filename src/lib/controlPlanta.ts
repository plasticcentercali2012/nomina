import { AjusteInventario, CatalogoMaterial, EtapaPlanta, InventarioPlanta, MovimientoPlanta, RegistroDiario, TipoAjusteInventario } from '../types';

/** El material sigue a peletizado y extrusión (Termo no: se vende como materia prima al aglutinarse). */
export function materialContinuaPeletizado(material: CatalogoMaterial | undefined) {
  return material?.continua_peletizado !== false;
}

/** Etapas de control de planta en las que se puede registrar un material. */
export function materialAplicaEnEtapa(material: CatalogoMaterial, etapa: EtapaPlanta) {
  return etapa === 'recepcion' || materialContinuaPeletizado(material);
}

/**
 * Etapas del ciclo completo de planta, en el orden físico del material:
 * camión → picado → lavado → aglutinado → peletizado → extrusión.
 *
 * - recepcion, peletizado y extrusion vienen de `movimientos_planta`.
 * - picado, lavado y aglutinado vienen de `registros_diarios` (nómina por kilo).
 */
export type EtapaCiclo = 'recepcion' | 'picado' | 'lavado' | 'aglutinado' | 'peletizado' | 'extrusion';

export const ETAPAS_CICLO: Array<{ key: EtapaCiclo; label: string; descripcion: string }> = [
  { key: 'recepcion', label: 'Camión', descripcion: 'Kilos descargados del camión' },
  { key: 'picado', label: 'Picado', descripcion: 'Kilos picados' },
  { key: 'lavado', label: 'Lavado', descripcion: 'Kilos lavados (no todos los materiales se lavan)' },
  { key: 'aglutinado', label: 'Aglutinado', descripcion: 'Kilos aglutinados (incluye el soplado añadido)' },
  { key: 'peletizado', label: 'Peletizado', descripcion: 'Kilos peletizados' },
  { key: 'extrusion', label: 'Extrusión', descripcion: 'Kilos extruidos (vendidos)' }
];

export const ETAPAS_PLANTA: Array<{ key: EtapaPlanta; label: string }> = [
  { key: 'recepcion', label: 'Descarga de camión' },
  { key: 'peletizado', label: 'Peletizado' },
  { key: 'extrusion', label: 'Extrusión' }
];

export function nombreEtapaPlanta(etapa: EtapaPlanta) {
  return ETAPAS_PLANTA.find((item) => item.key === etapa)?.label ?? etapa;
}

/**
 * Comparaciones entre etapas que se muestran en el balance.
 * Lavado no se compara directamente porque solo aplica a algunos materiales
 * (por ejemplo Termo pasa de picado a aglutinado sin lavarse).
 */
export const COMPARACIONES_CICLO: Array<{ key: string; desde: EtapaCiclo; hasta: EtapaCiclo; label: string; soloContinuan: boolean }> = [
  { key: 'recepcion-picado', desde: 'recepcion', hasta: 'picado', label: 'Camión → Picado', soloContinuan: false },
  { key: 'picado-aglutinado', desde: 'picado', hasta: 'aglutinado', label: 'Picado → Aglutinado', soloContinuan: false },
  // Solo materiales que continúan a peletizado (Termo se excluye: se vende al aglutinarse).
  { key: 'aglutinado-peletizado', desde: 'aglutinado', hasta: 'peletizado', label: 'Aglutinado → Peletizado', soloContinuan: true },
  { key: 'peletizado-extrusion', desde: 'peletizado', hasta: 'extrusion', label: 'Peletizado → Extrusión', soloContinuan: true }
];

function normalizar(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
}

/**
 * Etapas del ciclo a las que corresponde un proceso de nómina.
 * Un proceso combinado (por ejemplo "Lavador y Aglutinado") cuenta en ambas etapas,
 * porque el material pasó por las dos.
 */
export function etapasCicloDelProceso(proceso: string): EtapaCiclo[] {
  const n = normalizar(proceso);
  if (n.startsWith('picad')) return ['picado'];
  const etapas: EtapaCiclo[] = [];
  if (n.includes('lav')) etapas.push('lavado');
  if (n.includes('aglut') || n.includes('aglit')) etapas.push('aglutinado');
  return etapas;
}

export type KilosPorEtapa = Record<EtapaCiclo, number> & { soplado: number };

export function kilosVacios(): KilosPorEtapa {
  return { recepcion: 0, picado: 0, lavado: 0, aglutinado: 0, peletizado: 0, extrusion: 0, soplado: 0 };
}

/**
 * Agrupa registros de nómina y movimientos de planta por una clave (material o fecha).
 *
 * Soplado: es material que se AÑADE en el aglutinado. El peso registrado de aglutinado
 * ya lo incluye (por eso en nómina se descuenta: ese kilo no se paga). Para el control
 * de planta las etapas muestran el peso físico registrado (sin restar el soplado) y
 * `soplado` acumula, en positivo, los kilos de soplado añadidos en el aglutinado.
 * Para agrupar por material, el soplado se asigna a su material de referencia.
 */
export function agruparCiclo(
  registros: RegistroDiario[],
  movimientos: MovimientoPlanta[],
  clave: (item: { fecha: string; material: string }) => string
): Record<string, KilosPorEtapa> {
  const resultado: Record<string, KilosPorEtapa> = {};
  const obtener = (key: string) => (resultado[key] ??= kilosVacios());

  registros.forEach((registro) => {
    const peso = registro.peso_kg ?? 0;
    const material = registro.es_ajuste_soplado ? registro.material_referencia ?? registro.material : registro.material;
    const fila = obtener(clave({ fecha: registro.fecha, material }));
    const etapas = etapasCicloDelProceso(registro.proceso);
    if (registro.es_ajuste_soplado) {
      if (etapas.includes('aglutinado')) fila.soplado += Math.abs(peso);
      return;
    }
    etapas.forEach((etapa) => { fila[etapa] += peso; });
  });

  movimientos.forEach((movimiento) => {
    const fila = obtener(clave({ fecha: movimiento.fecha, material: movimiento.material }));
    fila[movimiento.etapa] += Number(movimiento.peso_kg) || 0;
  });

  return resultado;
}

export function sumarKilos(filas: KilosPorEtapa[]): KilosPorEtapa {
  return filas.reduce((total, fila) => {
    (Object.keys(total) as Array<keyof KilosPorEtapa>).forEach((key) => { total[key] += fila[key]; });
    return total;
  }, kilosVacios());
}

/** Porcentaje de `hasta` sobre `desde`; null si no hay base para comparar. */
export function rendimiento(desde: number, hasta: number): number | null {
  if (desde <= 0) return null;
  return (hasta / desde) * 100;
}

// ---------------------------------------------------------------------------
// Inventario en proceso (saldos que pasan de un periodo al siguiente)
// ---------------------------------------------------------------------------

export const INVENTARIOS: Array<{ key: InventarioPlanta; label: string; entra: string; sale: string }> = [
  { key: 'por_picar', label: 'Por picar', entra: 'Camión', sale: 'Picado' },
  { key: 'por_aglutinar', label: 'Por aglutinar', entra: 'Picado', sale: 'Aglutinado − soplado' },
  { key: 'por_peletizar', label: 'Por peletizar', entra: 'Aglutinado (con soplado) + reproceso', sale: 'Peletizado + desperdicio' },
  { key: 'desperdicio', label: 'Desperdicio por reprocesar', entra: 'Desperdicio de peletizado', sale: 'Reproceso' },
  { key: 'por_extruir', label: 'Por extruir', entra: 'Peletizado', sale: 'Extrusión' }
];

export const TIPOS_AJUSTE: Array<{ key: TipoAjusteInventario; label: string; descripcion: string }> = [
  { key: 'merma_aglutinado', label: 'Merma en aglutinado', descripcion: 'Kilos perdidos al aglutinar. Se descuentan de "Por aglutinar".' },
  { key: 'merma_peletizado', label: 'Merma en peletizado', descripcion: 'Kilos perdidos al peletizar que no se recuperan. Se descuentan de "Por peletizar".' },
  { key: 'desperdicio', label: 'Desperdicio de peletizado (para reprocesar)', descripcion: 'Sale de "Por peletizar" y queda en "Desperdicio por reprocesar".' },
  { key: 'reproceso', label: 'Reproceso de desperdicio', descripcion: 'El desperdicio vuelve a entrar a "Por peletizar".' },
  { key: 'ajuste', label: 'Ajuste de inventario (cuadre)', descripcion: 'Suma o resta kilos a un inventario para cuadrarlo con lo que hay físicamente.' }
];

export function nombreTipoAjuste(tipo: TipoAjusteInventario) {
  return TIPOS_AJUSTE.find((item) => item.key === tipo)?.label ?? tipo;
}

export function nombreInventario(inventario: InventarioPlanta) {
  return INVENTARIOS.find((item) => item.key === inventario)?.label ?? inventario;
}

/** Tipos de ajuste que solo aplican a materiales que siguen a peletizado. */
export function tipoAjusteRequierePeletizado(tipo: TipoAjusteInventario, inventario: InventarioPlanta | null) {
  if (tipo === 'merma_peletizado' || tipo === 'desperdicio' || tipo === 'reproceso') return true;
  return tipo === 'ajuste' && (inventario === 'por_peletizar' || inventario === 'desperdicio' || inventario === 'por_extruir');
}

export interface SaldoInventario {
  /** Saldo al empezar el periodo (lo que quedó de periodos anteriores). */
  inicial: number;
  entradas: number;
  salidas: number;
  merma: number;
  /** Ajustes manuales de cuadre (con signo). */
  ajuste: number;
  final: number;
  /** El inventario todavía no empieza a contar (no hay datos de su etapa de entrada). */
  sinDatos: boolean;
}

export interface InventarioMaterial {
  material: string;
  continua: boolean;
  saldos: Record<InventarioPlanta, SaldoInventario>;
  /** Kilos aglutinados en el periodo de materiales que se venden como materia prima (Termo). */
  vendidoMateriaPrima: number;
  /** Soplado añadido en el aglutinado durante el periodo. */
  sopladoAnadido: number;
}

function saldoVacio(): SaldoInventario {
  return { inicial: 0, entradas: 0, salidas: 0, merma: 0, ajuste: 0, final: 0, sinDatos: false };
}

function saldosVacios(): Record<InventarioPlanta, SaldoInventario> {
  return { por_picar: saldoVacio(), por_aglutinar: saldoVacio(), por_peletizar: saldoVacio(), desperdicio: saldoVacio(), por_extruir: saldoVacio() };
}

/**
 * Calcula los inventarios en proceso por material.
 *
 * Reglas:
 * - Todo se acumula desde `fechaInicio` (fecha de inicio del control) hasta `hasta`.
 *   Lo anterior a `desde` forma el saldo inicial del periodo.
 * - Cada inventario empieza a contar desde la fecha de inicio o desde el primer registro
 *   de su etapa de ENTRADA, lo que sea más tarde. Así, lo que se picó antes de registrar
 *   el primer camión (material que ya estaba en bodega) no deja "Por picar" en negativo.
 * - Soplado: se añade en el aglutinado. "Por aglutinar" se descuenta con aglutinado − soplado
 *   (lo que realmente salió del picado); "Por peletizar" recibe el aglutinado completo.
 * - Materiales que no continúan a peletizado (Termo): su aglutinado sale como venta de
 *   materia prima; no tienen "Por peletizar", "Desperdicio" ni "Por extruir".
 */
/** Motivo con el que se registra el saldo inicial del control (ajuste que se muestra como "Inicio"). */
export const MOTIVO_SALDO_INICIAL = 'Saldo inicial del control';
export const esSaldoInicial = (ajuste: AjusteInventario) => ajuste.tipo === 'ajuste' && ajuste.motivo === MOTIVO_SALDO_INICIAL;

export function calcularInventario(params: {
  registros: RegistroDiario[];
  movimientos: MovimientoPlanta[];
  ajustes: AjusteInventario[];
  fechaInicio: string;
  desde: string;
  hasta: string;
  materialContinua: (codigo: string) => boolean;
}): Record<string, InventarioMaterial> {
  const { registros, movimientos, ajustes, fechaInicio, desde, hasta, materialContinua } = params;
  const enRango = (fecha: string) => fecha >= fechaInicio && fecha <= hasta;

  // Inicio de cada inventario: fecha de inicio o, para "Por picar" y "Por extruir",
  // el primer camión / peletizado registrado DE ESE MATERIAL, o un ajuste (saldo inicial)
  // hecho directamente a ese inventario, lo que ocurra primero.
  const primeraFecha = new Map<string, string>();
  const marcarInicio = (clave: string, fecha: string) => {
    if (fecha < fechaInicio || fecha > hasta) return;
    const actual = primeraFecha.get(clave);
    if (!actual || fecha < actual) primeraFecha.set(clave, fecha);
  };
  movimientos.forEach((item) => marcarInicio(`${item.etapa}|${item.material}`, item.fecha));
  ajustes.forEach((item) => {
    if (item.tipo !== 'ajuste') return;
    if (item.inventario === 'por_picar') marcarInicio(`recepcion|${item.material}`, item.fecha);
    if (item.inventario === 'por_extruir') marcarInicio(`peletizado|${item.material}`, item.fecha);
  });
  const inicioInventario = (inventario: InventarioPlanta, material: string): string | null => {
    if (inventario === 'por_picar') return primeraFecha.get(`recepcion|${material}`) ?? null;
    if (inventario === 'por_extruir') return primeraFecha.get(`peletizado|${material}`) ?? null;
    return fechaInicio;
  };

  const resultado: Record<string, InventarioMaterial> = {};
  const obtener = (material: string) => (resultado[material] ??= {
    material,
    continua: materialContinua(material),
    saldos: saldosVacios(),
    vendidoMateriaPrima: 0,
    sopladoAnadido: 0
  });

  /** Registra un movimiento en un inventario respetando su fecha de inicio. */
  const aplicar = (material: string, inventario: InventarioPlanta, fecha: string, campo: 'entradas' | 'salidas' | 'merma' | 'ajuste', kilos: number, comoInicio = false) => {
    const inicio = inicioInventario(inventario, material);
    if (inicio === null || fecha < inicio || !enRango(fecha)) return;
    const saldo = obtener(material).saldos[inventario];
    const signo = campo === 'entradas' || campo === 'ajuste' ? 1 : -1;
    if (fecha < desde || comoInicio) saldo.inicial += signo * kilos;
    else saldo[campo] += kilos;
  };

  registros.forEach((registro) => {
    if (!enRango(registro.fecha)) return;
    const peso = registro.peso_kg ?? 0;
    const etapas = etapasCicloDelProceso(registro.proceso);
    const material = registro.es_ajuste_soplado ? registro.material_referencia ?? registro.material : registro.material;

    if (registro.es_ajuste_soplado) {
      // Solo el soplado del aglutinador (el del lavador es el mismo descuento de nómina).
      if (!etapas.includes('aglutinado')) return;
      const soplado = Math.abs(peso);
      // El soplado no salió del picado: de "Por aglutinar" sale aglutinado − soplado.
      aplicar(material, 'por_aglutinar', registro.fecha, 'salidas', -soplado);
      if (registro.fecha >= desde) obtener(material).sopladoAnadido += soplado;
      return;
    }

    if (etapas.includes('picado')) {
      aplicar(material, 'por_picar', registro.fecha, 'salidas', peso);
      aplicar(material, 'por_aglutinar', registro.fecha, 'entradas', peso);
    }
    if (etapas.includes('aglutinado')) {
      aplicar(material, 'por_aglutinar', registro.fecha, 'salidas', peso);
      if (materialContinua(material)) aplicar(material, 'por_peletizar', registro.fecha, 'entradas', peso);
      else if (registro.fecha >= desde) obtener(material).vendidoMateriaPrima += peso;
    }
  });

  movimientos.forEach((movimiento) => {
    if (!enRango(movimiento.fecha)) return;
    const peso = Number(movimiento.peso_kg) || 0;
    if (movimiento.etapa === 'recepcion') aplicar(movimiento.material, 'por_picar', movimiento.fecha, 'entradas', peso);
    if (movimiento.etapa === 'peletizado') {
      aplicar(movimiento.material, 'por_peletizar', movimiento.fecha, 'salidas', peso);
      aplicar(movimiento.material, 'por_extruir', movimiento.fecha, 'entradas', peso);
    }
    if (movimiento.etapa === 'extrusion') aplicar(movimiento.material, 'por_extruir', movimiento.fecha, 'salidas', peso);
  });

  ajustes.forEach((ajuste) => {
    if (!enRango(ajuste.fecha)) return;
    const peso = Number(ajuste.peso_kg) || 0;
    switch (ajuste.tipo) {
      case 'merma_aglutinado': aplicar(ajuste.material, 'por_aglutinar', ajuste.fecha, 'merma', peso); break;
      case 'merma_peletizado': aplicar(ajuste.material, 'por_peletizar', ajuste.fecha, 'merma', peso); break;
      case 'desperdicio':
        aplicar(ajuste.material, 'por_peletizar', ajuste.fecha, 'salidas', peso);
        aplicar(ajuste.material, 'desperdicio', ajuste.fecha, 'entradas', peso);
        break;
      case 'reproceso':
        aplicar(ajuste.material, 'desperdicio', ajuste.fecha, 'salidas', peso);
        aplicar(ajuste.material, 'por_peletizar', ajuste.fecha, 'entradas', peso);
        break;
      case 'ajuste':
        // El saldo inicial se muestra siempre como "Inicio", también en la primera semana.
        if (ajuste.inventario) aplicar(ajuste.material, ajuste.inventario, ajuste.fecha, 'ajuste', peso, esSaldoInicial(ajuste));
        break;
    }
  });

  Object.values(resultado).forEach((fila) => {
    (Object.keys(fila.saldos) as InventarioPlanta[]).forEach((inventario) => {
      const saldo = fila.saldos[inventario];
      const inicio = inicioInventario(inventario, fila.material);
      saldo.sinDatos = inicio === null || inicio > hasta;
      saldo.final = saldo.inicial + saldo.entradas - saldo.salidas - saldo.merma + saldo.ajuste;
    });
  });

  return resultado;
}

/** Suma los saldos de varios materiales. */
export function sumarInventarios(filas: InventarioMaterial[]): InventarioMaterial {
  const total: InventarioMaterial = { material: 'TOTAL', continua: true, saldos: saldosVacios(), vendidoMateriaPrima: 0, sopladoAnadido: 0 };
  // El total solo queda "sin datos" si NINGÚN material tiene datos en ese inventario.
  const sinDatosPor = Object.fromEntries(INVENTARIOS.map((item) => [item.key, filas.length > 0])) as Record<InventarioPlanta, boolean>;
  filas.forEach((fila) => {
    (Object.keys(total.saldos) as InventarioPlanta[]).forEach((inventario) => {
      const destino = total.saldos[inventario];
      const origen = fila.saldos[inventario];
      destino.inicial += origen.inicial;
      destino.entradas += origen.entradas;
      destino.salidas += origen.salidas;
      destino.merma += origen.merma;
      destino.ajuste += origen.ajuste;
      destino.final += origen.final;
      sinDatosPor[inventario] &&= origen.sinDatos;
    });
    total.vendidoMateriaPrima += fila.vendidoMateriaPrima;
    total.sopladoAnadido += fila.sopladoAnadido;
  });
  (Object.keys(total.saldos) as InventarioPlanta[]).forEach((inventario) => { total.saldos[inventario].sinDatos = sinDatosPor[inventario]; });
  return total;
}
