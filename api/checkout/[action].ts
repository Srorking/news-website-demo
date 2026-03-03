import {
  confirmCheckout,
  createCheckout,
  getAllowedOrigins,
  getSimulationConfig,
} from "../../shared/checkoutSimulation";
import {
  applyCors,
  handlePreflight,
  normalizeObjectBody,
  type ApiRequest,
  type ApiResponse,
} from "../_lib/http";

function getAction(
  req: ApiRequest & { query?: Record<string, string | string[] | undefined> }
): string {
  const queryValue = req.query?.action;
  if (Array.isArray(queryValue)) {
    return queryValue[0] ?? "";
  }

  return queryValue ?? "";
}

function getStringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function getBooleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export default async function handler(
  req: ApiRequest & { query?: Record<string, string | string[] | undefined> },
  res: ApiResponse
): Promise<void> {
  const allowedOrigins = getAllowedOrigins();
  if (!applyCors(req, res, allowedOrigins)) {
    return;
  }

  if (handlePreflight(req, res)) {
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const action = getAction(req);
  const body = normalizeObjectBody(req.body);
  const config = getSimulationConfig();

  if (action === "start") {
    const response = await createCheckout(
      {
        amount: body.amount,
        currency: body.currency,
      },
      config
    );

    res.status(200).json(response);
    return;
  }

  if (action === "confirm") {
    const checkoutId = getStringValue(body.checkoutId);
    if (!checkoutId) {
      res.status(400).json({ error: "checkoutId is required" });
      return;
    }

    const response = await confirmCheckout(
      {
        checkoutId,
        cardToken: getStringValue(body.cardToken),
        simulate3ds: getBooleanValue(body.simulate3ds),
      },
      config
    );

    if (!response) {
      res.status(404).json({ error: "checkout not found" });
      return;
    }

    res.status(200).json(response);
    return;
  }

  res.status(404).json({ error: "Unknown checkout action" });
}
