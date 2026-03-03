import {
  getAllowedOrigins,
  getStoredEvents,
  storeEvent,
} from "../shared/checkoutSimulation";
import {
  applyCors,
  handlePreflight,
  normalizeObjectBody,
  type ApiRequest,
  type ApiResponse,
} from "./_lib/http";

function getOriginHeader(req: ApiRequest): string | undefined {
  const origin = req.headers.origin;
  if (Array.isArray(origin)) {
    return origin[0];
  }

  return origin;
}

export default async function handler(
  req: ApiRequest,
  res: ApiResponse
): Promise<void> {
  const allowedOrigins = getAllowedOrigins();

  if (!applyCors(req, res, allowedOrigins)) {
    return;
  }

  if (handlePreflight(req, res)) {
    return;
  }

  if (req.method === "GET") {
    res.status(200).json(getStoredEvents());
    return;
  }

  if (req.method === "POST") {
    const payload = normalizeObjectBody(req.body);
    const saved = storeEvent(payload, getOriginHeader(req));
    res.status(202).json(saved);
    return;
  }

  res.status(405).json({ error: "Method not allowed" });
}
