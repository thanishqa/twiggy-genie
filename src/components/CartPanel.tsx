import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { CartViewData, OrderPreview, formatRupees } from '../types';

interface CartPanelProps {
  cart: CartViewData | null;
  budget: number;
  pendingPreview: OrderPreview | null;
  busy?: boolean;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onClear: () => void;
  onPreview: () => void;
  onConfirmOrder: (confirmationId: string, highValueConfirmed: boolean) => void;
}

export function CartPanel({
  cart,
  budget,
  pendingPreview,
  busy,
  onUpdateQty,
  onClear,
  onPreview,
  onConfirmOrder,
}: CartPanelProps) {
  const items = cart?.items ?? [];
  const totals = cart?.totals;
  const restaurant = cart?.restaurant;

  return (
    <aside className="flex flex-col rounded-2xl border border-[#D9E0DA] bg-white">
      <div className="flex items-center justify-between border-b border-[#D9E0DA] px-5 py-4">
        <div className="flex items-center gap-2">
          <ShoppingBag className="h-4 w-4 text-[#4B5C57]" />
          <h2 className="font-display text-base font-bold text-[#0F1F1B]">Your Cart</h2>
        </div>
        {items.length > 0 && (
          <button
            onClick={onClear}
            disabled={busy}
            className="text-xs font-medium text-[#6B7B75] transition-colors hover:text-[#9F1239]"
          >
            Clear
          </button>
        )}
      </div>

      {items.length === 0 || !totals ? (
        <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#0F1F1B]">Your bag is empty</p>
          <p className="mt-1.5 text-xs leading-relaxed text-[#6B7B75]">
            Ask Genie for a meal or add dishes from Explore. Every item is checked against your diet and allergens.
          </p>
        </div>
      ) : (
        <div className="flex flex-col">
          {restaurant && (
            <div className="border-b border-[#D9E0DA] bg-[#F8FAF8] px-5 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold text-[#0F1F1B]">
                  {restaurant.name}
                </span>
                <span className="font-mono text-xs tabular-nums text-[#4B5C57] whitespace-nowrap shrink-0">
                  {totals.etaMinutes} min
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#6B7B75]">
                {restaurant.cuisine} · {restaurant.city} ·{' '}
                <span className={restaurant.is_open ? 'text-[#135D47]' : 'text-[#9F1239]'}>
                  {restaurant.is_open ? 'Open now' : 'Closed'}
                </span>
              </p>
            </div>
          )}

          <ul className="divide-y divide-[#E8ECE8] px-5">
            {items.map((item) => (
              <li key={item.dishId} className="py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#0F1F1B]">{item.name}</p>
                    <p className="mt-0.5 text-xs text-[#6B7B75]">
                      <span
                        className={
                          item.veg_type === 'veg' ? 'text-[#135D47]' : 'text-[#9F1239]'
                        }
                      >
                        {item.jain_friendly
                          ? 'Jain'
                          : item.veg_type === 'veg'
                          ? 'Veg'
                          : item.veg_type === 'egg'
                          ? 'Egg'
                          : 'Non-veg'}
                      </span>
                      {' · '}
                      Spice {item.spice_level}/5
                    </p>
                  </div>
                  <span className="font-mono text-sm font-medium tabular-nums text-[#0F1F1B]">
                    {formatRupees(item.price * item.quantity)}
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between">
                  <div className="inline-flex items-center rounded-lg border border-[#D9E0DA]">
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                      disabled={busy}
                      className="p-1.5 text-[#4B5C57] hover:text-[#0F1F1B]"
                      aria-label={`Decrease quantity of ${item.name}`}
                    >
                      {item.quantity === 1 ? (
                        <Trash2 className="h-3.5 w-3.5 text-[#9F1239]" />
                      ) : (
                        <Minus className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums text-[#0F1F1B]">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                      disabled={busy}
                      className="p-1.5 text-[#4B5C57] hover:text-[#0F1F1B]"
                      aria-label={`Increase quantity of ${item.name}`}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#6B7B75]">
                    {formatRupees(item.price)} each
                  </span>
                </div>
              </li>
            ))}
          </ul>

          <div className="space-y-2 border-t border-[#D9E0DA] px-5 py-4 text-sm">
            <div className="flex justify-between text-[#4B5C57]">
              <span>Subtotal</span>
              <span className="font-mono tabular-nums">{formatRupees(totals.subtotal)}</span>
            </div>
            <div className="flex justify-between text-[#4B5C57]">
              <span>Delivery fee</span>
              <span className="font-mono tabular-nums">
                {totals.deliveryFee === 0 ? 'Free' : formatRupees(totals.deliveryFee)}
              </span>
            </div>
            <div className="flex justify-between text-[#4B5C57]">
              <span>GST (5%)</span>
              <span className="font-mono tabular-nums">{formatRupees(totals.tax)}</span>
            </div>
            <div className="flex justify-between border-t border-[#E8ECE8] pt-2 font-semibold text-[#0F1F1B]">
              <span>Total</span>
              <span className="font-mono text-base tabular-nums">
                {formatRupees(totals.total)}
              </span>
            </div>

            {totals.freeDeliveryDelta > 0 ? (
              <p className="text-xs text-[#6B7B75]">
                Add {formatRupees(totals.freeDeliveryDelta)} more for free delivery.
              </p>
            ) : (
              <p className="text-xs text-[#135D47]">Free delivery unlocked.</p>
            )}

            {totals.total > budget && (
              <p className="text-xs text-[#9A6B16]">
                Above your default budget of {formatRupees(budget)}.
              </p>
            )}

            {totals.requiresHighValueConfirm && (
              <div className="rounded-lg border border-[#E7D8B4] bg-[#F7F1E3] px-3 py-2 text-xs text-[#78510D]">
                High-value order above ₹2,000. Explicit confirmation is required before placing.
              </div>
            )}
          </div>

          <div className="border-t border-[#D9E0DA] p-4">
            {pendingPreview && !pendingPreview.used ? (
              <div className="space-y-2">
                <p className="font-mono text-[11px] text-[#4B5C57]">
                  Confirmation ID: {pendingPreview.confirmationId}
                </p>
                <button
                  onClick={() =>
                    onConfirmOrder(
                      pendingPreview.confirmationId,
                      pendingPreview.requiresHighValueConfirm
                    )
                  }
                  disabled={busy}
                  className="w-full rounded-lg bg-[#135D47] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0D4534] disabled:opacity-60"
                >
                  {pendingPreview.requiresHighValueConfirm
                    ? `Re-confirm ${formatRupees(pendingPreview.totals.total)} & Place Order`
                    : `Confirm & Place Order · ${formatRupees(pendingPreview.totals.total)}`}
                </button>
              </div>
            ) : (
              <button
                onClick={onPreview}
                disabled={busy || (restaurant ? !restaurant.is_open : false)}
                className="w-full rounded-lg bg-[#0F1F1B] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1B312B] disabled:opacity-50"
              >
                Preview Order
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
