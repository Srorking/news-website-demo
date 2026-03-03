import cors from "cors";
import express, { type Request, type Response } from "express";
import {
  confirmCheckout,
  createCheckout,
  getAllowedOrigins,
  getSimulationConfig,
  getStoredEvents,
  storeEvent,
} from "../shared/checkoutSimulation";

function getStringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function getBooleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

async function startServer() {
  const app = express();

  const port = Number.parseInt(process.env.PORT ?? "4242", 10) || 4242;
  const config = getSimulationConfig();
  const allowedOrigins = getAllowedOrigins();

  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.includes("*") ||
          allowedOrigins.includes(origin)
        ) {
          callback(null, true);
          return;
        }

        callback(new Error(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(express.json());

  app.post("/api/checkout/start", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;

    const response = await createCheckout(
      {
        amount: body.amount,
        currency: body.currency,
      },
      config
    );

    res.status(200).json(response);
  });

  app.post("/api/checkout/confirm", async (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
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
  });

  app.post("/api/events", (req: Request, res: Response) => {
    const event = storeEvent(req.body, req.header("origin") ?? undefined);
    res.status(202).json(event);
  });

  app.get("/api/events", (_req: Request, res: Response) => {
    res.status(200).json(getStoredEvents());
  });

  app.get("/api/health", (_req: Request, res: Response) => {
    res.status(200).json({ status: "ok", config });
  });

  app.listen(port, () => {
    console.log(`Simulation API listening on http://localhost:${port}`);
    console.log(`CORS origins: ${allowedOrigins.join(", ")}`);
    console.log(
      `Simulation defaults: CHECKOUT_FAILURE_RATE=${config.checkoutFailureRate}, CHECKOUT_DELAY_MS=${config.checkoutDelayMs}, REQUIRE_3DS_RATE=${config.require3dsRate}`
    );
  });
}

startServer().catch(error => {
  console.error("Failed to start simulation API", error);
  process.exit(1);
});
