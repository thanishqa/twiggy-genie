import { useCallback, useEffect, useState } from 'react';
import { apiFetch, connectUserEventsStream, setAuthToken } from './api';
import { AuthModal } from './components/AuthModal';
import { ExploreView } from './components/ExploreView';
import { GenieView } from './components/GenieView';
import { GroupOrderView } from './components/GroupOrderView';
import { LoginPage } from './components/LoginPage';
import { McpEvalView } from './components/McpEvalView';
import { OrdersView } from './components/OrdersView';
import {
  CartViewData,
  ChatMessage,
  OrderPreview,
  OrderRecord,
  PublicUser,
  SuggestionsData,
} from './types';

type Tab = 'genie' | 'explore' | 'orders' | 'group' | 'mcp';

export default function App() {
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== 'undefined' && window.location.search.includes('group=')) {
      return 'group';
    }
    return 'genie';
  });
  const [initialGroupCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    return params.get('group');
  });

  const [user, setUser] = useState<PublicUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [cart, setCart] = useState<CartViewData | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [suggestions, setSuggestions] = useState<SuggestionsData | null>(null);
  const [pendingPreview, setPendingPreview] = useState<OrderPreview | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cartBusy, setCartBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshUserState = useCallback(async (authenticatedUser: PublicUser | null) => {
    if (!authenticatedUser) {
      setCart(null);
      setOrders([]);
      setSuggestions(null);
      return;
    }
    try {
      const [cartRes, ordersRes, sugRes] = await Promise.all([
        apiFetch<CartViewData>('/api/cart'),
        apiFetch<{ orders: OrderRecord[] }>('/api/orders'),
        apiFetch<SuggestionsData>('/api/suggestions'),
      ]);
      setCart(cartRes);
      setOrders(ordersRes.orders ?? []);
      setSuggestions(sugRes);
    } catch {
      // Transient fetch error
    }
  }, []);

  // Start signed out on the Login page so users explicitly sign in, sign up, or choose the demo profile.

  // Live SSE subscription for real-time order lifecycle & cart updates (G3)
  useEffect(() => {
    if (!user) return;
    const disconnect = connectUserEventsStream(({ event, data }) => {
      if (event === 'cart_update') {
        const d = data as {
          cart?: CartViewData['items'];
          totals?: CartViewData['totals'];
          restaurant?: CartViewData['restaurant'];
        };
        if (d && Array.isArray((data as { cart?: { items?: CartViewData['items'] } }).cart?.items)) {
          const wrapped = data as {
            cart: { items: CartViewData['items'] };
            totals: CartViewData['totals'];
            restaurant: CartViewData['restaurant'];
          };
          setCart({
            items: wrapped.cart.items,
            totals: wrapped.totals,
            restaurant: wrapped.restaurant,
          });
        } else if (d?.totals) {
          void apiFetch<CartViewData>('/api/cart').then(setCart).catch(() => {});
        }
      } else if (event === 'order_update') {
        const updatedOrder = data as OrderRecord;
        if (!updatedOrder?.id) return;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updatedOrder.id);
          return exists
            ? prev.map((o) => (o.id === updatedOrder.id ? updatedOrder : o))
            : [updatedOrder, ...prev];
        });
        // Push live status updates directly into the Genie chat thread as well!
        setMessages((prev) =>
          prev.map((m) =>
            m.order && m.order.id === updatedOrder.id
              ? { ...m, order: updatedOrder }
              : m
          )
        );
      }
    });
    return disconnect;
  }, [user]);

  const handleAuthenticated = (token: string, nextUser: PublicUser) => {
    setAuthToken(token);
    setUser(nextUser);
    setPendingPreview(null);
    setMessages([]);
    void refreshUserState(nextUser);
    showToast('ok', `Signed in as ${nextUser.profile.name}`);
  };

  const handleProfileUpdated = (nextUser: PublicUser) => {
    setUser(nextUser);
    void refreshUserState(nextUser);
    showToast('ok', 'Dietary profile and guardrails updated');
  };

  const handleLogout = () => {
    void apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setPendingPreview(null);
    setMessages([]);
  };

  const handleAddDish = async (dishId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      throw new Error('Sign in first to add items to your cart.');
    }
    setCartBusy(true);
    try {
      await apiFetch('/api/cart/items', {
        method: 'POST',
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      setPendingPreview(null);
      await refreshUserState(user);
      showToast('ok', 'Added to your cart');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blocked by safety guardrail.';
      showToast('err', msg);
      throw err;
    } finally {
      setCartBusy(false);
    }
  };

  const handleUpdateCartQty = async (dishId: string, quantity: number) => {
    if (!user) return;
    setCartBusy(true);
    try {
      await apiFetch(`/api/cart/items/${dishId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity }),
      });
      setPendingPreview(null);
      await refreshUserState(user);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    if (!user) return;
    setCartBusy(true);
    try {
      await apiFetch('/api/cart', { method: 'DELETE' });
      setPendingPreview(null);
      await refreshUserState(user);
    } finally {
      setCartBusy(false);
    }
  };

  const handlePreviewOrder = async () => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    setCartBusy(true);
    try {
      const res = await apiFetch<{
        confirmation_id: string;
        restaurant_id: string;
        restaurant_name: string;
        items: CartViewData['items'];
        totals: CartViewData['totals'];
        delivery_address: string;
        payment_method: string;
        requires_high_value_confirm: boolean;
        expires_at: string;
      }>('/api/orders/preview', { method: 'POST', body: JSON.stringify({}) });

      const preview: OrderPreview = {
        confirmationId: res.confirmation_id,
        restaurantId: res.restaurant_id,
        restaurantName: res.restaurant_name,
        items: res.items,
        totals: res.totals,
        deliveryAddress: res.delivery_address,
        paymentMethod: res.payment_method,
        instructions: '',
        requiresHighValueConfirm: res.requires_high_value_confirm,
        expiresAt: res.expires_at,
        used: false,
      };
      setPendingPreview(preview);
      showToast('ok', `Preview ready (${preview.confirmationId}). Confirm to place.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Cannot preview order.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleConfirmOrder = async (
    confirmationId: string,
    highValueConfirmed: boolean
  ) => {
    if (!user) return;
    setCartBusy(true);
    try {
      const res = await apiFetch<{ order_id: string }>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: confirmationId,
          high_value_confirmed: highValueConfirmed,
        }),
      });
      setPendingPreview(null);
      await refreshUserState(user);
      const orderDetail = await apiFetch<{ order: OrderRecord }>(
        `/api/orders/${res.order_id}`
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `ord_${Date.now()}`,
          role: 'assistant',
          text: `Order ${orderDetail.order.id} placed with ${orderDetail.order.restaurantName}. Live tracking updates will appear right here.`,
          timestamp: new Date().toISOString(),
          order: orderDetail.order,
        },
      ]);
      showToast('ok', `Order ${res.order_id} placed!`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Order failed.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleCancelOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'User cancelled' }),
      });
      if (user) await refreshUserState(user);
      showToast('ok', `Order ${orderId} cancelled.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Cannot cancel order.');
    }
  };

  const handleAdvanceOrder = async (orderId: string) => {
    try {
      await apiFetch(`/api/orders/${orderId}/advance`, { method: 'POST' });
      if (user) await refreshUserState(user);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not advance order.');
    }
  };

  const handleReorder = async (order: OrderRecord) => {
    if (!user) return;
    setCartBusy(true);
    try {
      await apiFetch('/api/cart', { method: 'DELETE' });
      for (const item of order.items) {
        await apiFetch('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ dish_id: item.dishId, quantity: item.quantity }),
        });
      }
      await refreshUserState(user);
      setTab('genie');
      showToast('ok', `Loaded items from ${order.restaurantName} into your cart.`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Reorder blocked.');
    } finally {
      setCartBusy(false);
    }
  };

  const navItems: Array<{ id: Tab; label: string }> = [
    { id: 'genie', label: 'Genie' },
    { id: 'explore', label: 'Explore' },
    { id: 'orders', label: 'Orders' },
    { id: 'group', label: 'Group' },
    { id: 'mcp', label: 'MCP & Evals' },
  ];

  const firstName = user?.profile.name.split(' ')[0] ?? 'Sign in';

  if (!user) {
    return (
      <>
        <LoginPage onAuthenticated={handleAuthenticated} />
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-[#D9E0DA] bg-white px-4 py-3 text-sm font-medium shadow-lg transition-opacity">
            <span className={toast.type === 'ok' ? 'text-[#135D47]' : 'text-[#9F1239]'}>
              {toast.text}
            </span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F1F3F1] text-[#0F1F1B]">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 border-b border-[#D9E0DA] bg-[#F1F3F1]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-6">
          <a
            href="#genie"
            onClick={(e) => {
              e.preventDefault();
              setTab('genie');
            }}
            className="font-display text-xl font-semibold tracking-tight text-[#0F1F1B] whitespace-nowrap shrink-0"
          >
            Twiggy Genie
          </a>

          <nav className="flex items-center gap-7 overflow-x-auto no-scrollbar text-sm font-medium">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`border-b-2 py-5 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#135D47] text-[#0F1F1B] font-semibold'
                      : 'border-transparent text-[#4B5C57] hover:text-[#0F1F1B]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            onClick={() => setAuthModalOpen(true)}
            className="rounded-lg bg-[#135D47] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0D4534] whitespace-nowrap shrink-0"
          >
            {user ? firstName : 'Sign in'}
          </button>
        </div>
      </header>

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-xl border border-[#D9E0DA] bg-white px-4 py-3 text-sm font-medium shadow-lg transition-opacity">
          <span className={toast.type === 'ok' ? 'text-[#135D47]' : 'text-[#9F1239]'}>
            {toast.text}
          </span>
        </div>
      )}

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:py-8">
        {tab === 'genie' && (
          <GenieView
            user={user}
            cart={cart}
            suggestions={suggestions}
            messages={messages}
            setMessages={setMessages}
            pendingPreview={pendingPreview}
            setPendingPreview={setPendingPreview}
            cartBusy={cartBusy}
            onRequireAuth={() => setAuthModalOpen(true)}
            onProfileUpdated={handleProfileUpdated}
            onUpdateCartQty={handleUpdateCartQty}
            onClearCart={handleClearCart}
            onPreviewOrder={handlePreviewOrder}
            onConfirmOrder={handleConfirmOrder}
            onQuickAddDish={(dishId) => void handleAddDish(dishId).catch(() => {})}
            onCancelOrder={handleCancelOrder}
            onAdvanceOrder={handleAdvanceOrder}
            onRefreshCartAndOrders={() => void refreshUserState(user)}
          />
        )}

        {tab === 'explore' && (
          <ExploreView
            user={user}
            cart={cart}
            pendingPreview={pendingPreview}
            cartBusy={cartBusy}
            onAddDish={handleAddDish}
            onUpdateCartQty={handleUpdateCartQty}
            onClearCart={handleClearCart}
            onPreviewOrder={handlePreviewOrder}
            onConfirmOrder={handleConfirmOrder}
          />
        )}

        {tab === 'orders' && (
          <OrdersView
            orders={orders}
            isAuthenticated={Boolean(user)}
            onRequireAuth={() => setAuthModalOpen(true)}
            onCancel={handleCancelOrder}
            onAdvance={handleAdvanceOrder}
            onReorder={handleReorder}
            onStartOrdering={() => setTab('genie')}
          />
        )}

        {tab === 'group' && (
          <GroupOrderView
            user={user}
            initialGroupCode={initialGroupCode}
            onRequireAuth={() => setAuthModalOpen(true)}
            onImportedToCart={() => {
              void refreshUserState(user);
              setTab('genie');
            }}
          />
        )}

        {tab === 'mcp' && <McpEvalView />}
      </main>

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={user}
        onAuthenticated={handleAuthenticated}
        onProfileUpdated={handleProfileUpdated}
        onLogout={handleLogout}
      />
    </div>
  );
}
