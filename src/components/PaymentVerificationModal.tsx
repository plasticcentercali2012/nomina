import { useEffect, useMemo, useState } from 'react';
import { Empleado } from '../types';
import { Icon } from './ui/Icon';

export type MetodoPago = 'efectivo' | 'transferencia' | 'mixto';

export interface TrazaPago {
  metodo: MetodoPago;
  totalPagar: number;
  efectivo: number;
  transferencia: number;
  referencia: string;
  denominaciones: Record<number, number>;
  pagadoAt: string;
}

export const DENOMINACIONES_COP = [
  { valor: 100000, tipo: 'billete' as const, label: '$ 100.000' },
  { valor: 50000, tipo: 'billete' as const, label: '$ 50.000' },
  { valor: 20000, tipo: 'billete' as const, label: '$ 20.000' },
  { valor: 10000, tipo: 'billete' as const, label: '$ 10.000' },
  { valor: 5000, tipo: 'billete' as const, label: '$ 5.000' },
  { valor: 2000, tipo: 'billete' as const, label: '$ 2.000' },
  { valor: 1000, tipo: 'billete' as const, label: '$ 1.000' },
  { valor: 500, tipo: 'moneda' as const, label: '$ 500' },
  { valor: 200, tipo: 'moneda' as const, label: '$ 200' },
  { valor: 100, tipo: 'moneda' as const, label: '$ 100' },
  { valor: 50, tipo: 'moneda' as const, label: '$ 50' },
];

const STORAGE_KEY = 'nomina_trazas_pago_v1';
const CAJA_STORAGE_KEY = 'nomina_caja_inicial_v1';

export function loadCajaInicial(): Record<string, Record<number, number>> {
  try {
    const raw = window.localStorage.getItem(CAJA_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Record<number, number>>) : {};
  } catch {
    return {};
  }
}

export function saveCajaInicial(
  semanaInicio: string,
  denominaciones: Record<number, number>
): Record<string, Record<number, number>> {
  const current = loadCajaInicial();
  const next = { ...current, [semanaInicio]: denominaciones };
  try {
    window.localStorage.setItem(CAJA_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors.
  }
  return next;
}

export function loadTrazasPago(): Record<string, TrazaPago> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, TrazaPago>) : {};
  } catch {
    return {};
  }
}

export function saveTrazaPago(semanaInicio: string, empleadoId: string, traza: TrazaPago): Record<string, TrazaPago> {
  const current = loadTrazasPago();
  const next = { ...current, [`${semanaInicio}:${empleadoId}`]: traza };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors; state still keeps the trace for the session.
  }
  return next;
}

function formatCop(value: number) {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  }).format(value);
}

function formatCurrencyInput(value: string) {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('es-CO');
}

function parseCurrencyInput(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

interface PaymentVerificationModalProps {
  open: boolean;
  empleado: Empleado | null;
  semanaLabel: string;
  totalPagar: number;
  sinTarifa: string[];
  trazaExistente?: TrazaPago;
  printing: boolean;
  onClose: () => void;
  onConfirmAndPrint: (traza: TrazaPago) => Promise<void>;
}

export function PaymentVerificationModal({
  open,
  empleado,
  semanaLabel,
  totalPagar,
  sinTarifa,
  trazaExistente,
  printing,
  onClose,
  onConfirmAndPrint,
}: PaymentVerificationModalProps) {
  const [metodo, setMetodo] = useState<MetodoPago>('efectivo');
  const [denominaciones, setDenominaciones] = useState<Record<number, number>>({});
  const [transferenciaText, setTransferenciaText] = useState('');
  const [referencia, setReferencia] = useState('');

  const montoObjetivo = Math.max(0, Math.round(totalPagar));

  useEffect(() => {
    if (!open || !empleado) return;
    if (trazaExistente) {
      setMetodo(trazaExistente.metodo);
      setDenominaciones(trazaExistente.denominaciones ?? {});
      setTransferenciaText(trazaExistente.transferencia > 0 ? trazaExistente.transferencia.toLocaleString('es-CO') : '');
      setReferencia(trazaExistente.referencia ?? '');
    } else {
      setMetodo('efectivo');
      setDenominaciones({});
      setTransferenciaText('');
      setReferencia('');
    }
  }, [open, empleado, trazaExistente]);

  const totalEfectivo = useMemo(() => {
    if (metodo === 'transferencia') return 0;
    return DENOMINACIONES_COP.reduce((sum, item) => sum + item.valor * (denominaciones[item.valor] ?? 0), 0);
  }, [denominaciones, metodo]);

  const totalTransferencia = useMemo(() => {
    if (metodo === 'efectivo') return 0;
    if (metodo === 'transferencia') return montoObjetivo;
    return parseCurrencyInput(transferenciaText);
  }, [metodo, montoObjetivo, transferenciaText]);

  const totalIngresado = totalEfectivo + totalTransferencia;
  const falta = montoObjetivo - totalIngresado;
  const sobra = totalIngresado - montoObjetivo;
  const toleranciaRedondeo = metodo !== 'transferencia' && montoObjetivo % 50 !== 0 ? 49 : 0;
  const puedeImprimir =
    montoObjetivo === 0 ||
    falta <= 0 ||
    (toleranciaRedondeo > 0 && falta <= toleranciaRedondeo && totalIngresado > 0);
  const exacto = falta === 0 || (toleranciaRedondeo > 0 && Math.abs(falta) <= toleranciaRedondeo && totalIngresado > 0);

  if (!open || !empleado) return null;

  function updateDenominacion(valor: number, cantidad: number) {
    const clean = Math.max(0, Math.floor(Number.isFinite(cantidad) ? cantidad : 0));
    setDenominaciones((current) => {
      const next = { ...current };
      if (clean > 0) next[valor] = clean;
      else delete next[valor];
      return next;
    });
  }

  function handleLimpiar() {
    setDenominaciones({});
    if (metodo === 'mixto') setTransferenciaText('');
  }

  async function handleConfirm() {
    if (!puedeImprimir || printing) return;
    const traza: TrazaPago = {
      metodo,
      totalPagar: montoObjetivo,
      efectivo: totalEfectivo,
      transferencia: totalTransferencia,
      referencia: referencia.trim(),
      denominaciones: metodo === 'transferencia' ? {} : denominaciones,
      pagadoAt: new Date().toISOString(),
    };
    await onConfirmAndPrint(traza);
  }

  const billetes = DENOMINACIONES_COP.filter((item) => item.tipo === 'billete');
  const monedas = DENOMINACIONES_COP.filter((item) => item.tipo === 'moneda');

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-slate-950/80 p-4"
      onMouseDown={() => !printing && onClose()}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-modal-title"
        className="my-auto w-full max-w-2xl rounded-3xl border border-slate-700 bg-slate-900 p-5 shadow-2xl sm:p-6"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">Verificación de pago</p>
            <h2 id="payment-modal-title" className="mt-1 text-xl font-bold text-white">
              {empleado.nombre}
            </h2>
            <p className="text-xs text-slate-400">Semana {semanaLabel}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={printing}
            className="rounded-xl border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:text-white"
          >
            Cerrar
          </button>
        </div>

        {sinTarifa.length > 0 && (
          <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <strong>Falta configurar tarifas:</strong> {sinTarifa.join(', ')} saldrían en $ 0.
          </div>
        )}

        {/* Resumen principal: Total a pagar, Ingresado y Falta */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-700 bg-slate-950/80 p-3.5">
            <p className="text-xs text-slate-400">Total a pagar</p>
            <p className="mt-1 text-xl font-bold text-white">{formatCop(montoObjetivo)}</p>
          </div>
          <div className="rounded-2xl border border-slate-700 bg-slate-950/80 p-3.5">
            <p className="text-xs text-slate-400">Ingresado</p>
            <p className="mt-1 text-xl font-bold text-sky-300">{formatCop(totalIngresado)}</p>
          </div>
          <div
            className={`rounded-2xl border p-3.5 ${
              exacto
                ? 'border-emerald-500/40 bg-emerald-500/10'
                : sobra > 0
                  ? 'border-sky-500/40 bg-sky-500/10'
                  : 'border-amber-500/40 bg-amber-500/10'
            }`}
          >
            <p className="text-xs text-slate-300">
              {exacto ? 'Estado' : sobra > 0 ? 'Se pasa (cambio)' : 'Falta'}
            </p>
            <p
              className={`mt-1 text-xl font-bold ${
                exacto ? 'text-emerald-300' : sobra > 0 ? 'text-sky-300' : 'text-amber-300'
              }`}
            >
              {exacto
                ? falta === 0
                  ? '$ 0 ✓ Exacto'
                  : `✓ Cuadrado (${falta > 0 ? `-${formatCop(falta)}` : `+${formatCop(Math.abs(falta))}`})`
                : sobra > 0
                  ? `+${formatCop(sobra)} ✓`
                  : formatCop(falta)}
            </p>
          </div>
        </div>

        {/* Selector de forma de pago */}
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">Forma de pago</p>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'efectivo', label: 'Efectivo' },
                { id: 'transferencia', label: 'Transferencia' },
                { id: 'mixto', label: 'Mixto' },
              ] as const
            ).map((opcion) => (
              <button
                key={opcion.id}
                type="button"
                onClick={() => setMetodo(opcion.id)}
                className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                  metodo === opcion.id
                    ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                    : 'border-slate-700 bg-slate-800/70 text-slate-300 hover:border-slate-500 hover:text-white'
                }`}
              >
                {opcion.label}
              </button>
            ))}
          </div>
        </div>

        {/* Datos de transferencia */}
        {(metodo === 'transferencia' || metodo === 'mixto') && (
          <div className="mt-4 grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-950/60 p-4 sm:grid-cols-2">
            {metodo === 'mixto' ? (
              <label className="block">
                <span className="text-xs font-medium text-slate-300">Valor en transferencia</span>
                <div className="relative mt-1">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">$</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={transferenciaText}
                    onChange={(event) => setTransferenciaText(formatCurrencyInput(event.target.value))}
                    placeholder="0"
                    className="field pl-7"
                  />
                </div>
              </label>
            ) : (
              <div>
                <span className="text-xs font-medium text-slate-300">Valor a transferir</span>
                <p className="mt-2 text-lg font-bold text-emerald-300">{formatCop(montoObjetivo)}</p>
              </div>
            )}
            <label className="block">
              <span className="text-xs font-medium text-slate-300">Referencia / Banco / Cuenta (traza)</span>
              <input
                type="text"
                maxLength={80}
                value={referencia}
                onChange={(event) => setReferencia(event.target.value)}
                placeholder="Ej: Nequi, Bancolombia, Ref #1234"
                className="field mt-1"
              />
            </label>
          </div>
        )}

        {/* Conteo de denominación colombiana */}
        {(metodo === 'efectivo' || metodo === 'mixto') && (
          <div className="mt-4 space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                Billetes y monedas (COP)
              </p>
              <button
                type="button"
                onClick={handleLimpiar}
                className="text-xs font-semibold text-slate-400 underline-offset-2 hover:text-white hover:underline"
              >
                Limpiar conteo
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                <p className="text-xs font-semibold text-slate-300">Billetes</p>
                {billetes.map((item) => {
                  const qty = denominaciones[item.valor] ?? 0;
                  const subtotal = item.valor * qty;
                  return (
                    <div key={item.valor} className="flex items-center justify-between gap-2 text-sm">
                      <span className="w-24 font-medium text-slate-200">{item.label}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateDenominacion(item.valor, qty - 1)}
                          className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                          aria-label={`Restar ${item.label}`}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={qty === 0 ? '' : qty}
                          placeholder="0"
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => updateDenominacion(item.valor, Number(event.target.value))}
                          className="h-7 w-14 rounded-lg border border-slate-700 bg-slate-900 px-1.5 text-center text-sm text-white"
                        />
                        <button
                          type="button"
                          onClick={() => updateDenominacion(item.valor, qty + 1)}
                          className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                          aria-label={`Sumar ${item.label}`}
                        >
                          +
                        </button>
                      </div>
                      <span className={`w-24 text-right text-xs font-semibold ${subtotal > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {formatCop(subtotal)}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-800 bg-slate-950/60 p-3">
                <p className="text-xs font-semibold text-slate-300">Monedas</p>
                {monedas.map((item) => {
                  const qty = denominaciones[item.valor] ?? 0;
                  const subtotal = item.valor * qty;
                  return (
                    <div key={item.valor} className="flex items-center justify-between gap-2 text-sm">
                      <span className="w-24 font-medium text-slate-200">{item.label}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => updateDenominacion(item.valor, qty - 1)}
                          className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                          aria-label={`Restar ${item.label}`}
                        >
                          -
                        </button>
                        <input
                          type="number"
                          min={0}
                          value={qty === 0 ? '' : qty}
                          placeholder="0"
                          onFocus={(event) => event.target.select()}
                          onChange={(event) => updateDenominacion(item.valor, Number(event.target.value))}
                          className="h-7 w-14 rounded-lg border border-slate-700 bg-slate-900 px-1.5 text-center text-sm text-white"
                        />
                        <button
                          type="button"
                          onClick={() => updateDenominacion(item.valor, qty + 1)}
                          className="h-7 w-7 rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700"
                          aria-label={`Sumar ${item.label}`}
                        >
                          +
                        </button>
                      </div>
                      <span className={`w-24 text-right text-xs font-semibold ${subtotal > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                        {formatCop(subtotal)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Pie del modal */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
          <button
            type="button"
            className="btn-secondary"
            onClick={onClose}
            disabled={printing}
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={!puedeImprimir || printing}
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Icon name="printer" className="h-4 w-4" />
            {printing ? 'Imprimiendo...' : 'Confirmar pago e imprimir'}
          </button>
        </div>
      </section>
    </div>
  );
}
