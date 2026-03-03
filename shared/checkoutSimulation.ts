import { randomUUID } from "node:crypto";

export type CheckoutStatus = "created" | "requires_3ds" | "paid" | "failed";

export interface CheckoutStartResponse {
  checkoutId: string;
  amount: number;
  currency: string;
  status: "created";
  nextUrl: string;
}

export interface CheckoutConfirmResponse {
  status: "paid" | "failed" | "requires_3ds";
  redirectUrl?: string;
}

export interface ConfirmCheckoutInput {
  checkoutId: string;
  cardToken?: string;
  simulate3ds?: boolean;
}

export interface SimulationConfig {
  checkoutFailureRate: number;
  checkoutDelayMs: number;
  require3dsRate: number;
}

export interface StoredEvent {
  id: string;
  receivedAt: string;
  payload: unknown;
  source?: string;
}

interface CheckoutRecord {
  checkoutId: string;
  amount: number;
  currency: string;
  status: CheckoutStatus;
  createdAt: string;
  updatedAt: string;
}

const DEFAULT_AMOUNT = 9.99;
const DEFAULT_CURRENCY = "USD";
const MAX_STORED_EVENTS = 250;

const checkouts = new Map<string, CheckoutRecord>();
const storedEvents: StoredEvent[] = [];

function parseRate(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) {
    return fallback;
  }

  const parsed = Number.parseFloat(rawValue);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(0, Math.min(1, parsed));
}

function parseDelay(rawValue: string | undefined, fallback: number): number {
  if (!rawValue) {
    return fallback;
  }

  const parsed = Number.parseInt(rawValue, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }

  return parsed;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

function createId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 18)}`;
}

function normalizeAmount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return DEFAULT_AMOUNT;
  }

  return Math.round(value * 100) / 100;
}

function normalizeCurrency(value: unknown): string {
  if (typeof value !== "string") {
    return DEFAULT_CURRENCY;
  }

  const normalized = value.trim().toUpperCase();
  if (!normalized) {
    return DEFAULT_CURRENCY;
  }

  return normalized;
}

function build3dsRedirectUrl(checkoutId: string): string {
  return `/checkout?checkoutId=${encodeURIComponent(checkoutId)}&threeDS=required`;
}

export function getSimulationConfig(
  env: NodeJS.ProcessEnv = process.env
): SimulationConfig {
  return {
    checkoutFailureRate: parseRate(env.CHECKOUT_FAILURE_RATE, 0.1),
    checkoutDelayMs: parseDelay(env.CHECKOUT_DELAY_MS, 250),
    require3dsRate: parseRate(env.REQUIRE_3DS_RATE, 0.3),
  };
}

export function getAllowedOrigins(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  return (env.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);
}

export async function createCheckout(
  input: { amount?: unknown; currency?: unknown } = {},
  config: SimulationConfig = getSimulationConfig()
): Promise<CheckoutStartResponse> {
  await sleep(config.checkoutDelayMs);

  const checkoutId = createId("chk");
  const amount = normalizeAmount(input.amount);
  const currency = normalizeCurrency(input.currency);

  checkouts.set(checkoutId, {
    checkoutId,
    amount,
    currency,
    status: "created",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  return {
    checkoutId,
    amount,
    currency,
    status: "created",
    nextUrl: `/checkout?checkoutId=${encodeURIComponent(checkoutId)}`,
  };
}

export async function confirmCheckout(
  input: ConfirmCheckoutInput,
  config: SimulationConfig = getSimulationConfig()
): Promise<CheckoutConfirmResponse | undefined> {
  const checkout = checkouts.get(input.checkoutId);
  if (!checkout) {
    return undefined;
  }

  await sleep(config.checkoutDelayMs);

  if (checkout.status === "paid" || checkout.status === "failed") {
    return { status: checkout.status };
  }

  const shouldRequire3ds =
    input.simulate3ds === true ||
    (checkout.status !== "requires_3ds" &&
      Math.random() < config.require3dsRate);

  if (shouldRequire3ds) {
    checkout.status = "requires_3ds";
    checkout.updatedAt = new Date().toISOString();

    return {
      status: "requires_3ds",
      redirectUrl: build3dsRedirectUrl(checkout.checkoutId),
    };
  }

  const shouldFail = Math.random() < config.checkoutFailureRate;
  checkout.status = shouldFail ? "failed" : "paid";
  checkout.updatedAt = new Date().toISOString();

  return {
    status: checkout.status,
  };
}

export function storeEvent(payload: unknown, source?: string): StoredEvent {
  const event: StoredEvent = {
    id: createId("evt"),
    receivedAt: new Date().toISOString(),
    payload,
    source,
  };

  storedEvents.unshift(event);
  if (storedEvents.length > MAX_STORED_EVENTS) {
    storedEvents.length = MAX_STORED_EVENTS;
  }

  return event;
}

export function getStoredEvents(): StoredEvent[] {
  return [...storedEvents];
}
