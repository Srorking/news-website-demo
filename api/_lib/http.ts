export interface ApiRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

export interface ApiResponse {
  setHeader(name: string, value: string | string[]): void;
  status(code: number): ApiResponse;
  json(payload: unknown): void;
  end(body?: string): void;
}

function getHeaderValue(
  value: string | string[] | undefined
): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function hasWildcardOrigin(allowedOrigins: string[]): boolean {
  return allowedOrigins.includes("*");
}

export function applyCors(
  req: ApiRequest,
  res: ApiResponse,
  allowedOrigins: string[]
): boolean {
  const requestOrigin = getHeaderValue(req.headers.origin);

  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (!requestOrigin) {
    return true;
  }

  if (hasWildcardOrigin(allowedOrigins)) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    return true;
  }

  if (!allowedOrigins.includes(requestOrigin)) {
    res.status(403).json({ error: "Origin is not allowed by CORS" });
    return false;
  }

  res.setHeader("Access-Control-Allow-Origin", requestOrigin);
  res.setHeader("Vary", "Origin");
  return true;
}

export function handlePreflight(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method !== "OPTIONS") {
    return false;
  }

  res.status(204).end();
  return true;
}

export function normalizeObjectBody(body: unknown): Record<string, unknown> {
  if (!body) {
    return {};
  }

  if (typeof body === "string") {
    try {
      const parsed = JSON.parse(body) as unknown;
      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, unknown>;
      }
      return {};
    } catch {
      return {};
    }
  }

  if (typeof body === "object") {
    return body as Record<string, unknown>;
  }

  return {};
}
