export interface StartCheckoutRequest {
  amount?: number;
  currency?: string;
}

export interface StartCheckoutResponse {
  checkoutId: string;
  amount: number;
  currency: string;
  status: "created";
  nextUrl: string;
}

export interface ConfirmCheckoutRequest {
  checkoutId: string;
  cardToken?: string;
  simulate3ds?: boolean;
}

export interface ConfirmCheckoutResponse {
  status: "paid" | "failed" | "requires_3ds";
  redirectUrl?: string;
}

const configuredBackendBaseUrl = (
  import.meta.env.VITE_BACKEND_BASE_URL ?? ""
).trim();

const backendBaseUrl = configuredBackendBaseUrl.endsWith("/")
  ? configuredBackendBaseUrl.slice(0, -1)
  : configuredBackendBaseUrl;

function toBackendUrl(path: string): string {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (!backendBaseUrl) {
    return normalizedPath;
  }

  return `${backendBaseUrl}${normalizedPath}`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(toBackendUrl(path), {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  const text = await response.text();
  const data = text ? (JSON.parse(text) as unknown) : {};

  if (!response.ok) {
    const message =
      data && typeof data === "object" && "error" in data
        ? String((data as { error?: unknown }).error ?? response.statusText)
        : response.statusText;
    throw new Error(message || `Request failed with ${response.status}`);
  }

  return data as T;
}

export async function startCheckout(
  payload: StartCheckoutRequest
): Promise<StartCheckoutResponse> {
  return requestJson<StartCheckoutResponse>("/api/checkout/start", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function confirmCheckout(
  payload: ConfirmCheckoutRequest
): Promise<ConfirmCheckoutResponse> {
  return requestJson<ConfirmCheckoutResponse>("/api/checkout/confirm", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function postSdkEvent(
  payload: Record<string, unknown>
): Promise<void> {
  await requestJson("/api/events", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
