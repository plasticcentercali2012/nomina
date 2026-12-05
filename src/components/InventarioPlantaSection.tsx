import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { AjusteInventario, CatalogoMaterial, InventarioPlanta, MovimientoPlanta, RegistroDiario, TipoAjusteInventario } from '../types';
import {
  INVENTARIOS,
  InventarioMaterial,
  SaldoInventario,
  TIPOS_AJUSTE,
  calcularInventario,
  materialContinuaPeletizado,
  nombreInventario,
  nombreTipoAjuste,
  sumarInventarios,
  tipoAjusteRequierePeletizado
} from '../lib/controlPlanta';
import { formatWeight, parseWeight } from '../lib/weight';
import { Icon } from './ui/Icon';

interface Props {
  /** Periodo de analítica. */
  rango: { inicio: string; fin: string };
  /** Materiales del catálogo sin el interno Soplado. */
  materiales: CatalogoMaterial[];
  nombresMaterial: Record<string, string>;
  esAdmin: boolean;
  usuarioId: string | null;
  /** Cambia cuando hay nuevos registros o movimientos, para recargar. */
  recargar: number;
  onMensaje: (tipo: 'success' | 'error', mensaje: string) => void;
}

const TAMANO_PAGINA = 1000;

/** Trae todas las filas paginando (Supabase devuelve máximo 1000 por consulta). */
async function traerTodo<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += TAMANO_PAGINA) {
    const { data, error } = await consulta(desde, desde + TAMANO_PAGINA - 1);
    if (error) throw new Error(error.message);
    const pagina = (data as T[]) ?? [];
    filas.push(...pagina);
    if (pagina.length < TAMANO_PAGINA) return filas;
  }
}

const INVENTARIOS_SOLO_CONTINUAN: InventarioPlanta[] = ['por_peletizar', 'desperdicio', 'por_extruir'];

export function InventarioPlantaSection({ rango, materiales, nombresMaterial, esAdmin, usuarioId, recargar, onMensaje }: Props) {
  const [disponible, setDisponible] = useState(true);
  const [fechaInicio, setFechaInicio] = useState('');
  const [fechaInicioEdit, setFechaInicioEdit] = useState('');
  const [registros, setRegistros] = useState<RegistroDiario[]>([]);
  const [movimientos, setMovimientos] = useState<MovimientoPlanta[]>([]);
  const [ajustes, setAjustes] = useState<AjusteInventario[]>([]);
  const [cargando, setCargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [versionLocal, setVersionLocal] = useState(0);
  const [mostrarAjustes, setMostrarAjustes] = useState(false);

  // Formulario de merma / desperdicio / ajuste
  const [formFecha, setFormFecha] = useState(rango.fin);
  const [formTipo, setFormTipo] = useState<TipoAjusteInventario>('merma_aglutinado');
  const [formInventario, setFormInventario] = useState<InventarioPlanta>('por_aglutinar');
  const [formSigno, setFormSigno] = useState<1 | -1>(-1);
  const [formMaterial, setFormMaterial] = useState('');
  const [formPeso, setFormPeso] = useState('');
  const [formMotivo, setFormMotivo] = useState('');

  useEffect(() => { setFormFecha(rango.fin); }, [rango.fin]);

  // Fecha de inicio del control
  useEffect(() => {
    let cancelado = false;
    supabase
      .from('configuracion_planta')
      .select('valor')
      .eq('clave', 'fecha_inicio_inventario')
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelado) return;
        if (error) {
          setDisponible(false);
          return;
        }
        const valor = (data as { valor: string } | null)?.valor ?? '';
        setDisponible(true);
        setFechaInicio(valor);
        setFechaInicioEdit(valor);
      });
    return () => { cancelado = true; };
  }, [versionLocal]);

  // Datos acumulados desde la fecha de inicio hasta el fin del periodo
  useEffect(() => {
    if (!disponible || !fechaInicio) return;
    let cancelado = false;
    if (fechaInicio > rango.fin) {
      setRegistros([]);
      setMovimientos([]);
      setAjustes([]);
      return;
    }
    setCargando(true);
    Promise.all([
      traerTodo<RegistroDiario>((desde, hasta) => supabase
        .from('registros_diarios')
        .select('id,empleado_id,fecha,proceso,material,peso_kg,es_ajuste_soplado,material_referencia')
        .gte('fecha', fechaInicio).lte('fecha', rango.fin)
        .order('id').range(desde, hasta)),
      traerTodo<MovimientoPlanta>((desde, hasta) => supabase
        .from('movimientos_planta')
        .select('*')
        .gte('fecha', fechaInicio).lte('fecha', rango.fin)
        .order('id').range(desde, hasta)),
      traerTodo<AjusteInventario>((desde, hasta) => supabase
        .from('ajustes_inventario')
        .select('*')
        .gte('fecha', fechaInicio).lte('fecha', rango.fin)
        .order('fecha').order('id').range(desde, hasta))
    ])
      .then(([registrosData, movimientosData, ajustesData]) => {
        if (cancelado) return;
        setRegistros(registrosData);
        setMovimientos(movimientosData);
        setAjustes(ajustesData);
      })
      .catch((error: Error) => {
        if (!cancelado) onMensaje('error', `No se pudo calcular el inventario: ${error.message}`);
      })
      .finally(() => { if (!cancelado) setCargando(false); });
    return () => { cancelado = true; };
    // onMensaje no se incluye: es una función del padre que cambia en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disponible, fechaInicio, rango.fin, recargar, versionLocal]);

  const continua = useMemo(
    () => (codigo: string) => materialContinuaPeletizado(materiales.find((item) => item.codigo === codigo)),
    [materiales]
  );

  const inventario = useMemo(() => {
    if (!fechaInicio) return {} as Record<string, InventarioMaterial>;
    return calcularInventario({
      registros,
      movimientos,
      ajustes,
      fechaInicio,
      desde: rango.inicio,
      hasta: rango.fin,
      materialContinua: continua
    });
  }, [ajustes, continua, fechaInicio, movimientos, rango.fin, rango.inicio, registros]);

  const filas = useMemo(() => {
    const orden = materiales.map((item) => item.codigo);
    return Object.values(inventario)
      .filter((fila) => Object.values(fila.saldos).some((saldo) => saldo.inicial || saldo.entradas || saldo.salidas || saldo.merma || saldo.ajuste) || fila.vendidoMateriaPrima || fila.sopladoAnadido)
      .sort((a, b) => {
        const ia = orden.indexOf(a.material);
        const ib = orden.indexOf(b.material);
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      });
  }, [inventario, materiales]);
  const total = useMemo(() => sumarInventarios(filas), [filas]);

  const ajustesPeriodo = useMemo(
    () => ajustes.filter((ajuste) => ajuste.fecha >= rango.inicio && ajuste.fecha <= rango.fin).sort((a, b) => b.fecha.localeCompare(a.fecha)),
    [ajustes, rango.fin, rango.inicio]
  );

  const materialesForm = useMemo(
    () => materiales.filter((item) => !tipoAjusteRequierePeletizado(formTipo, formTipo === 'ajuste' ? formInventario : null) || materialContinuaPeletizado(item)),
    [formInventario, formTipo, materiales]
  );
  useEffect(() => {
    if (!materialesForm.some((item) => item.codigo === formMaterial)) setFormMaterial(materialesForm[0]?.codigo ?? '');
  }, [formMaterial, materialesForm]);

  const nombre = (codigo: string) => nombresMaterial[codigo] ?? codigo;

  async function guardarFechaInicio() {
    if (!fechaInicioEdit) return;
    setGuardando(true);
    const { error } = await supabase
      .from('configuracion_planta')
      .upsert({ clave: 'fecha_inicio_inventario', valor: fechaInicioEdit, updated_at: new Date().toISOString() });
    setGuardando(false);
    if (error) {
      onMensaje('error', `No se pudo guardar la fecha de inicio: ${error.message}`);
      return;
    }
    onMensaje('success', `Los inventarios se acumulan desde ${fechaInicioEdit}.`);
    setVersionLocal((valor) => valor + 1);
  }

  async function registrarAjuste(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const kilos = parseWeight(formPeso);
    if (kilos === null || kilos <= 0) {
      onMensaje('error', 'Ingresa un peso mayor que cero y con máximo dos decimales.');
      return;
    }
    if (!formMaterial) {
      onMensaje('error', 'Selecciona un material.');
      return;
    }
    if (formTipo === 'ajuste' && !formMotivo.trim()) {
      onMensaje('error', 'Escribe el motivo del ajuste (por ejemplo, conteo físico).');
      return;
    }
    setGuardando(true);
    const { error } = await supabase.from('ajustes_inventario').insert({
      fecha: formFecha,
      tipo: formTipo,
      inventario: formTipo === 'ajuste' ? formInventario : null,
      material: formMaterial,
      peso_kg: formTipo === 'ajuste' ? formSigno * kilos : kilos,
      motivo: formMotivo.trim() || null,
      creado_por: usuarioId
    });
    setGuardando(false);
    if (error) {
      onMensaje('error', `No se pudo registrar: ${error.message}`);
      return;
    }
    setFormPeso('');
    setFormMotivo('');
    onMensaje('success', `${nombreTipoAjuste(formTipo)}: ${formatWeight(kilos)} kg de ${nombre(formMaterial)} registrados.`);
    setVersionLocal((valor) => valor + 1);
  }

  async function eliminarAjuste(ajuste: AjusteInventario) {
    if (!window.confirm(`¿Eliminar "${nombreTipoAjuste(ajuste.tipo)}" de ${formatWeight(Math.abs(Number(ajuste.peso_kg)))} kg? Esta acción no se puede deshacer.`)) return;
    setGuardando(true);
    const { error } = await supabase.from('ajustes_inventario').delete().eq('id', ajuste.id);
    setGuardando(false);
    if (error) {
      onMensaje('error', `No se pudo eliminar: ${error.message}`);
      return;
    }
    onMensaje('success', 'Registro eliminado.');
    setVersionLocal((valor) => valor + 1);
  }

  function exportarCsv() {
    const encabezado = ['Material', ...INVENTARIOS.flatMap((item) => [`${item.label} inicial`, `${item.label} entra`, `${item.label} sale`, `${item.label} merma`, `${item.label} ajuste`, `${item.label} final`]), 'Vendido materia prima', 'Soplado añadido'];
    const fila = (item: InventarioMaterial, etiqueta: string) => [
      etiqueta,
      ...INVENTARIOS.flatMap(({ key }) => {
        const saldo = item.saldos[key];
        return [saldo.inicial, saldo.entradas, saldo.salidas, saldo.merma, saldo.ajuste, saldo.final].map((valor) => valor.toFixed(2));
      }),
      item.vendidoMateriaPrima.toFixed(2),
      item.sopladoAnadido.toFixed(2)
    ];
    const contenido = [encabezado, ...filas.map((item) => fila(item, nombre(item.material))), fila(total, 'TOTAL')]
      .map((row) => row.map((celda) => `"${String(celda).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const url = URL.createObjectURL(new Blob([contenido], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `inventario_proceso_${rango.inicio}_${rango.fin}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function celdaSaldo(saldo: SaldoInventario, inventarioKey: InventarioPlanta, materialContinua: boolean) {
    if (!materialContinua && INVENTARIOS_SOLO_CONTINUAN.includes(inventarioKey)) {
      return <span className="text-xs text-slate-600">No aplica</span>;
    }
    if (saldo.sinDatos) {
      return <span className="text-xs text-slate-500">{inventarioKey === 'por_picar' ? 'Sin camiones aún' : 'Sin peletizado aún'}</span>;
    }
    const negativo = saldo.final < -0.004;
    return (
      <div className="leading-tight">
        <span className={`text-base font-bold ${negativo ? 'text-rose-300' : saldo.final > 0 ? 'text-white' : 'text-slate-500'}`}>{formatWeight(saldo.final)} kg</span>
        <span className="mt-1 block whitespace-nowrap text-[11px] text-slate-500">
          Inicio {formatWeight(saldo.inicial)} · +{formatWeight(saldo.entradas)} · −{formatWeight(saldo.salidas)}
        </span>
        {(saldo.merma !== 0 || saldo.ajuste !== 0) && (
          <span className="block whitespace-nowrap text-[11px] text-amber-300">
            {saldo.merma !== 0 && `Merma −${formatWeight(saldo.merma)}`}
            {saldo.merma !== 0 && saldo.ajuste !== 0 && ' · '}
            {saldo.ajuste !== 0 && `Ajuste ${saldo.ajuste > 0 ? '+' : ''}${formatWeight(saldo.ajuste)}`}
          </span>
        )}
        {negativo && <span className="block text-[11px] text-rose-300">Revisar: falta un registro anterior</span>}
      </div>
    );
  }

  if (!disponible) {
    return (
      <div className="card p-5 sm:p-6">
        <h3 className="text-xl font-semibold text-white">Inventario en proceso</h3>
        <p className="mt-2 text-sm text-amber-300">
          Aplica la migración <code className="rounded bg-slate-800 px-1">20261128140000_inventario_planta.sql</code> en Supabase para ver los inventarios entre etapas, la merma y el desperdicio.
        </p>
      </div>
    );
  }

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-800 p-5 sm:p-6 xl:flex-row xl:items-end">
        <div>
          <p className="eyebrow">Balance por material</p>
          <h3 className="mt-1 text-xl font-semibold text-white">Inventario en proceso</h3>
          <p className="mt-1 max-w-3xl text-sm text-slate-400">
            Lo que queda en cada punto del proceso al cierre del periodo. El saldo pasa al periodo siguiente como <strong className="text-slate-200">Inicio</strong>.
            Todo se acumula desde la fecha de inicio del control{fechaInicio ? ` (${fechaInicio})` : ''}.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {esAdmin && (
            <label className="space-y-1">
              <span className="block text-xs font-semibold text-slate-400">Inicio del control</span>
              <div className="flex gap-2">
                <input type="date" value={fechaInicioEdit} onChange={(event) => setFechaInicioEdit(event.target.value)} className="field w-auto py-2" />
                <button type="button" onClick={() => void guardarFechaInicio()} disabled={guardando || !fechaInicioEdit || fechaInicioEdit === fechaInicio} className="btn-secondary btn-sm">Guardar</button>
              </div>
              <span className="block max-w-64 text-xs text-slate-500">Solo para reiniciar el control. Para ver otra semana usa el periodo de Analítica.</span>
            </label>
          )}
          <button type="button" onClick={exportarCsv} disabled={!filas.length} className="btn-secondary">
            <Icon name="download" className="h-4 w-4" /> Exportar CSV
          </button>
        </div>
      </div>

      {cargando ? (
        <p className="p-6 text-center text-sm text-slate-500">Calculando inventario…</p>
      ) : fechaInicio > rango.fin ? (
        <div className="p-6 text-center text-sm text-slate-400">
          <p>El periodo seleccionado ({rango.inicio} a {rango.fin}) es anterior al inicio del control ({fechaInicio}).</p>
          <p className="mt-1 text-slate-500">Para ver el inventario, cambia la <strong className="text-slate-300">fecha de referencia del periodo</strong> de Analítica (arriba) a {fechaInicio} o después. No cambies el <em>Inicio del control</em>.</p>
        </div>
      ) : filas.length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-500">No hay movimientos desde el inicio del control.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1250px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="px-4 py-3">Material</th>
                {INVENTARIOS.map((item) => (
                  <th key={item.key} className="px-4 py-3" title={`Entra: ${item.entra}. Sale: ${item.sale}.`}>
                    {item.label}
                    <span className="block text-[11px] font-normal normal-case tracking-normal text-slate-500">+ {item.entra}</span>
                  </th>
                ))}
                <th className="px-4 py-3">Vendido materia prima<span className="block text-[11px] font-normal normal-case tracking-normal text-slate-500">Aglutinado del periodo</span></th>
                <th className="px-4 py-3">Soplado añadido<span className="block text-[11px] font-normal normal-case tracking-normal text-slate-500">En el aglutinado</span></th>
              </tr>
            </thead>
            <tbody>
              {filas.map((fila) => (
                <tr key={fila.material} className="border-t border-slate-800/70 align-top hover:bg-slate-950/50">
                  <td className="px-4 py-3 font-medium text-white">
                    {nombre(fila.material)}
                    {!fila.continua && <span className="block text-xs font-normal text-sky-300">Se vende como materia prima</span>}
                  </td>
                  {INVENTARIOS.map((item) => <td key={item.key} className="px-4 py-3">{celdaSaldo(fila.saldos[item.key], item.key, fila.continua)}</td>)}
                  <td className="px-4 py-3">{fila.continua ? <span className="text-xs text-slate-600">No aplica</span> : <span className="font-bold text-sky-300">{formatWeight(fila.vendidoMateriaPrima)} kg</span>}</td>
                  <td className="px-4 py-3 text-slate-300">{fila.sopladoAnadido ? `+${formatWeight(fila.sopladoAnadido)} kg` : '0'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-600 bg-slate-800/80 align-top">
                <td className="px-4 py-3 font-bold uppercase text-white">Total</td>
                {INVENTARIOS.map((item) => <td key={item.key} className="px-4 py-3">{celdaSaldo(total.saldos[item.key], item.key, true)}</td>)}
                <td className="px-4 py-3 font-bold text-sky-300">{formatWeight(total.vendidoMateriaPrima)} kg</td>
                <td className="px-4 py-3 font-bold text-slate-200">+{formatWeight(total.sopladoAnadido)} kg</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}

      <div className="space-y-2 border-t border-slate-800 bg-slate-950/30 p-5 text-xs leading-5 text-slate-400 sm:p-6">
        <p><strong className="text-slate-200">Cómo leerlo:</strong> Inicio (lo que quedó del periodo anterior) + lo que entró − lo que salió − merma ± ajustes = saldo final.</p>
        <p>
          <strong className="text-slate-200">Soplado:</strong> se añade en el aglutinado. De "Por aglutinar" sale el aglutinado menos el soplado (lo que vino del picado);
          a "Por peletizar" entra el aglutinado completo, porque el soplado sí son kilos que siguen al peletizado y la extrusión.
        </p>
        <p><strong className="text-slate-200">Por picar</strong> empieza a contar, para cada material, con su primer camión o su saldo inicial, y <strong className="text-slate-200">Por extruir</strong> con el primer peletizado. Lo procesado antes venía de material que ya estaba en bodega.</p>
        <p><strong className="text-rose-300">Saldo negativo:</strong> salió más de lo que entró. Falta un registro de la etapa anterior, o el material es de antes del inicio del control. Se corrige registrando el dato que falta o con un ajuste.</p>
      </div>

      <div className="border-t border-slate-800 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h4 className="text-lg font-semibold text-white">Merma, desperdicio y ajustes</h4>
            <p className="mt-1 text-sm text-slate-400">{ajustesPeriodo.length} registro(s) en el periodo.{esAdmin ? ' Solo el administrador puede registrarlos.' : ''}</p>
          </div>
          <button type="button" className="btn-secondary" aria-expanded={mostrarAjustes} onClick={() => setMostrarAjustes((valor) => !valor)}>
            <Icon name="chevronRight" className={`h-4 w-4 transition-transform ${mostrarAjustes ? 'rotate-90' : ''}`} />
            {mostrarAjustes ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>

        {mostrarAjustes && (
          <div className={`mt-5 grid gap-6 ${esAdmin ? 'xl:grid-cols-2' : ''}`}>
            {esAdmin && (
              <form onSubmit={registrarAjuste} className="grid content-start gap-4 sm:grid-cols-2">
                <label className="space-y-2 sm:col-span-2">
                  <span className="text-sm text-slate-300">Tipo</span>
                  <select value={formTipo} onChange={(event) => setFormTipo(event.target.value as TipoAjusteInventario)} className="field text-base">
                    {TIPOS_AJUSTE.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                  </select>
                  <span className="block text-xs text-slate-500">{TIPOS_AJUSTE.find((item) => item.key === formTipo)?.descripcion}</span>
                </label>
                {formTipo === 'ajuste' && (
                  <>
                    <label className="space-y-2">
                      <span className="text-sm text-slate-300">Inventario</span>
                      <select value={formInventario} onChange={(event) => setFormInventario(event.target.value as InventarioPlanta)} className="field text-base">
                        {INVENTARIOS.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
                      </select>
                    </label>
                    <label className="space-y-2">
                      <span className="text-sm text-slate-300">Operación</span>
                      <select value={formSigno} onChange={(event) => setFormSigno(Number(event.target.value) as 1 | -1)} className="field text-base">
                        <option value={1}>Sumar kilos (hay más de lo calculado)</option>
                        <option value={-1}>Restar kilos (hay menos de lo calculado)</option>
                      </select>
                    </label>
                  </>
                )}
                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Fecha</span>
                  <input type="date" value={formFecha} onChange={(event) => setFormFecha(event.target.value)} className="field text-base" required />
                </label>
                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Material</span>
                  <select value={formMaterial} onChange={(event) => setFormMaterial(event.target.value)} className="field text-base">
                    {materialesForm.map((item) => <option key={item.codigo} value={item.codigo}>{item.nombre}</option>)}
                  </select>
                </label>
                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Peso (kg)</span>
                  <input type="number" min="0.01" step="0.01" inputMode="decimal" value={formPeso} onChange={(event) => setFormPeso(event.target.value)} className="field text-lg font-semibold" required />
                </label>
                <label className="space-y-2">
                  <span className="text-sm text-slate-300">Motivo{formTipo === 'ajuste' ? '' : ' (opcional)'}</span>
                  <input type="text" maxLength={200} value={formMotivo} onChange={(event) => setFormMotivo(event.target.value)} className="field text-base" placeholder={formTipo === 'ajuste' ? 'Ej.: conteo físico' : 'Ej.: material contaminado'} />
                </label>
                <button type="submit" disabled={guardando || !formMaterial} className="btn-primary sm:col-span-2">
                  <Icon name="plus" className="h-4 w-4" /> {guardando ? 'Guardando…' : 'Registrar'}
                </button>
              </form>
            )}
            <div className="min-w-0">
              {ajustesPeriodo.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No hay merma, desperdicio ni ajustes en este periodo.</p>
              ) : (
                <div className="max-h-[420px] space-y-2 overflow-y-auto">
                  {ajustesPeriodo.map((ajuste) => (
                    <div key={ajuste.id} className="flex items-start justify-between gap-3 rounded-xl bg-slate-950/50 p-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-200">{nombreTipoAjuste(ajuste.tipo)}{ajuste.inventario ? ` · ${nombreInventario(ajuste.inventario)}` : ''}</p>
                        <p className="text-xs text-slate-500">{ajuste.fecha} · {nombre(ajuste.material)}{ajuste.motivo ? ` · ${ajuste.motivo}` : ''}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="whitespace-nowrap font-bold text-white">{ajuste.tipo === 'ajuste' && Number(ajuste.peso_kg) > 0 ? '+' : ajuste.tipo === 'reproceso' || ajuste.tipo === 'desperdicio' ? '→ ' : '−'}{formatWeight(Math.abs(Number(ajuste.peso_kg)))} kg</span>
                        {esAdmin && <button type="button" onClick={() => void eliminarAjuste(ajuste)} disabled={guardando} className="btn-danger btn-sm">Eliminar</button>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
