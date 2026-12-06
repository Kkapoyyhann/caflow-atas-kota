export interface ApiErrorPayload {
  error?: string;
  code?: string;
  fieldErrors?: Record<string, string>;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly fieldErrors: Record<string, string>;

  constructor(status: number, message: string, code = 'API_ERROR', fieldErrors: Record<string, string> = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export type BaseUnit = 'g' | 'ml' | 'pcs';
export type ReceivingSection = 'Barista' | 'Kitchen';
export type PaymentMethod = 'cash' | 'transfer' | 'qris';
export type UserRole = 'owner' | 'cashier' | 'kitchen' | 'warehouse';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface HealthResponse {
  status: string;
  database: string;
  datasetLabel: string;
  timezone: string;
  serverTimeUtc: string;
  serverTimeWib: string;
  todayWib: string;
}

export interface InventoryItem {
  id: number;
  code: string;
  name: string;
  baseUnit: BaseUnit;
  lowStockThreshold: number;
  warehouseQuantity: number;
  operationsQuantity: number;
  reservedQuantity: number;
  availableOperationsQuantity: number;
  status: 'ok' | 'low_stock' | 'out_of_stock';
  statusLabel: 'Stok Aman' | 'Stok Menipis' | 'Habis';
  updatedAtUtc: string;
  updatedAtWib: string;
}

export interface StockMovement {
  id: number;
  referenceCode: string;
  movementType: 'receipt' | 'transfer_out' | 'transfer_in' | 'sale_usage';
  ingredientId: number;
  ingredientCode: string;
  ingredientName: string;
  baseUnit: BaseUnit;
  location: 'warehouse' | 'operations';
  deltaQuantity: number;
  balanceAfter: number;
  recordedBy: string;
  receivingSection: ReceivingSection | null;
  notes: string | null;
  requestId: string | null;
  orderId: number | null;
  createdAtUtc: string;
  createdAtWib: string;
}

export interface ShiftSummary {
  paidOrderCount: number;
  pendingOrderCount: number;
  cancelledOrFailedOrderCount: number;
  totalItemsSold: number;
  grossSalesIdr: number;
  cashSalesIdr: number;
  transferSalesIdr: number;
  qrisSalesIdr: number;
  expectedCashIdr: number;
  actualCashIdr: number | null;
  cashDifferenceIdr: number | null;
}

export interface ShiftItem {
  id: number;
  shiftCode: string;
  status: 'open' | 'closed';
  openedBy: string;
  openedByUserId: number | null;
  openedAtUtc: string;
  openedAtWib: string;
  openingCashIdr: number;
  closedBy: string | null;
  closedByUserId: number | null;
  closedAtUtc: string | null;
  closedAtWib: string | null;
  actualCashIdr: number | null;
  closingNotes: string | null;
  summary: ShiftSummary;
}

export interface MenuCatalogItem {
  id: number;
  code: string;
  name: string;
  category: string;
  priceIdr: number;
  maxServingsAvailable: number;
  recipe: Array<{
    ingredientId: number;
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    quantityBase: number;
    availableOperationsQuantity: number;
  }>;
}

export interface KitchenTicket {
  id: number;
  ticketNumber: string;
  orderId: number;
  receiptNumber: string;
  cashierAlias: string;
  status: 'waiting' | 'preparing' | 'ready' | 'completed';
  statusLabel: string;
  nextStatus: 'waiting' | 'preparing' | 'ready' | 'completed' | null;
  nextStatusLabel: string | null;
  createdAtUtc: string;
  createdAtWib: string;
  transitions: {
    waitingAtWib: string;
    preparingAtWib: string | null;
    preparingBy: string | null;
    readyAtWib: string | null;
    readyBy: string | null;
    completedAtWib: string | null;
    completedBy: string | null;
  };
  items: Array<{
    menuName: string;
    quantity: number;
    notes: string | null;
  }>;
}

export interface OrderDetail {
  id: number;
  receiptNumber: string;
  shiftId: number;
  cashierAlias: string;
  status: 'pending_payment' | 'paid' | 'failed' | 'expired' | 'cancelled';
  totalIdr: number;
  createdAtUtc: string;
  createdAtWib: string;
  paidAtUtc: string | null;
  paidAtWib: string | null;
  payment: {
    id: number;
    status: 'pending' | 'paid' | 'failed' | 'expired' | 'cancelled';
    method: PaymentMethod | null;
    amountIdr: number;
    cashReceivedIdr: number | null;
    changeIdr: number | null;
    isSimulated: true;
    paidAtUtc: string | null;
    paidAtWib: string | null;
  };
  items: Array<{
    id: number;
    menuItemId: number;
    menuCode: string;
    menuName: string;
    unitPriceIdr: number;
    quantity: number;
    subtotalIdr: number;
    notes: string | null;
  }>;
  reservations: Array<{
    ingredientId: number;
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    quantityBase: number;
    status: 'active' | 'consumed' | 'released';
  }>;
  kitchenTicket: KitchenTicket | null;
}

export interface DailyReport {
  date: string;
  timezone: 'Asia/Jakarta';
  datasetLabel: string;
  metricsNotice: string;
  summary: {
    paidTransactionCount: number;
    cancelledOrFailedOrderCount: number;
    totalItemsSold: number;
    grossSalesIdr: number;
    cashSalesIdr: number;
    transferSalesIdr: number;
    qrisSalesIdr: number;
  };
  itemsSoldByMenu: Array<{
    menuCode: string;
    menuName: string;
    quantitySold: number;
    grossSalesIdr: number;
  }>;
  recipeUsage: Array<{
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    usedQuantityBase: number;
  }>;
  warehouseTransfers: Array<{
    ingredientCode: string;
    ingredientName: string;
    baseUnit: BaseUnit;
    transferredQuantityBase: number;
    transferCount: number;
  }>;
  salesDetails: Array<{
    receiptNumber: string;
    paidAtUtc: string;
    paidAtWib: string;
    cashierAlias: string;
    paymentMethod: string;
    paymentMethodLabel: string;
    menuCode: string;
    menuName: string;
    quantity: number;
    unitPriceIdr: number;
    subtotalIdr: number;
    orderTotalIdr: number;
    kitchenStatus: string;
  }>;
  stockMovements: Array<{
    id: number;
    referenceCode: string;
    movementType: string;
    movementTypeLabel: string;
    ingredientCode: string;
    ingredientName: string;
    location: 'warehouse' | 'operations';
    deltaQuantity: number;
    baseUnit: BaseUnit;
    balanceAfter: number;
    recordedBy: string;
    receivingSection: string | null;
    notes: string | null;
    createdAtUtc: string;
    createdAtWib: string;
  }>;
  closedShifts: Array<{
    shiftCode: string;
    openedBy: string;
    openedAtWib: string;
    closedBy: string | null;
    closedAtWib: string | null;
    openingCashIdr: number;
    summary: ShiftSummary;
  }>;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
  } catch {
    throw new ApiClientError(
      0,
      'Tidak dapat terhubung ke server Caflow. Pastikan server lokal sedang berjalan lalu coba lagi.',
      'NETWORK_ERROR',
    );
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Non-JSON response fallback
  }

  if (!response.ok) {
    const payload = (data ?? {}) as ApiErrorPayload;
    throw new ApiClientError(
      response.status,
      payload.error ?? `Permintaan gagal (kode HTTP ${response.status}).`,
      payload.code ?? 'HTTP_ERROR',
      payload.fieldErrors ?? {},
    );
  }

  return data as T;
}

export const api = {
  getHealth: () => requestJson<HealthResponse>('/api/health'),
  getMe: () => requestJson<{ user: AuthUser }>('/api/auth/me'),
  login: (body: { username: string; password: string }) =>
    requestJson<{ user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () =>
    requestJson<{ status: string }>('/api/auth/logout', {
      method: 'POST',
    }),
  resetDemoData: () =>
    requestJson<{ status: string; message: string; ingredientsSeeded: number; menusSeeded: number }>(
      '/api/demo/reset',
      { method: 'POST' },
    ),
  getInventory: () => requestJson<{ datasetLabel: string; items: InventoryItem[] }>('/api/inventory'),
  getMovements: (params?: { movementType?: string; limit?: number }) => {
    const search = new URLSearchParams();
    if (params?.movementType) search.set('movementType', params.movementType);
    if (params?.limit) search.set('limit', String(params.limit));
    const qs = search.toString();
    return requestJson<{ datasetLabel: string; movements: StockMovement[] }>(
      `/api/inventory/movements${qs ? `?${qs}` : ''}`,
    );
  },
  recordReceipt: (body: {
    ingredientId: number;
    quantity: number | string;
    unit: string;
    recordedBy: string;
    notes?: string;
    requestId: string;
  }) =>
    requestJson<{
      referenceCode: string;
      idempotentReplay: boolean;
      quantityBase: number;
      movement: StockMovement;
      balances: { warehouseQuantity: number; operationsQuantity: number };
    }>('/api/inventory/receipts', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  recordTransfer: (body: {
    ingredientId: number;
    quantity: number | string;
    unit: string;
    recordedBy: string;
    receivingSection: ReceivingSection;
    notes?: string;
    requestId: string;
  }) =>
    requestJson<{
      referenceCode: string;
      idempotentReplay: boolean;
      quantityBase: number;
      receivingSection: ReceivingSection;
      recordedBy: string;
      createdAtWib: string;
      movements: StockMovement[];
      balances: { warehouseQuantity: number; operationsQuantity: number };
    }>('/api/inventory/transfers', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getShifts: () => requestJson<{ activeShift: ShiftItem | null; shifts: ShiftItem[] }>('/api/shifts'),
  openShift: (body: { openedBy: string; openingCashIdr: number }) =>
    requestJson<{ shift: ShiftItem }>('/api/shifts/open', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  closeShift: (shiftId: number, body: { closedBy: string; actualCashIdr?: number; notes?: string }) =>
    requestJson<{ shift: ShiftItem }>(`/api/shifts/${shiftId}/close`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getMenus: () => requestJson<{ datasetLabel: string; menus: MenuCatalogItem[] }>('/api/menus'),
  getPendingOrders: (shiftId?: number) =>
    requestJson<{ orders: OrderDetail[] }>(
      `/api/orders/pending${shiftId ? `?shiftId=${shiftId}` : ''}`,
    ),
  checkout: (body: {
    shiftId?: number;
    cashierAlias: string;
    items: Array<{ menuItemId: number; quantity: number; notes?: string }>;
  }) =>
    requestJson<{ order: OrderDetail }>('/api/orders/checkout', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  confirmPayment: (orderId: number, body: { method: PaymentMethod; cashReceivedIdr?: number }) =>
    requestJson<{ order: OrderDetail; idempotentReplay: boolean }>(
      `/api/payments/${orderId}/confirm`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    ),
  failPayment: (orderId: number, reason: 'failed' | 'expired' | 'cancelled') =>
    requestJson<{ order: OrderDetail; idempotentReplay: boolean }>(
      `/api/payments/${orderId}/fail`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    ),
  getKitchenTickets: (includeCompleted = true) =>
    requestJson<{ tickets: KitchenTicket[] }>(
      `/api/kitchen/tickets?includeCompleted=${includeCompleted ? 'true' : 'false'}`,
    ),
  advanceKitchenTicket: (ticketId: number, actedBy: string, targetStatus?: string) =>
    requestJson<{ ticket: KitchenTicket }>(`/api/kitchen/tickets/${ticketId}/advance`, {
      method: 'PATCH',
      body: JSON.stringify({ actedBy, targetStatus }),
    }),
  getDailyReport: (date: string) =>
    requestJson<DailyReport>(`/api/reports/daily?date=${encodeURIComponent(date)}`),
};
