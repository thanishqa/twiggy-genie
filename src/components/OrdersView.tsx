import { OrderRecord } from '../types';
import { OrderTrackerCard } from './OrderTrackerCard';

interface OrdersViewProps {
  orders: OrderRecord[];
  isAuthenticated: boolean;
  onRequireAuth: () => void;
  onCancel: (orderId: string) => void;
  onAdvance: (orderId: string) => void;
  onReorder: (order: OrderRecord) => void;
  onStartOrdering: () => void;
}

export function OrdersView({
  orders,
  isAuthenticated,
  onRequireAuth,
  onCancel,
  onAdvance,
  onReorder,
  onStartOrdering,
}: OrdersViewProps) {
  if (!isAuthenticated) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#D9E0DA] bg-white p-10 text-center">
        <h1 className="font-display text-2xl font-bold text-[#0F1F1B]">Your orders</h1>
        <p className="mt-2 text-sm text-[#4B5C57]">
          Sign in to track live deliveries, view history, and reorder your favourites.
        </p>
        <button
          onClick={onRequireAuth}
          className="mt-5 rounded-lg bg-[#135D47] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0D4534]"
        >
          Sign in
        </button>
      </div>
    );
  }

  const active = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  );
  const past = orders.filter(
    (o) => o.status === 'DELIVERED' || o.status === 'CANCELLED'
  );

  return (
    <div className="mx-auto max-w-4xl space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1F1B]">
            Orders & live tracking
          </h1>
          <p className="mt-1 text-sm text-[#4B5C57]">
            Real-time lifecycle updates stream automatically from PLACED to DELIVERED.
          </p>
        </div>
        <button
          onClick={onStartOrdering}
          className="rounded-lg border border-[#D9E0DA] bg-white px-4 py-2 text-sm font-medium text-[#0F1F1B] hover:bg-[#E9EDE9]"
        >
          Order with Genie
        </button>
      </div>

      {orders.length === 0 ? (
        <div className="rounded-2xl border border-[#D9E0DA] bg-white p-10 text-center">
          <p className="text-sm font-semibold text-[#0F1F1B]">No orders yet</p>
          <p className="mt-1 text-xs text-[#6B7B75]">
            Ask Genie for a meal or browse restaurants in Explore to place your first order.
          </p>
          <button
            onClick={onStartOrdering}
            className="mt-4 rounded-lg bg-[#135D47] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D4534]"
          >
            Start an order
          </button>
        </div>
      ) : (
        <>
          {active.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-[#0F1F1B]">
                Active orders ({active.length})
              </h2>
              {active.map((order) => (
                <OrderTrackerCard
                  key={order.id}
                  order={order}
                  onCancel={onCancel}
                  onAdvance={onAdvance}
                />
              ))}
            </section>
          )}

          {past.length > 0 && (
            <section className="space-y-4">
              <h2 className="text-sm font-semibold text-[#0F1F1B]">
                Past orders ({past.length})
              </h2>
              {past.map((order) => (
                <OrderTrackerCard
                  key={order.id}
                  order={order}
                  onReorder={onReorder}
                />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}
