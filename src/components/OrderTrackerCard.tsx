import { Check, ChevronRight } from 'lucide-react';
import { OrderRecord, OrderStatus, formatRupees } from '../types';

const STAGES: Array<{ key: OrderStatus; label: string }> = [
  { key: 'PLACED', label: 'Placed' },
  { key: 'ACCEPTED', label: 'Accepted' },
  { key: 'PREPARING', label: 'Preparing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On the way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

interface OrderTrackerCardProps {
  order: OrderRecord;
  compact?: boolean;
  onCancel?: (orderId: string) => void;
  onAdvance?: (orderId: string) => void;
  onReorder?: (order: OrderRecord) => void;
}

export function OrderTrackerCard({
  order,
  compact,
  onCancel,
  onAdvance,
  onReorder,
}: OrderTrackerCardProps) {
  const isCancelled = order.status === 'CANCELLED';
  const currentIdx = STAGES.findIndex((s) => s.key === order.status);
  const canCancel = ['PLACED', 'ACCEPTED'].includes(order.status);
  const canAdvance = !isCancelled && order.status !== 'DELIVERED';
  const latestNote = order.history[order.history.length - 1]?.note ?? '';

  return (
    <div className="rounded-2xl border border-[#D9E0DA] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#6B7B75]">
            <span className="font-mono font-medium text-[#0F1F1B]">{order.id}</span>
            <span aria-hidden="true">·</span>
            <span>{order.restaurantName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatRupees(order.totals.total)}</span>
          </div>
          <p className="mt-1 text-sm font-semibold text-[#0F1F1B]">
            {isCancelled
              ? 'Order cancelled'
              : order.status === 'DELIVERED'
              ? 'Delivered'
              : latestNote || `Status: ${order.status}`}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canAdvance && onAdvance && (
            <button
              onClick={() => onAdvance(order.id)}
              className="inline-flex items-center gap-1 rounded-lg border border-[#D9E0DA] px-3 py-1.5 text-xs font-medium text-[#0F1F1B] transition-colors hover:bg-[#E9EDE9] whitespace-nowrap shrink-0"
            >
              Advance status
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          )}
          {canCancel && onCancel && (
            <button
              onClick={() => onCancel(order.id)}
              className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-[#9F1239] transition-colors hover:bg-red-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          )}
          {onReorder && (order.status === 'DELIVERED' || isCancelled) && (
            <button
              onClick={() => onReorder(order)}
              className="rounded-lg bg-[#0F1F1B] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1B312B] whitespace-nowrap shrink-0"
            >
              Reorder
            </button>
          )}
        </div>
      </div>

      {!isCancelled && (
        <div className="mt-5">
          <div className="grid grid-cols-5 gap-2">
            {STAGES.map((stage, idx) => {
              const done = idx < currentIdx || order.status === 'DELIVERED';
              const active = idx === currentIdx && order.status !== 'DELIVERED';
              return (
                <div key={stage.key} className="flex flex-col">
                  <div
                    className={`h-1.5 w-full rounded-full transition-colors ${
                      done
                        ? 'bg-[#135D47]'
                        : active
                        ? 'bg-[#9A6B16]'
                        : 'bg-[#D9E0DA]'
                    }`}
                  />
                  <div className="mt-2 flex items-center gap-1 text-[11px] font-medium">
                    {done && <Check className="h-3 w-3 text-[#135D47] shrink-0" />}
                    <span
                      className={`truncate ${
                        done
                          ? 'text-[#135D47]'
                          : active
                          ? 'text-[#9A6B16] font-semibold'
                          : 'text-[#6B7B75]'
                      }`}
                    >
                      {stage.label}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!compact && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8ECE8] pt-3 text-xs text-[#4B5C57]">
          <span className="truncate">
            {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
          </span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            ETA {order.totals.etaMinutes} min · {order.paymentMethod}
          </span>
        </div>
      )}
    </div>
  );
}
