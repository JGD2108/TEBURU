"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Bell, Users, ShoppingBag, Receipt, Search, ArrowRight, UserCircle2, Star, Minus, Plus, X, Dices } from 'lucide-react';
import styles from './menu.module.css';
import DemoBar from '@/components/DemoBar';
import { demoMenu, demoOrders, isLocalDemo } from '@/lib/demo';
import { customerDishFromCatalog, formatCustomerPrice, type CustomerDish } from '@/lib/customer-menu';
import SessionPin from './SessionPin';
import GuestRecoveryDetails from './GuestRecoveryDetails';

type CartItem = {
  cart_id: string; 
  menu_item_id: string;
  name: string;
  price: number;
  qty: number;
  notes: string;
};

export default function TableMenu() {
  const params = useParams();
  const tableId = params.table_id as string;
  return <VisitMenu key={tableId} table_id={tableId} />;
}

function VisitMenu({ table_id }: { table_id: string }) {
  const router = useRouter();
  
  const [activeCategory, setActiveCategory] = useState('Recomendados');
  const [activeTab, setActiveTab] = useState('menu');
  
  const [dbItems, setDbItems] = useState<CustomerDish[]>([]);
  const [dbCategories, setDbCategories] = useState<string[]>(['Recomendados']);
  const [loadingDb, setLoadingDb] = useState(true);
  
  const [customerName, setCustomerName] = useState('Invitado');

  const [myCart, setMyCart] = useState<CartItem[]>([]);
  const [tableOrders, setTableOrders] = useState<any[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [visitUnavailable, setVisitUnavailable] = useState(false);
  const pinnedVisit = useRef<string | null>(null);
  const guestAttempts = useRef(new Map<string, string>());
  
  const [toastMessage, setToastMessage] = useState('');
  const [customizationItem, setCustomizationItem] = useState<any | null>(null);
  const [excludedIngredients, setExcludedIngredients] = useState<string[]>([]);
  const [isConfirmModalOpen, setIsConfirmModalOpen] = useState(false);
  
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchActive, setIsSearchActive] = useState(false);
  
  const [showMinigame, setShowMinigame] = useState(false);
  const [minigameWinner, setMinigameWinner] = useState('');
  const [bill, setBill] = useState<{ guests: { id: string; name: string; own_total: number }[]; total: number } | null>(null);
  const [roulette, setRoulette] = useState<{ winner_name: string; total: number; participants: { id: string; name: string }[] } | null>(null);
  const [rouletteParticipantIds, setRouletteParticipantIds] = useState<string[]>([]);
  const [rouletteConfirming, setRouletteConfirming] = useState(false);
  const [rouletteReview, setRouletteReview] = useState(false);
  const [rouletteError, setRouletteError] = useState('');
  const [splitMode, setSplitMode] = useState<'own_items' | 'equal' | 'custom'>('own_items');
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});
  const [splitMessage, setSplitMessage] = useState('');
  const [splitRequest, setSplitRequest] = useState<{ status: string; total: number } | null>(null);
  const [attentionMessage, setAttentionMessage] = useState('');
  const [attentionCooldownUntil, setAttentionCooldownUntil] = useState(0);
  const [attentionNow, setAttentionNow] = useState(0);
  const [isCallingWaiter, setIsCallingWaiter] = useState(false);
  const [selectedDish, setSelectedDish] = useState<CustomerDish | null>(null);
  const detailCloseRef = useRef<HTMLButtonElement>(null);

  const loadTableOrders = useCallback(async (visit: string) => {
    const response = await fetch('/api/table/orders?session_id=' + encodeURIComponent(visit));
    if (response.status === 401 || response.status === 409) {
      setVisitUnavailable(true);
      return;
    }
    if (!response.ok) return;
    const payload = await response.json();
    setTableOrders(payload.data);
  }, []);

  const loadBill = useCallback(async (visit: string) => {
    const query = '?session_id=' + encodeURIComponent(visit);
    const [response, splitResponse, rouletteResponse] = await Promise.all([
      fetch('/api/table/bill' + query),
      fetch('/api/table/bill-splits' + query),
      fetch('/api/table/payer-roulette' + query),
    ]);
    if ([response, splitResponse, rouletteResponse].some(({ status }) => status === 401 || status === 409)) {
      setVisitUnavailable(true);
      return;
    }
    if (response.ok) setBill((await response.json()).data);
    if (splitResponse.ok) setSplitRequest((await splitResponse.json()).data);
    if (rouletteResponse.ok) setRoulette((await rouletteResponse.json()).data);
  }, []);

  const submitGuestOperation = async (path: string, input: object) => {
    if (!sessionId) throw new Error('Vuelve a ingresar a la mesa.');
    const body = { session_id: sessionId, ...input };
    const key = JSON.stringify([path, body]);
    const operationId = guestAttempts.current.get(key) ?? crypto.randomUUID();
    guestAttempts.current.set(key, operationId);
    const response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, operation_id: operationId }),
    });
    const payload = await response.json();
    if (response.status < 500 && guestAttempts.current.get(key) === operationId) {
      guestAttempts.current.delete(key);
    }
    return { response, payload };
  };

  const requestSplit = async () => {
    if (isLocalDemo()) {
      setSplitRequest({ status: 'acknowledged', total: bill?.total ?? 0 });
      setSplitMessage('Solicitud demo enviada al mesero.');
      return;
    }
    const participants = splitMode === 'custom'
      ? bill?.guests.map((guest) => ({ guestId: guest.id, amount: Number(customAmounts[guest.id] ?? 0) }))
      : undefined;
    try {
      const { response, payload } = await submitGuestOperation('/api/table/bill-splits', { mode: splitMode, participants });
      setSplitMessage(response.ok ? 'Solicitud enviada al mesero. El desglose ya está listo.' : payload.error || 'No se pudo solicitar la cuenta.');
    } catch {
      setSplitMessage('No se pudo confirmar la solicitud. Inténtalo de nuevo.');
    }
  };

  const callWaiter = async () => {
    if (isCallingWaiter || attentionCooldownUntil > Date.now()) return;
    setIsCallingWaiter(true);
    try {
      if (isLocalDemo()) {
        setAttentionMessage('Tu mesero demo recibió el llamado.');
      } else {
        const response = await fetch('/api/table/attention', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ table_id }),
        });
        if (response.status === 401) {
          router.replace(`/t/${table_id}`);
          return;
        }
        if (!response.ok) {
          setAttentionMessage('No se pudo llamar al mesero. Inténtalo de nuevo.');
          return;
        }
        setAttentionMessage('Llamado enviado. Tu mesero ya fue avisado.');
      }
      const expiresAt = Date.now() + 60_000;
      window.sessionStorage.setItem(`teburu-attention-${table_id}`, String(expiresAt));
      setAttentionCooldownUntil(expiresAt);
      setAttentionNow(Date.now());
    } finally {
      setIsCallingWaiter(false);
    }
  };

  useEffect(() => {
    const saved = Number(window.sessionStorage.getItem(`teburu-attention-${table_id}`));
    if (Number.isFinite(saved) && saved > Date.now()) {
      setAttentionCooldownUntil(saved);
      setAttentionNow(Date.now());
    }
  }, [table_id]);

  useEffect(() => {
    if (attentionCooldownUntil <= Date.now()) return;
    const timer = window.setInterval(() => setAttentionNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [attentionCooldownUntil]);

  useEffect(() => {
    if (!selectedDish) return;
    detailCloseRef.current?.focus();
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelectedDish(null); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [selectedDish]);

  useEffect(() => {
    async function loadMenu() {
      if (isLocalDemo()) {
        setDbItems(demoMenu.map((item) => ({ id: item.id, name: item.name, description: item.desc ?? null, price: item.price, category: item.cat, imageUrl: item.image ?? null, ingredients: item.id === 'arepa' ? ['cebolla', 'queso'] : [], isFeatured: item.id === 'arepa' })));
        setDbCategories(['Recomendados', 'Principales', 'Postres']);
        setCustomerName('Valentina');
        setTableOrders(demoOrders);
        setBill({ guests: [{ id: 'me', name: 'Valentina', own_total: 0 }, { id: 'lucia', name: 'Lucía', own_total: 8.5 }, { id: 'mateo', name: 'Mateo', own_total: 18 }], total: 26.5 });
        setLoadingDb(false); return;
      }
      const sessionQuery = new URLSearchParams({ table_id });
      if (pinnedVisit.current) sessionQuery.set('session_id', pinnedVisit.current);
      const sessionResponse = await fetch('/api/table/session?' + sessionQuery);
      if (!sessionResponse.ok) {
        if (pinnedVisit.current) setVisitUnavailable(true);
        else router.replace(`/t/${table_id}`);
        return;
      }
      const session = await sessionResponse.json();
      if (pinnedVisit.current && pinnedVisit.current !== session.session_id) {
        setVisitUnavailable(true);
        return;
      }
      pinnedVisit.current = session.session_id;
      setCustomerName(session.name);
      const catalogResponse = await fetch(`/api/public/catalog?table_id=${encodeURIComponent(table_id)}`);
      const catalog = await catalogResponse.json();
      const catsData = catalogResponse.ok ? catalog.categories : [];
      if (catsData) setDbCategories(catsData.map((c: { name: string }) => c.name));

      const itemsData = catalogResponse.ok ? catalog.items : [];
        
      if (itemsData) {
        const formattedItems = itemsData.map(customerDishFromCatalog);
        setDbItems(formattedItems);
      }
      setLoadingDb(false);
      
      setSessionId(session.session_id);
      await Promise.all([loadTableOrders(session.session_id), loadBill(session.session_id)]);
    }
    void loadMenu();
  }, [loadBill, loadTableOrders, router, table_id]);

  useEffect(() => {
    if (!sessionId || visitUnavailable) return;
    const interval = window.setInterval(() => {
      void Promise.allSettled([loadTableOrders(sessionId), loadBill(sessionId)]);
    }, 5000);
    return () => window.clearInterval(interval);
  }, [loadBill, loadTableOrders, sessionId, visitUnavailable]);

  const handleAddClick = (item: CustomerDish) => {
    if (item.ingredients && item.ingredients.length > 0) {
      setCustomizationItem(item);
      setExcludedIngredients([]);
    } else {
      addToCart(item, '');
    }
  };

  const toggleIngredient = (ingredient: string) => {
    setExcludedIngredients(prev => 
      prev.includes(ingredient) ? prev.filter(i => i !== ingredient) : [...prev, ingredient]
    );
  };

  const confirmCustomization = () => {
    if (!customizationItem) return;
    const notes = excludedIngredients.length > 0 ? `Sin ${excludedIngredients.join(', Sin ')}` : '';
    addToCart(customizationItem, notes);
    setCustomizationItem(null);
  };

  const addToCart = (item: CustomerDish, notes: string) => {
    setMyCart(prev => {
      const existing = prev.find(i => i.menu_item_id === item.id && i.notes === notes);
      if (existing) {
        return prev.map(i => i.cart_id === existing.cart_id ? { ...i, qty: i.qty + 1 } : i);
      }
      return [...prev, { cart_id: Date.now().toString(), menu_item_id: item.id, name: item.name, price: item.price, qty: 1, notes }];
    });
    setToastMessage(`¡${item.name} agregado!`);
    setTimeout(() => setToastMessage(''), 2000);
  };

  const updateQty = (cart_id: string, delta: number) => {
    setMyCart(prev => prev.map(item => {
      if (item.cart_id === cart_id) return { ...item, qty: item.qty + delta };
      return item;
    }).filter(item => item.qty > 0));
  };

  const confirmSendOrder = async () => {
    if (isLocalDemo()) {
      setTableOrders((orders) => [...orders, ...myCart.map((item) => ({ user: customerName, is_own: true, item: item.name, qty: item.qty, price: item.price, item_status: 'pending', notes: item.notes }))]);
      setMyCart([]); setIsConfirmModalOpen(false); setToastMessage('¡Pedido demo enviado a cocina!'); setTimeout(() => setToastMessage(''), 2500); return;
    }
    try {
      if (!sessionId) throw new Error('Vuelve a ingresar a la mesa.');
      const items = myCart.map(({ menu_item_id, qty, notes }) => ({ menu_item_id, qty, notes }));
      const { response, payload } = await submitGuestOperation('/api/order/create', { items });
      if (response.ok) {
        setMyCart([]);
        setIsConfirmModalOpen(false);
        setToastMessage("¡Pedido enviado a cocina!");
        void loadTableOrders(sessionId).catch(() => undefined);
        setTimeout(() => setToastMessage(''), 2500);
      } else {
        alert(payload.error || "Error al enviar el pedido.");
      }
    } catch {
      alert("Error de conexión.");
    }
  };

  const openRoulette = () => {
    if (myCart.length) { setRouletteError('Envía o elimina los artículos de tu carrito antes de jugar.'); return; }
    setRouletteError(''); setRouletteReview(false); setRouletteParticipantIds(bill?.guests.map((guest) => guest.id) ?? []); setShowMinigame(true);
  };
  const spinRoulette = async () => {
    if (!rouletteParticipantIds.length) { setRouletteError('Selecciona al menos un participante.'); return; }
    setRouletteConfirming(true); setRouletteError('');
    try {
      const { response, payload } = await submitGuestOperation('/api/table/payer-roulette', { participant_ids: rouletteParticipantIds });
      if (!response.ok) throw new Error(payload.error || 'No se pudo girar la ruleta.');
      setRoulette(payload.data); setMinigameWinner(payload.data.winner_name);
    } catch (error) { setRouletteError(error instanceof Error ? error.message : 'No se pudo girar la ruleta.'); }
    finally { setRouletteConfirming(false); }
  };

  const cartItemsCount = myCart.reduce((sum, item) => sum + item.qty, 0);
  const attentionCooldownSeconds = Math.max(0, Math.ceil((attentionCooldownUntil - attentionNow) / 1_000));

  const renderMenuTab = () => {
    if (loadingDb) return <div className="screen-centered">Cargando menú delicioso...</div>;

    const filteredItems = searchQuery.trim() !== ''
      ? dbItems.filter(item => 
          item.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
          (item.description && item.description.toLowerCase().includes(searchQuery.toLowerCase()))
        )
      : (activeCategory === 'Recomendados' 
          ? dbItems.filter(item => item.isFeatured)
          : dbItems.filter(item => item.category === activeCategory || activeCategory === 'Todos'));

    return (
      <>
        {searchQuery.trim() === '' && (
          <div className={styles.categories}>
            {dbCategories.map(cat => (
              <button key={cat} className={`${styles.categoryBtn} ${activeCategory === cat ? styles.active : ''}`} onClick={() => setActiveCategory(cat)}>
                {cat}
              </button>
            ))}
          </div>
        )}
        
        <div className={styles.itemsGrid}>
          {filteredItems.map((item) => (
            <article key={item.id} className={styles.itemCard}>
              <button className={styles.itemDetailTrigger} onClick={() => setSelectedDish(item)} aria-label={`Ver detalles de ${item.name}`}>
                <div className={styles.itemImageContainer}>
                  {item.imageUrl ? <img src={item.imageUrl} alt="" className={styles.itemImage} /> : <div className={styles.itemImageFallback}>Sin imagen</div>}
                </div>
                <div className={styles.itemInfo}>
                  {item.isFeatured && <span className={styles.featuredTag}><Star size={13} fill="currentColor" /> Recomendado</span>}
                  <h3 className={styles.itemName}>{item.name}</h3>
                  {item.description && <p className={styles.itemDesc}>{item.description}</p>}
                </div>
              </button>
              <div className={styles.itemFooter}>
                <p className={styles.itemPrice}>{formatCustomerPrice(item.price)}</p>
                <button className={styles.addButtonLarge} onClick={() => handleAddClick(item)}>Agregar</button>
              </div>
            </article>
          ))}
        </div>
      </>
    );
  };

  const renderCartTab = () => {
    const myTotal = myCart.reduce((sum, item) => sum + (item.price * item.qty), 0);
    const tableTotal = myTotal + tableOrders.reduce((sum, order) => sum + (order.price * order.qty), 0);

    return (
      <div className={`${styles.cartContainer} animate-fade-up`}>
        <h2 className={styles.sectionTitle}>Mi Pedido Actual</h2>
        {myCart.length === 0 ? (
          <div className={styles.emptyCart}>
            <ShoppingBag size={48} color="var(--text-muted)" />
            <p>Aún no has agregado nada.</p>
            <button className="btn-secondary" onClick={() => setActiveTab('menu')} style={{marginTop: '12px'}}>Ver el menú</button>
          </div>
        ) : (
          <>
            <div className={styles.cartList}>
              {myCart.map((item) => (
                <div key={item.cart_id} className={styles.cartItemRow}>
                  <div className={styles.cartItemDetailsInteractive}>
                    <div className={styles.qtyControls}>
                      <button onClick={() => updateQty(item.cart_id, -1)}><Minus size={14}/></button>
                      <span>{item.qty}</span>
                      <button onClick={() => updateQty(item.cart_id, 1)}><Plus size={14}/></button>
                    </div>
                    <div className={styles.cartItemText}>
                      <span className={styles.cartItemName}>{item.name}</span>
                      {item.notes && <span className={styles.cartItemNotes}>{item.notes}</span>}
                    </div>
                  </div>
                  <span className={styles.cartItemPrice}>${(item.price * item.qty).toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div className={styles.cartSummary}>
              <div className={styles.totalRow}>
                <span>Mi Subtotal:</span><strong>${myTotal.toFixed(2)}</strong>
              </div>
              <button className="btn-primary" style={{ width: '100%', marginTop: '16px' }} onClick={() => setIsConfirmModalOpen(true)}>
                Enviar a Cocina <ArrowRight size={20} />
              </button>
            </div>
          </>
        )}

        <div className={styles.divider}></div>

        <h2 className={styles.sectionTitle}>Pedidos de la Mesa</h2>
        <p className={styles.sectionSubtitle}>Lo que ya se envió a cocina</p>
        
        <div className={styles.tableOrdersList}>
          {tableOrders.map((order, idx) => (
            <div key={idx} className={styles.tableOrderCard}>
              <div className={styles.tableOrderHeader}>
                <UserCircle2 size={18} color="var(--primary)"/>
                <span className={styles.tableOrderUser}>{order.user}</span>
                <span className={styles.statusBadge}>{{ pending: 'Recibido', preparing: 'En preparación', ready: 'Listo', delivered: 'Entregado', cancelled: 'Cancelado' }[order.item_status as string] ?? order.status}</span>
              </div>
              <div className={styles.cartItemRowStatic}>
                <div className={styles.cartItemText}>
                  <span className={styles.cartItemName}>{order.qty}x {order.item_name ?? order.item ?? 'Platillo sin nombre'}</span>
                  {order.notes && <span className={styles.cartItemNotes}>{order.notes}</span>}
                </div>
                <span className={styles.cartItemPrice}>${(order.price * order.qty).toFixed(2)}</span>
              </div>
            </div>
          ))}
        </div>
        <div className={styles.tableTotalBadge}>
          Total Acumulado Mesa: <span>${tableTotal.toFixed(2)}</span>
        </div>
      </div>
    );
  };

  const renderBillTab = () => {
    const mySentOrders = tableOrders.filter((order) => order.is_own);
    const myTotal = mySentOrders.reduce((sum, order) => sum + (order.price * order.qty), 0);
    const tableTotal = tableOrders.reduce((sum, order) => sum + (order.price * order.qty), 0);

    return (
      <div className={`${styles.cartContainer} animate-fade-up`}>
        <h2 className={styles.sectionTitle}>Mi Cuenta Personal</h2>
        <p className={styles.sectionSubtitle}>Lo que has consumido y enviado a cocina</p>
        {sessionId && <GuestRecoveryDetails tableId={table_id} sessionId={sessionId} />}

        {mySentOrders.length === 0 ? (
          <div className={styles.emptyCart}>
            <Receipt size={48} color="var(--text-muted)" />
            <p>Aún no tienes platillos confirmados en cocina.</p>
          </div>
        ) : (
          <div className={styles.cartList}>
            {mySentOrders.map((order, idx) => (
              <div key={idx} className={styles.cartItemRowStatic}>
                <div className={styles.cartItemText}>
                  <span className={styles.cartItemName}>{order.qty}x {order.item_name ?? order.item ?? 'Platillo sin nombre'}</span>
                  {order.notes && <span className={styles.cartItemNotes}>{order.notes}</span>}
                </div>
                <span className={styles.cartItemPrice}>${(order.price * order.qty).toFixed(2)}</span>
              </div>
            ))}
            <div className={styles.divider} style={{ margin: '8px 0' }}></div>
            <div className={styles.totalRow}>
              <span>Subtotal Mío:</span>
              <strong style={{ color: 'var(--primary)' }}>${myTotal.toFixed(2)}</strong>
            </div>
          </div>
        )}

        <div className={styles.divider}></div>
        <div className={styles.tableTotalBadge}>
          Total Pendiente Mesa: <span>${tableTotal.toFixed(2)}</span>
        </div>

        {roulette ? <div className={styles.tableTotalBadge} style={{ marginTop: '16px' }} role="status">Ruleta del destino: <span>{roulette.winner_name} pagará ${Number(roulette.total).toFixed(2)}</span><small style={{ display: 'block', marginTop: 6 }}>Participaron: {roulette.participants.map((participant) => participant.name).join(', ')}</small></div> : <><button className={styles.payBtnGame} style={{ width: '100%', marginTop: '16px' }} onClick={openRoulette} disabled={!bill || bill.total <= 0}>🎲 Jugar ruleta: alguien paga el total</button>{rouletteError && <p className={styles.sectionSubtitle}>{rouletteError}</p>}</>}

        <h2 className={styles.sectionTitle} style={{marginTop: '24px'}}>Dividir la cuenta</h2>
        <p className={styles.sectionSubtitle}>Elige el desglose y se lo enviaremos a tu mesero.</p>
        
        <div className={styles.paymentOptions}>
          <button className={styles.payBtnNormal} onClick={() => setSplitMode('own_items')} style={{ outline: splitMode === 'own_items' ? '2px solid var(--primary)' : undefined }}>
            <div>
              <span className={styles.payBtnTitle}>Mis consumos</span>
              <span className={styles.payBtnSub}>Cada persona asume sus platos</span>
            </div>
            <strong>${myTotal.toFixed(2)}</strong>
          </button>
          
          <button className={styles.payBtnNormal} onClick={() => setSplitMode('equal')} style={{ outline: splitMode === 'equal' ? '2px solid var(--primary)' : undefined }}>
            <div>
              <span className={styles.payBtnTitle}>Partes iguales</span>
              <span className={styles.payBtnSub}>Repartir el total entre todos</span>
            </div>
            <strong>${tableTotal.toFixed(2)}</strong>
          </button>
          
          <button className={styles.payBtnGame} onClick={() => setSplitMode('custom')}>Monto personalizado</button>
        </div>
        {splitMode === 'custom' && bill && <div className={styles.cartList} style={{ marginTop: '16px' }}>{bill.guests.map((guest) => (
          <label key={guest.id} className={styles.cartItemRowStatic}>{guest.name}<input aria-label={`Monto de ${guest.name}`} inputMode="decimal" value={customAmounts[guest.id] ?? ''} onChange={(event) => setCustomAmounts({ ...customAmounts, [guest.id]: event.target.value })} style={{ width: '90px' }} /></label>
        ))}</div>}
        <button className="btn-primary" style={{ width: '100%', marginTop: '16px' }} disabled={!bill || bill.total === 0} onClick={() => void requestSplit()}>
          Solicitar cuenta al mesero
        </button>
        {splitMessage && <p className={styles.sectionSubtitle} style={{ marginTop: '12px' }}>{splitMessage}</p>}
        {splitRequest && <div className={styles.tableTotalBadge} style={{ marginTop: '16px' }}>Solicitud: <span>{{ requested: 'enviada al mesero', acknowledged: 'el mesero va en camino', completed: 'cobro completado', cancelled: 'cancelada' }[splitRequest.status] ?? splitRequest.status}</span></div>}
      </div>
    );
  };

  if (visitUnavailable) {
    return <main className="screen-centered">
      <p role="status">Esta visita ya no está activa en esta pantalla.</p>
      <button className="btn-primary" onClick={() => router.replace(`/t/${table_id}`)}>Volver a ingresar a la mesa</button>
    </main>;
  }

  return (
    <div className={styles.container}><DemoBar active="guest" />
      {toastMessage && <div className={styles.toast}>{toastMessage}</div>}

      {selectedDish && (
        <div className={styles.modalOverlay} role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedDish(null); }}>
          <section className={`${styles.modalContent} ${styles.dishDetail} animate-fade-up`} role="dialog" aria-modal="true" aria-labelledby="dish-detail-title">
            <button ref={detailCloseRef} className={styles.modalClose} aria-label="Cerrar detalle del plato" onClick={() => setSelectedDish(null)}><X size={24} /></button>
            {selectedDish.imageUrl ? <img src={selectedDish.imageUrl} alt="" className={styles.detailImage} /> : <div className={styles.detailImageFallback}>Sin imagen disponible</div>}
            <div className={styles.detailBody}>
              {selectedDish.isFeatured && <span className={styles.featuredTag}><Star size={13} fill="currentColor" /> Recomendado</span>}
              <h2 id="dish-detail-title" className={styles.modalTitle}>{selectedDish.name}</h2>
              {selectedDish.description && <p className={styles.detailDescription}>{selectedDish.description}</p>}
              <p className={styles.detailPrice}>{formatCustomerPrice(selectedDish.price)}</p>
              <button className="btn-primary" style={{ width: '100%', marginTop: '20px' }} onClick={() => { const dish = selectedDish; setSelectedDish(null); handleAddClick(dish); }}>Agregar al pedido</button>
            </div>
          </section>
        </div>
      )}

      {/* Modal Customización */}
      {customizationItem && (
        <div className={styles.modalOverlay}>
          <div className={`${styles.modalContent} animate-fade-up`}>
            <button className={styles.modalClose} onClick={() => setCustomizationItem(null)}><X size={24} /></button>
            <h2 className={styles.modalTitle}>Personalizar pedido</h2>
            <p className={styles.modalSubtitle}>{customizationItem.name}</p>
            <div className={styles.ingredientsList}>
              <p>Selecciona los ingredientes que <strong>no</strong> deseas:</p>
              {customizationItem.ingredients.map((ing: string) => (
                <button key={ing} className={`${styles.ingredientBtn} ${excludedIngredients.includes(ing) ? styles.ingredientExcluded : ''}`} onClick={() => toggleIngredient(ing)}>
                  Sin {ing}
                </button>
              ))}
            </div>
            <button className="btn-primary" style={{ width: '100%', marginTop: '24px' }} onClick={confirmCustomization}>Agregar al pedido</button>
          </div>
        </div>
      )}

      {/* Modal Confirmar Pedido */}
      {isConfirmModalOpen && (
        <div className={styles.modalOverlay}>
          <div className={`${styles.modalContent} animate-fade-up`}>
            <button className={styles.modalClose} onClick={() => setIsConfirmModalOpen(false)}><X size={24} /></button>
            <h2 className={styles.modalTitle}>¿Enviar a cocina?</h2>
            <p className={styles.modalSubtitle}>Una vez enviado no podrás modificar tu pedido.</p>
            <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setIsConfirmModalOpen(false)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }} onClick={confirmSendOrder}>Sí, Enviar</button>
            </div>
          </div>
        </div>
      )}

      {showMinigame && (
        <div className={styles.modalOverlay}>
          <div className={`${styles.modalContent} animate-fade-up`} role="dialog" aria-modal="true" aria-labelledby="roulette-title" style={{textAlign: 'center', padding: '36px 24px'}}>
            <button className={styles.modalClose} onClick={() => setShowMinigame(false)}><X size={24} /></button>
            <h2 id="roulette-title" className={styles.modalTitle} style={{marginBottom: '16px'}}>Ruleta del Destino 🎲</h2>
            {!minigameWinner ? (
              <div>
                <p className={styles.modalSubtitle}>Elige quiénes participarán. Solo se puede girar una vez por mesa.</p>
                {!rouletteReview ? <><button className="btn-secondary" style={{ width: '100%', margin: '12px 0', textAlign: 'left' }} onClick={() => setRouletteParticipantIds(bill?.guests.map((guest) => guest.id) ?? [])}>Seleccionar a todos</button><div style={{ display: 'grid', gap: 8, textAlign: 'left' }}>{bill?.guests.map((guest) => <label key={guest.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 10, borderRadius: 8, background: 'rgba(255,255,255,.05)' }}><input type="checkbox" checked={rouletteParticipantIds.includes(guest.id)} onChange={() => setRouletteParticipantIds((current) => current.includes(guest.id) ? current.filter((id) => id !== guest.id) : [...current, guest.id])} /> {guest.name}</label>)}</div></> : <div className={styles.tableTotalBadge}>Participarán: {bill?.guests.filter((guest) => rouletteParticipantIds.includes(guest.id)).map((guest) => guest.name).join(', ')}</div>}
                {rouletteError && <p className={styles.sectionSubtitle}>{rouletteError}</p>}
                <button className="btn-primary" style={{ width: '100%', marginTop: 20 }} disabled={rouletteConfirming} onClick={() => rouletteReview ? void spinRoulette() : setRouletteReview(true)}>{rouletteConfirming ? <span className={styles.rouletteSpinning}><Dices size={20} className={styles.spinningIcon} /> Girando…</span> : rouletteReview ? 'Confirmar y girar' : 'Revisar selección'}</button>
                {rouletteReview && <button className="btn-secondary" style={{ width: '100%', marginTop: 8 }} onClick={() => setRouletteReview(false)}>Cambiar participantes</button>}
              </div>
            ) : (
              <div className="animate-fade-up">
                <div style={{fontSize: '4rem', marginBottom: '16px'}}>😭</div>
                <h3 style={{fontSize: '1.5rem', color: 'var(--text-main)', marginBottom: '8px'}}>
                  ¡Le toca pagar a {minigameWinner}!
                </h3>
                <p style={{color: 'var(--text-muted)'}}>Total al momento del giro: ${Number(roulette?.total ?? 0).toFixed(2)}</p>
                <button className="btn-primary" style={{ width: '100%', marginTop: '24px' }} onClick={() => setShowMinigame(false)}>
                  Aceptar Destino
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <header className={styles.header}>
        <div className={styles.headerTop}>
          {!isSearchActive ? (
            <>
              <div>
                <p className={styles.greeting}>Hola, {customerName} 👋</p>
                <h1 className={styles.title}>Mesa {table_id?.slice(0, 4)}</h1>
              </div>
              <div className={styles.searchIcon} onClick={() => setIsSearchActive(true)} style={{cursor: 'pointer'}}>
                <Search size={24} />
              </div>
            </>
          ) : (
            <div className={styles.searchActiveContainer}>
              <Search size={20} color="var(--text-muted)" className={styles.searchInnerIcon} />
              <input 
                type="text" 
                autoFocus
                placeholder="Buscar platillos, ingredientes..." 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={styles.searchInput}
              />
              <button onClick={() => { setIsSearchActive(false); setSearchQuery(''); }} className={styles.searchClose}>
                <X size={24} />
              </button>
            </div>
          )}
        </div>
      </header>

      <main className={styles.main}>
        {activeTab === 'menu' && renderMenuTab()}
        {activeTab === 'cart' && renderCartTab()}
        {activeTab === 'bill' && renderBillTab()}
        {activeTab === 'table' && (
          <div className={`${styles.cartContainer} animate-fade-up`}>
            <h2 className={styles.sectionTitle}>Tu mesa</h2>
            <p className={styles.sectionSubtitle}>Revisa lo pedido por el grupo o solicita ayuda.</p>
            {sessionId && <SessionPin tableId={table_id} sessionId={sessionId} />}
            <div className={styles.tableOrdersList}>{tableOrders.map((order, index) => <div key={index} className={styles.tableOrderCard}><div className={styles.tableOrderHeader}><UserCircle2 size={18}/><strong>{order.user}</strong><span className={styles.statusBadge}>{{ pending: 'Recibido', preparing: 'En preparación', ready: 'Listo', delivered: 'Entregado', cancelled: 'Cancelado' }[order.item_status as string] ?? order.status}</span></div><div>{order.qty}x {order.item_name ?? order.item ?? 'Platillo sin nombre'}</div></div>)}</div>
            <button className="btn-primary" style={{ width: '100%', marginTop: '24px' }} disabled={isCallingWaiter || attentionCooldownSeconds > 0} onClick={() => void callWaiter()}><Bell size={18}/>{attentionCooldownSeconds > 0 ? `Llamado enviado · ${attentionCooldownSeconds}s` : isCallingWaiter ? 'Enviando llamado…' : 'Llamar al mesero'}</button>
            {attentionMessage && <p className={styles.sectionSubtitle} style={{ marginTop: '12px' }}>{attentionMessage}</p>}
          </div>
        )}
      </main>

      <nav className={styles.bottomNav}>
        <button className={`${styles.navItem} ${activeTab === 'menu' ? styles.activeNav : ''}`} onClick={() => setActiveTab('menu')}>
          <Bell size={24} /><span>Menú</span>
        </button>
        <button className={`${styles.navItem} ${activeTab === 'table' ? styles.activeNav : ''}`} onClick={() => setActiveTab('table')}>
          <Users size={24} /><span>Mesa</span>
        </button>
        <button className={`${styles.navItem} ${activeTab === 'cart' ? styles.activeNav : ''}`} onClick={() => setActiveTab('cart')}>
          <div className={styles.cartIconWrapper}>
            <ShoppingBag size={24} />
            {cartItemsCount > 0 && <span className={styles.badge}>{cartItemsCount}</span>}
          </div>
          <span>Mi Pedido</span>
        </button>
        <button className={`${styles.navItem} ${activeTab === 'bill' ? styles.activeNav : ''}`} onClick={() => setActiveTab('bill')}>
          <Receipt size={24} /><span>Cuenta</span>
        </button>
      </nav>
    </div>
  );
}
