import { useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Link2, Trash2 } from 'lucide-react';
import { apiFetch } from '../api';
import {
  Diet,
  DishSummary,
  GroupOrder,
  PublicUser,
  RestaurantItem,
  formatRupees,
} from '../types';

interface GroupOrderViewProps {
  user: PublicUser | null;
  initialGroupCode?: string | null;
  onRequireAuth: () => void;
  onImportedToCart: () => void;
}

export function GroupOrderView({
  user,
  initialGroupCode,
  onRequireAuth,
  onImportedToCart,
}: GroupOrderViewProps) {
  const [groups, setGroups] = useState<GroupOrder[]>([]);
  const [activeGroup, setActiveGroup] = useState<GroupOrder | null>(null);
  const [title, setTitle] = useState('Team Lunch');
  const [joinCode, setJoinCode] = useState(initialGroupCode ?? '');
  const [copied, setCopied] = useState(false);

  // Friend add-item state
  const [memberName, setMemberName] = useState(user?.profile.name ?? '');
  const [memberDiet, setMemberDiet] = useState<Diet>(user?.profile.diet ?? 'veg');
  const [restaurants, setRestaurants] = useState<RestaurantItem[]>([]);
  const [selectedRestId, setSelectedRestId] = useState('');
  const [dishes, setDishes] = useState<DishSummary[]>([]);
  const [selectedDishId, setSelectedDishId] = useState('');
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      apiFetch<{ groups: GroupOrder[] }>('/api/groups')
        .then((res) => setGroups(res.groups ?? []))
        .catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    if (initialGroupCode) {
      void loadGroup(initialGroupCode);
    }
  }, [initialGroupCode]);

  useEffect(() => {
    const city = activeGroup?.city ?? user?.profile.city ?? 'Bengaluru';
    apiFetch<{ restaurants: RestaurantItem[] }>(`/api/restaurants?city=${city}&limit=20`)
      .then((res) => {
        const list = res.restaurants ?? [];
        setRestaurants(list);
        if (activeGroup?.restaurantId) {
          setSelectedRestId(activeGroup.restaurantId);
        } else if (list.length > 0 && !selectedRestId) {
          setSelectedRestId(list[0].id);
        }
      })
      .catch(() => {});
  }, [activeGroup?.city, activeGroup?.restaurantId, user?.profile.city]);

  useEffect(() => {
    if (!selectedRestId) return;
    apiFetch<{ dishes: DishSummary[] }>(`/api/restaurants/${selectedRestId}/menu`)
      .then((res) => {
        setDishes(res.dishes ?? []);
        if (res.dishes?.length) setSelectedDishId(res.dishes[0].id);
      })
      .catch(() => setDishes([]));
  }, [selectedRestId]);

  const loadGroup = async (code: string) => {
    setNotice(null);
    try {
      const res = await apiFetch<{ group: GroupOrder }>(`/api/groups/${code.trim()}`);
      setActiveGroup(res.group);
      setJoinCode(res.group.code);
      if (res.group.restaurantId) setSelectedRestId(res.group.restaurantId);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Group order not found.',
      });
    }
  };

  const handleCreateGroup = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    setNotice(null);
    try {
      const res = await apiFetch<{ group: GroupOrder }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({ title }),
      });
      setActiveGroup(res.group);
      setGroups((prev) => [res.group, ...prev]);
      setJoinCode(res.group.code);
      setNotice({ type: 'ok', text: `Created group ${res.group.code}. Share the link with friends.` });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create group.',
      });
    }
  };

  const handleAddFriendItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !selectedDishId) return;
    setNotice(null);
    try {
      const res = await apiFetch<{ group: GroupOrder }>(
        `/api/groups/${activeGroup.code}/items`,
        {
          method: 'POST',
          body: JSON.stringify({
            memberName: memberName || 'Friend',
            memberDiet,
            dishId: selectedDishId,
            quantity: qty,
            note,
          }),
        }
      );
      setActiveGroup(res.group);
      setNote('');
      setNotice({ type: 'ok', text: 'Dish added to the shared table.' });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not add dish.',
      });
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!activeGroup) return;
    try {
      const res = await apiFetch<{ group: GroupOrder }>(
        `/api/groups/${activeGroup.code}/items/${itemId}`,
        { method: 'DELETE' }
      );
      setActiveGroup(res.group);
    } catch {
      // ignore
    }
  };

  const handleImportToCart = async () => {
    if (!activeGroup) return;
    if (!user) {
      onRequireAuth();
      return;
    }
    setNotice(null);
    try {
      const res = await apiFetch<{
        added: number;
        skipped: Array<{ dishName: string; reason: string }>;
      }>(`/api/groups/${activeGroup.code}/import`, { method: 'POST' });
      onImportedToCart();
      const skipMsg =
        res.skipped.length > 0
          ? ` (${res.skipped.length} blocked by your diet/allergen guardrails: ${res.skipped
              .map((s) => s.dishName)
              .join(', ')})`
          : '';
      setNotice({
        type: 'ok',
        text: `Imported ${res.added} group item(s) into your cart${skipMsg}.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Import failed.',
      });
    }
  };

  const shareUrl = activeGroup
    ? `${window.location.origin}/?group=${activeGroup.code}`
    : '';

  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard blocked
    }
  };

  const groupTotal = (activeGroup?.items ?? []).reduce(
    (sum, i) => sum + i.price * i.quantity,
    0
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F1F1B]">
          Group orders
        </h1>
        <p className="mt-1 text-sm text-[#4B5C57]">
          Share one link so friends can add their dishes without signing in, then import everything through Twiggy&apos;s guardrails.
        </p>
      </div>

      {notice && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-sm ${
            notice.type === 'ok'
              ? 'border-[#C5DFD5] bg-[#E8F3EE] text-[#135D47]'
              : 'border-red-200 bg-red-50 text-[#9F1239]'
          }`}
        >
          {notice.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Create */}
        <form
          onSubmit={handleCreateGroup}
          className="rounded-2xl border border-[#D9E0DA] bg-white p-5 space-y-3"
        >
          <h2 className="font-display text-base font-bold text-[#0F1F1B]">
            Start a new group link
          </h2>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Friday Team Lunch"
            className="w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-[#135D47] py-2.5 text-sm font-semibold text-white hover:bg-[#0D4534]"
          >
            Create shareable group
          </button>
          {groups.length > 0 && (
            <div className="border-t border-[#E8ECE8] pt-3">
              <p className="text-xs text-[#6B7B75]">Your recent groups</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {groups.map((g) => (
                  <button
                    type="button"
                    key={g.code}
                    onClick={() => void loadGroup(g.code)}
                    className="rounded-md border border-[#D9E0DA] px-2.5 py-1 font-mono text-xs text-[#0F1F1B] hover:border-[#135D47]"
                  >
                    {g.code} · {g.title}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Join */}
        <div className="rounded-2xl border border-[#D9E0DA] bg-white p-5 space-y-3">
          <h2 className="font-display text-base font-bold text-[#0F1F1B]">
            Join with a group code
          </h2>
          <div className="flex gap-2">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="TWG-A1B2"
              className="flex-1 rounded-lg border border-[#D9E0DA] px-3 py-2 font-mono text-sm focus:border-[#135D47] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void loadGroup(joinCode)}
              className="rounded-lg bg-[#0F1F1B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1B312B]"
            >
              Open
            </button>
          </div>
          <p className="text-xs text-[#6B7B75]">
            The first friend&apos;s dish locks the group to one restaurant so everything arrives together.
          </p>
        </div>
      </div>

      {activeGroup && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="rounded-2xl border border-[#D9E0DA] bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D9E0DA] pb-4">
              <div>
                <p className="font-mono text-xs text-[#6B7B75]">
                  {activeGroup.code} · Hosted by {activeGroup.hostName} · {activeGroup.city}
                </p>
                <h2 className="mt-1 font-display text-xl font-bold text-[#0F1F1B]">
                  {activeGroup.title}
                </h2>
                {activeGroup.restaurantName && (
                  <p className="mt-0.5 text-xs text-[#4B5C57]">
                    Locked restaurant: {activeGroup.restaurantName}
                  </p>
                )}
              </div>
              <button
                onClick={() => void copyShareUrl()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E0DA] px-3.5 py-2 text-xs font-medium text-[#0F1F1B] hover:bg-[#E9EDE9]"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#135D47]" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Link copied' : 'Copy share link'}
              </button>
            </div>

            <div className="flex items-center gap-2 rounded-lg bg-[#F8FAF8] px-3 py-2 font-mono text-xs text-[#4B5C57]">
              <Link2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{shareUrl}</span>
            </div>

            {activeGroup.items.length === 0 ? (
              <p className="py-6 text-center text-sm text-[#6B7B75]">
                No dishes added yet. Use the form on the right to add the first item.
              </p>
            ) : (
              <ul className="divide-y divide-[#E8ECE8]">
                {activeGroup.items.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3">
                    <div>
                      <p className="text-sm font-medium text-[#0F1F1B]">
                        {item.quantity}× {item.dishName}
                      </p>
                      <p className="mt-0.5 text-xs text-[#6B7B75]">
                        {item.memberName} · {item.memberDiet}
                        {item.note ? ` · "${item.note}"` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm tabular-nums text-[#0F1F1B]">
                        {formatRupees(item.price * item.quantity)}
                      </span>
                      <button
                        onClick={() => void handleRemoveItem(item.id)}
                        className="text-[#86968F] hover:text-[#9F1239]"
                        aria-label={`Remove ${item.dishName}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {activeGroup.items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#D9E0DA] pt-4">
                <p className="text-sm text-[#4B5C57]">
                  Group subtotal:{' '}
                  <span className="font-mono text-base font-bold tabular-nums text-[#0F1F1B]">
                    {formatRupees(groupTotal)}
                  </span>
                </p>
                <button
                  onClick={() => void handleImportToCart()}
                  className="rounded-lg bg-[#135D47] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0D4534]"
                >
                  Load into my cart (guardrail checked)
                </button>
              </div>
            )}
          </div>

          {/* Add Dish Form */}
          <form
            onSubmit={handleAddFriendItem}
            className="rounded-2xl border border-[#D9E0DA] bg-white p-5 space-y-3"
          >
            <h3 className="font-display text-base font-bold text-[#0F1F1B]">
              Add your item
            </h3>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Your name</span>
              <input
                type="text"
                value={memberName}
                onChange={(e) => setMemberName(e.target.value)}
                placeholder="Rohan"
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm focus:border-[#135D47] focus:outline-none"
                required
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Diet</span>
              <select
                value={memberDiet}
                onChange={(e) => setMemberDiet(e.target.value as Diet)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm"
              >
                <option value="veg">Vegetarian</option>
                <option value="jain">Jain</option>
                <option value="eggetarian">Eggetarian</option>
                <option value="nonveg">Non-veg</option>
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Restaurant</span>
              <select
                value={selectedRestId}
                onChange={(e) => setSelectedRestId(e.target.value)}
                disabled={Boolean(activeGroup.restaurantId)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm disabled:bg-[#E9EDE9]"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.cuisine})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-medium text-[#4B5C57]">Dish</span>
              <select
                value={selectedDishId}
                onChange={(e) => setSelectedDishId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#D9E0DA] bg-white px-3 py-2 text-sm"
              >
                {dishes.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} · {formatRupees(d.price)}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-xs font-medium text-[#4B5C57]">Qty</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 font-mono text-sm tabular-nums"
                />
              </label>
              <label className="col-span-2 block">
                <span className="text-xs font-medium text-[#4B5C57]">Note</span>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Less spicy"
                  className="mt-1 w-full rounded-lg border border-[#D9E0DA] px-3 py-2 text-sm"
                />
              </label>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-[#0F1F1B] py-2.5 text-sm font-semibold text-white hover:bg-[#1B312B]"
            >
              Add to group table
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
