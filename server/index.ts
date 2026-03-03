import cors from "cors";
import express, {
  type NextFunction,
  type Request,
  type Response,
} from "express";
import { createServer } from "http";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type PlanId = "monthly" | "yearly";
type PaymentMethod = "card" | "paypal" | "stripe";
type ThreeDSResult = "success" | "fail";
type OrderStatus = "confirmed" | "failed";
type SessionStatus =
  | "created"
  | "billing_submitted"
  | "requires_3ds"
  | "payment_authorized"
  | "3ds_passed"
  | "3ds_failed"
  | "payment_failed"
  | "confirmed";

type PaymentIntentStatus = "requires_3ds" | "succeeded" | "failed";

interface Plan {
  id: PlanId;
  name: string;
  price: number;
  currency: string;
}

interface BillingDetails {
  name: string;
  address: string;
  country: string;
}

interface CheckoutSession {
  id: string;
  planId: PlanId;
  email?: string;
  returnPath?: string;
  status: SessionStatus;
  createdAt: string;
  expiresAt: string;
  billingSubmitted: boolean;
  billingDetails?: BillingDetails;
  paymentMethod?: PaymentMethod;
  paymentIntentId?: string;
  requires3ds?: boolean;
  orderId?: string;
}

interface PaymentIntent {
  id: string;
  sessionId: string;
  method: PaymentMethod;
  amount: number;
  clientSecret: string;
  requires3ds: boolean;
  status: PaymentIntentStatus;
  createdAt: string;
}

interface OrderRecord {
  id: string;
  sessionId: string;
  planId: PlanId;
  email?: string;
  amount: number;
  currency: string;
  paymentMethod?: PaymentMethod;
  paymentIntentId?: string;
  status: OrderStatus;
  createdAt: string;
  confirmPath: string;
}

const PLANS: Plan[] = [
  { id: "monthly", name: "Monthly", price: 19, currency: "USD" },
  { id: "yearly", name: "Yearly", price: 190, currency: "USD" },
];

const checkoutSessions = new Map<string, CheckoutSession>();
const paymentIntents = new Map<string, PaymentIntent>();
const orders = new Map<string, OrderRecord>();

function parseRate(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (!raw) return fallback;
  const value = Number.parseFloat(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(1, value));
}

function parseDelayMs(envKey: string, fallback: number): number {
  const raw = process.env[envKey];
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 0) return fallback;
  return value;
}

function resolveOrigins(): string[] {
  return (process.env.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map(origin => origin.trim())
    .filter(Boolean);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise(resolve => {
    setTimeout(resolve, ms);
  });
}

function createId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 18)}`;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getPlan(planId: string): Plan | undefined {
  return PLANS.find(plan => plan.id === planId);
}

function isPaymentMethod(value: string): value is PaymentMethod {
  return value === "card" || value === "paypal" || value === "stripe";
}

function isThreeDSResult(value: string): value is ThreeDSResult {
  return value === "success" || value === "fail";
}

function renderPage(title: string, body: string, script = ""): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${escapeHtml(title)}</title>
    <style>
      :root {
        color-scheme: light;
        font-family: "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        --bg: #f6f8fb;
        --card: #ffffff;
        --text: #132236;
        --muted: #667892;
        --brand: #0f63ff;
        --brand-2: #0a4cd1;
        --danger: #d7263d;
        --line: #dbe4f0;
      }
      * { box-sizing: border-box; }
      body {
        margin: 0;
        background: radial-gradient(circle at 0% 0%, #e4ecff 0%, var(--bg) 45%);
        color: var(--text);
      }
      .container {
        width: min(900px, 92vw);
        margin: 40px auto;
        background: var(--card);
        border: 1px solid var(--line);
        border-radius: 14px;
        padding: 28px;
        box-shadow: 0 12px 28px rgba(23, 39, 66, 0.08);
      }
      h1 { margin: 0 0 12px; font-size: 1.8rem; }
      p { margin: 8px 0; color: var(--muted); line-height: 1.5; }
      .row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px; }
      .btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        text-decoration: none;
        border: 1px solid var(--brand);
        background: var(--brand);
        color: #fff;
        border-radius: 10px;
        padding: 10px 16px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn.alt {
        background: #fff;
        color: var(--brand);
      }
      .btn.danger {
        background: var(--danger);
        border-color: var(--danger);
      }
      input, select {
        width: 100%;
        border: 1px solid #b8c6da;
        border-radius: 10px;
        padding: 11px 12px;
        font-size: 0.95rem;
      }
      label {
        display: block;
        margin-top: 12px;
        margin-bottom: 6px;
        color: #20344e;
        font-weight: 600;
      }
      code {
        background: #edf3ff;
        color: #0d357a;
        border-radius: 6px;
        padding: 1px 6px;
      }
      .status {
        margin-top: 14px;
        border: 1px solid var(--line);
        background: #f9fbff;
        border-radius: 10px;
        padding: 12px;
        color: #2a3a53;
        min-height: 42px;
      }
      .keywords {
        margin-top: 20px;
        border-top: 1px dashed var(--line);
        padding-top: 10px;
        color: #7a899f;
        font-size: 0.88rem;
      }
    </style>
  </head>
  <body>
    <main class="container">
      ${body}
      <p class="keywords">keywords: subscribe checkout billing payment pay confirm order 3ds stripe paypal</p>
    </main>
    ${script ? `<script>${script}</script>` : ""}
  </body>
</html>`;
}

function renderMissingSessionPage(sessionId: string): string {
  return renderPage(
    "Checkout Session Missing",
    `<h1>Checkout session not found</h1>
     <p>Session <code>${escapeHtml(sessionId)}</code> does not exist or expired.</p>
     <div class="row">
       <a class="btn" href="/checkout/start">Start Checkout / Subscribe</a>
     </div>`
  );
}

function renderCheckoutStartPage(): string {
  const planCards = PLANS.map(plan => {
    return `<option value="${plan.id}">${plan.name} - ${plan.price} ${plan.currency}</option>`;
  }).join("\n");

  const body = `<h1>Start Checkout / Subscribe</h1>
    <p>Create a checkout session and continue through billing, payment, 3ds, and confirm steps.</p>
    <label for="plan">Plan</label>
    <select id="plan" name="plan">
      ${planCards}
    </select>
    <label for="email">Email (optional)</label>
    <input id="email" name="email" type="email" placeholder="user@example.com" />
    <div class="row">
      <button id="startCheckout" class="btn" type="button">Checkout / Subscribe</button>
      <a class="btn alt" href="/api/plans" target="_blank" rel="noreferrer">View Plans API</a>
    </div>
    <div id="status" class="status">Waiting for checkout action...</div>`;

  const script = `
const statusEl = document.getElementById("status");
document.getElementById("startCheckout")?.addEventListener("click", async () => {
  const planId = document.getElementById("plan")?.value || "monthly";
  const email = document.getElementById("email")?.value || undefined;
  statusEl.textContent = "Creating checkout session...";
  try {
    const response = await fetch("/api/checkout/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId, email, returnPath: "/confirm" }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "checkout start failed");
    }
    statusEl.textContent = "Checkout session created. Redirecting...";
    window.location.href = data.checkoutPath;
  } catch (error) {
    statusEl.textContent = "Checkout start error: " + (error instanceof Error ? error.message : String(error));
  }
});`;

  return renderPage("Checkout Start", body, script);
}

function renderCheckoutSessionPage(
  session: CheckoutSession,
  plan: Plan
): string {
  return renderPage(
    "Checkout Session",
    `<h1>Checkout Session</h1>
     <p>Session: <code>${escapeHtml(session.id)}</code></p>
     <p>Plan: <strong>${escapeHtml(plan.name)}</strong> (${plan.price} ${plan.currency})</p>
     <p>Status: <strong>${escapeHtml(session.status)}</strong></p>
     <div class="row">
       <a class="btn" href="/billing/${encodeURIComponent(session.id)}">Go to Billing</a>
       <a class="btn alt" href="/payment/${encodeURIComponent(session.id)}?method=stripe">Pay with Card (Stripe Payment)</a>
       <a class="btn alt" href="/payment/${encodeURIComponent(session.id)}?method=paypal">PayPal Checkout</a>
     </div>
     <div class="status" id="status">Loading checkout context...</div>`,
    `
const statusEl = document.getElementById("status");
fetch("/api/plans")
  .then((res) => res.json())
  .then((plans) => {
    statusEl.textContent = "Checkout ready. Plans loaded: " + plans.map((p) => p.id).join(", ");
  })
  .catch(() => {
    statusEl.textContent = "Checkout ready. Could not load plans API.";
  });`
  );
}

function renderBillingPage(session: CheckoutSession): string {
  return renderPage(
    "Billing",
    `<h1>Billing Details</h1>
     <p>Checkout session: <code>${escapeHtml(session.id)}</code></p>
     <label for="name">Name</label>
     <input id="name" placeholder="Jane Doe" />
     <label for="address">Address</label>
     <input id="address" placeholder="1 Billing Street" />
     <label for="country">Country</label>
     <input id="country" placeholder="US" />
     <div class="row">
       <button id="submitBilling" class="btn" type="button">Submit Billing</button>
       <a class="btn alt" href="/checkout/${encodeURIComponent(session.id)}">Back to Checkout</a>
     </div>
     <div id="status" class="status">Enter billing details to continue payment.</div>`,
    `
const sessionId = ${JSON.stringify(session.id)};
const statusEl = document.getElementById("status");
document.getElementById("submitBilling")?.addEventListener("click", async () => {
  const billingDetails = {
    name: document.getElementById("name")?.value || "Test User",
    address: document.getElementById("address")?.value || "123 Checkout Ave",
    country: document.getElementById("country")?.value || "US",
  };
  statusEl.textContent = "Submitting billing details...";
  try {
    const response = await fetch("/api/billing/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, billingDetails }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "billing submit failed");
    }
    statusEl.textContent = "Billing submitted. Redirecting to payment...";
    window.location.href = data.nextPath || ("/payment/" + sessionId);
  } catch (error) {
    statusEl.textContent = "Billing error: " + (error instanceof Error ? error.message : String(error));
  }
});`
  );
}

function renderPaymentPage(
  session: CheckoutSession,
  method: PaymentMethod
): string {
  return renderPage(
    "Payment",
    `<h1>Payment / Pay</h1>
     <p>Session: <code>${escapeHtml(session.id)}</code></p>
     <label for="method">Payment Method (card / stripe / paypal)</label>
     <select id="method">
       <option value="card" ${method === "card" ? "selected" : ""}>Card Checkout</option>
       <option value="stripe" ${method === "stripe" ? "selected" : ""}>Stripe Payment</option>
       <option value="paypal" ${method === "paypal" ? "selected" : ""}>PayPal Payment</option>
     </select>
     <div class="row">
       <button id="createPaymentIntent" class="btn" type="button">Pay / Create Payment Intent</button>
       <a class="btn alt" href="/billing/${encodeURIComponent(session.id)}">Edit Billing</a>
     </div>
     <div id="status" class="status">Ready to create payment intent.</div>`,
    `
const sessionId = ${JSON.stringify(session.id)};
const statusEl = document.getElementById("status");
const methodEl = document.getElementById("method");
document.getElementById("createPaymentIntent")?.addEventListener("click", async () => {
  const selectedMethod = methodEl?.value || "card";
  statusEl.textContent = "Creating payment intent...";
  try {
    const response = await fetch("/api/payment/intent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, method: selectedMethod }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "payment intent failed");
    }
    statusEl.textContent = "Payment intent created. Redirecting to next step...";
    window.location.href = data.nextPath;
  } catch (error) {
    statusEl.textContent = "Payment error: " + (error instanceof Error ? error.message : String(error));
  }
});`
  );
}

function renderThreeDSPage(session: CheckoutSession): string {
  return renderPage(
    "3DS Verification",
    `<h1>3DS Verification</h1>
     <p>Session: <code>${escapeHtml(session.id)}</code></p>
     <p>Simulate 3ds approve or fail for payment confirmation.</p>
     <div class="row">
       <button id="approve3ds" class="btn" type="button">Approve 3DS and Confirm Order</button>
       <button id="deny3ds" class="btn danger" type="button">Fail 3DS</button>
     </div>
     <div id="status" class="status">Choose 3ds result.</div>`,
    `
const sessionId = ${JSON.stringify(session.id)};
const statusEl = document.getElementById("status");
async function complete3ds(result) {
  statusEl.textContent = "Submitting 3ds result: " + result + " ...";
  try {
    const response = await fetch("/api/3ds/complete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, result }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "3ds completion failed");
    }
    statusEl.textContent = "3ds processed. Redirecting...";
    window.location.href = data.nextPath;
  } catch (error) {
    statusEl.textContent = "3ds error: " + (error instanceof Error ? error.message : String(error));
  }
}
document.getElementById("approve3ds")?.addEventListener("click", () => complete3ds("success"));
document.getElementById("deny3ds")?.addEventListener("click", () => complete3ds("fail"));`
  );
}

function renderConfirmPage(session: CheckoutSession): string {
  return renderPage(
    "Confirm Order",
    `<h1>Checkout Confirm / Order</h1>
     <p>Session: <code>${escapeHtml(session.id)}</code></p>
     <p>This page calls checkout confirm and returns order details.</p>
     <div class="row">
       <button id="confirmOrder" class="btn" type="button">Confirm Order</button>
       <a class="btn alt" href="/checkout/${encodeURIComponent(session.id)}">Back to Checkout</a>
     </div>
     <div id="status" class="status">Waiting to confirm order...</div>
     <p id="orderLine"></p>`,
    `
const sessionId = ${JSON.stringify(session.id)};
const statusEl = document.getElementById("status");
const orderLine = document.getElementById("orderLine");
let confirming = false;

async function confirmOrder(autoRun) {
  if (confirming) return;
  confirming = true;
  statusEl.textContent = "Sending checkout confirm request...";
  try {
    const response = await fetch("/api/checkout/confirm", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || "checkout confirm failed");
    }

    if (data.status === "failed") {
      statusEl.textContent = "Order confirm failed. Redirecting to fail page...";
      window.location.href = data.redirectPath;
      return;
    }

    statusEl.textContent = autoRun
      ? "Checkout confirm completed automatically."
      : "Checkout confirm completed.";
    const orderHref = "/api/order/" + data.orderId;
    orderLine.innerHTML = "Order confirmed: <code>" + data.orderId + "</code> - <a href='" + orderHref + "' target='_blank' rel='noreferrer'>View Order API</a>";
  } catch (error) {
    statusEl.textContent = "Confirm error: " + (error instanceof Error ? error.message : String(error));
  } finally {
    confirming = false;
  }
}

document.getElementById("confirmOrder")?.addEventListener("click", () => confirmOrder(false));
confirmOrder(true);`
  );
}

function renderFailPage(sessionId: string): string {
  return renderPage(
    "Checkout Fail",
    `<h1>Checkout Failed</h1>
     <p>Checkout session <code>${escapeHtml(sessionId)}</code> failed during payment/confirm.</p>
     <div class="row">
       <a class="btn" href="/checkout/${encodeURIComponent(sessionId)}">Retry Checkout</a>
       <a class="btn alt" href="/checkout/start">Start New Subscribe Checkout</a>
     </div>`
  );
}

function resolveStaticPath(): string | undefined {
  const candidates =
    process.env.NODE_ENV === "production"
      ? [
          path.resolve(__dirname, "public"),
          path.resolve(__dirname, "..", "dist", "public"),
          path.resolve(process.cwd(), "dist", "public"),
        ]
      : [
          path.resolve(__dirname, "..", "dist", "public"),
          path.resolve(process.cwd(), "dist", "public"),
          path.resolve(__dirname, "public"),
        ];

  return candidates.find(candidate =>
    fs.existsSync(path.join(candidate, "index.html"))
  );
}

function getSessionOrRespond(
  sessionId: string,
  res: Response
): CheckoutSession | undefined {
  const session = checkoutSessions.get(sessionId);
  if (!session) {
    res.status(404).json({ error: "checkout session not found" });
    return undefined;
  }
  return session;
}

function parseMethod(rawValue: unknown): PaymentMethod {
  if (typeof rawValue === "string" && isPaymentMethod(rawValue)) {
    return rawValue;
  }
  return "card";
}

async function startServer() {
  const app = express();
  const server = createServer(app);

  const PORT = Number.parseInt(process.env.PORT ?? "4242", 10) || 4242;
  const CHECKOUT_FAILURE_RATE = parseRate("CHECKOUT_FAILURE_RATE", 0.1);
  const CHECKOUT_DELAY_MS = parseDelayMs("CHECKOUT_DELAY_MS", 250);
  const REQUIRE_3DS_RATE = parseRate("REQUIRE_3DS_RATE", 0.3);
  const BASE_URL = process.env.BASE_URL ?? "http://localhost:4242";
  const allowedOrigins = resolveOrigins();

  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      console.log(
        `${req.method} ${req.path} ${res.statusCode} ${durationMs.toFixed(1)}ms`
      );
    });
    next();
  });

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error(`Origin ${origin} is not allowed by CORS`));
      },
      credentials: true,
    })
  );

  app.use(express.json());

  app.get("/api/plans", async (_req, res) => {
    await sleep(CHECKOUT_DELAY_MS);
    res.json(PLANS);
  });

  app.post("/api/checkout/start", async (req, res) => {
    const body = req.body as {
      planId?: string;
      email?: string;
      returnPath?: string;
    };
    const plan = body?.planId ? getPlan(body.planId) : undefined;

    if (!plan) {
      res.status(400).json({ error: "invalid planId" });
      return;
    }

    const sessionId = createId("checkout");
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();

    const session: CheckoutSession = {
      id: sessionId,
      planId: plan.id,
      email: typeof body.email === "string" ? body.email : undefined,
      returnPath:
        typeof body.returnPath === "string" ? body.returnPath : undefined,
      status: "created",
      createdAt: new Date().toISOString(),
      expiresAt,
      billingSubmitted: false,
    };

    checkoutSessions.set(sessionId, session);
    await sleep(CHECKOUT_DELAY_MS);

    res.json({
      sessionId,
      checkoutPath: `/checkout/${sessionId}`,
      expiresAt,
    });
  });

  app.post("/api/billing/submit", async (req, res) => {
    const body = req.body as {
      sessionId?: string;
      billingDetails?: Partial<BillingDetails>;
    };

    if (!body?.sessionId) {
      res.status(400).json({ error: "sessionId is required" });
      return;
    }

    const session = getSessionOrRespond(body.sessionId, res);
    if (!session) return;

    const billingDetails = body.billingDetails;
    if (
      !billingDetails ||
      typeof billingDetails.name !== "string" ||
      typeof billingDetails.address !== "string" ||
      typeof billingDetails.country !== "string"
    ) {
      res
        .status(400)
        .json({ error: "billingDetails {name,address,country} are required" });
      return;
    }

    session.billingDetails = {
      name: billingDetails.name,
      address: billingDetails.address,
      country: billingDetails.country,
    };
    session.billingSubmitted = true;
    session.status = "billing_submitted";

    await sleep(CHECKOUT_DELAY_MS);
    res.json({
      sessionId: session.id,
      billingSubmitted: true,
      status: session.status,
      nextPath: `/payment/${session.id}`,
    });
  });

  app.post("/api/payment/intent", async (req, res) => {
    const body = req.body as {
      sessionId?: string;
      method?: string;
      amount?: number;
    };

    if (!body?.sessionId) {
      res.status(400).json({ error: "sessionId is required" });
      return;
    }

    const session = getSessionOrRespond(body.sessionId, res);
    if (!session) return;

    if (!body.method || !isPaymentMethod(body.method)) {
      res.status(400).json({ error: "method must be card|paypal|stripe" });
      return;
    }

    const plan = getPlan(session.planId);
    if (!plan) {
      res.status(400).json({ error: "plan is invalid for session" });
      return;
    }

    const amount =
      typeof body.amount === "number" && Number.isFinite(body.amount)
        ? body.amount
        : plan.price;
    const paymentIntentId = createId("pi");
    const requires3ds =
      (body.method === "card" || body.method === "stripe") &&
      Math.random() < REQUIRE_3DS_RATE;

    const paymentIntent: PaymentIntent = {
      id: paymentIntentId,
      sessionId: session.id,
      method: body.method,
      amount,
      clientSecret: `${paymentIntentId}_secret_${createId("client")}`,
      requires3ds,
      status: requires3ds ? "requires_3ds" : "succeeded",
      createdAt: new Date().toISOString(),
    };

    paymentIntents.set(paymentIntentId, paymentIntent);

    session.paymentMethod = body.method;
    session.paymentIntentId = paymentIntentId;
    session.requires3ds = requires3ds;
    session.status = requires3ds ? "requires_3ds" : "payment_authorized";

    const nextPath = requires3ds
      ? `/3ds/${session.id}`
      : `/confirm/${session.id}`;

    await sleep(CHECKOUT_DELAY_MS);
    res.json({
      paymentIntentId,
      clientSecret: paymentIntent.clientSecret,
      requires3ds,
      nextPath,
    });
  });

  app.post("/api/3ds/complete", async (req, res) => {
    const body = req.body as {
      sessionId?: string;
      result?: string;
    };

    if (!body?.sessionId || !body.result || !isThreeDSResult(body.result)) {
      res
        .status(400)
        .json({ error: "sessionId and result(success|fail) are required" });
      return;
    }

    const session = getSessionOrRespond(body.sessionId, res);
    if (!session) return;

    if (session.paymentIntentId) {
      const paymentIntent = paymentIntents.get(session.paymentIntentId);
      if (paymentIntent) {
        paymentIntent.status =
          body.result === "success" ? "succeeded" : "failed";
      }
    }

    if (body.result === "success") {
      session.status = "3ds_passed";
      await sleep(CHECKOUT_DELAY_MS);
      res.json({
        sessionId: session.id,
        result: body.result,
        nextPath: `/confirm/${session.id}`,
      });
      return;
    }

    session.status = "3ds_failed";
    await sleep(CHECKOUT_DELAY_MS);
    res.json({
      sessionId: session.id,
      result: body.result,
      nextPath: `/fail/${session.id}`,
    });
  });

  app.post("/api/checkout/confirm", async (req, res) => {
    const body = req.body as { sessionId?: string };

    if (!body?.sessionId) {
      res.status(400).json({ error: "sessionId is required" });
      return;
    }

    const session = getSessionOrRespond(body.sessionId, res);
    if (!session) return;

    if (session.orderId) {
      const existingOrder = orders.get(session.orderId);
      if (existingOrder) {
        await sleep(CHECKOUT_DELAY_MS);
        res.json({
          orderId: existingOrder.id,
          status: existingOrder.status,
          redirectPath:
            existingOrder.status === "confirmed"
              ? `/confirm/${session.id}?orderId=${existingOrder.id}&step=order-confirm`
              : `/fail/${session.id}?orderId=${existingOrder.id}&step=order-confirm`,
        });
        return;
      }
    }

    const plan = getPlan(session.planId);
    if (!plan) {
      res.status(400).json({ error: "invalid session plan" });
      return;
    }

    const shouldFail =
      session.status === "3ds_failed" || Math.random() < CHECKOUT_FAILURE_RATE;
    const orderStatus: OrderStatus = shouldFail ? "failed" : "confirmed";
    const orderId = createId("order");
    const confirmPath = `/confirm/${session.id}?orderId=${orderId}&step=order-confirm`;

    const order: OrderRecord = {
      id: orderId,
      sessionId: session.id,
      planId: session.planId,
      email: session.email,
      amount: plan.price,
      currency: plan.currency,
      paymentMethod: session.paymentMethod,
      paymentIntentId: session.paymentIntentId,
      status: orderStatus,
      createdAt: new Date().toISOString(),
      confirmPath,
    };

    orders.set(orderId, order);

    session.orderId = orderId;
    session.status =
      orderStatus === "confirmed" ? "confirmed" : "payment_failed";

    if (session.paymentIntentId) {
      const paymentIntent = paymentIntents.get(session.paymentIntentId);
      if (paymentIntent) {
        paymentIntent.status =
          orderStatus === "confirmed" ? "succeeded" : "failed";
      }
    }

    await sleep(CHECKOUT_DELAY_MS);

    const redirectPath =
      orderStatus === "confirmed"
        ? confirmPath
        : `/fail/${session.id}?orderId=${orderId}&step=order-confirm`;

    res.json({
      orderId,
      status: orderStatus,
      redirectPath,
    });
  });

  app.get("/api/order/:orderId", (req, res) => {
    const { orderId } = req.params;
    const order = orders.get(orderId);

    if (!order) {
      res.status(404).json({ error: "order not found" });
      return;
    }

    res.json(order);
  });

  app.post("/api/webhooks/stripe", async (req, res) => {
    const payload = req.body as {
      type?: string;
      data?: { object?: Record<string, unknown> };
      paymentIntentId?: string;
      orderId?: string;
    };

    console.log("[stripe webhook]", JSON.stringify(payload));

    const eventType =
      typeof payload?.type === "string" ? payload.type : "stripe.test.event";
    const object = payload?.data?.object;

    const ids = new Set<string>();
    if (typeof payload.paymentIntentId === "string")
      ids.add(payload.paymentIntentId);
    if (typeof object?.id === "string" && object.id.startsWith("pi_"))
      ids.add(object.id);
    if (typeof object?.payment_intent === "string")
      ids.add(object.payment_intent);

    const successLike = /succeeded|success|paid/i.test(eventType);
    const failureLike = /failed|failure|declined/i.test(eventType);

    let updatedPayments = 0;
    let updatedOrders = 0;
    let updatedSessions = 0;

    ids.forEach(intentId => {
      const intent = paymentIntents.get(intentId);
      if (!intent) return;

      if (successLike) intent.status = "succeeded";
      if (failureLike) intent.status = "failed";
      updatedPayments += 1;

      const session = checkoutSessions.get(intent.sessionId);
      if (session) {
        if (successLike) session.status = "payment_authorized";
        if (failureLike) session.status = "payment_failed";
        updatedSessions += 1;

        if (session.orderId) {
          const order = orders.get(session.orderId);
          if (order) {
            if (successLike) order.status = "confirmed";
            if (failureLike) order.status = "failed";
            updatedOrders += 1;
          }
        }
      }
    });

    const metadataOrderId =
      typeof object?.metadata === "object" &&
      object.metadata !== null &&
      "orderId" in object.metadata &&
      typeof (object.metadata as { orderId?: unknown }).orderId === "string"
        ? (object.metadata as { orderId: string }).orderId
        : undefined;

    const directOrderId =
      typeof payload.orderId === "string" ? payload.orderId : metadataOrderId;

    if (directOrderId) {
      const order = orders.get(directOrderId);
      if (order) {
        if (successLike) order.status = "confirmed";
        if (failureLike) order.status = "failed";
        updatedOrders += 1;
      }
    }

    await sleep(CHECKOUT_DELAY_MS);
    res.json({
      received: true,
      provider: "stripe",
      eventType,
      updates: {
        paymentIntents: updatedPayments,
        sessions: updatedSessions,
        orders: updatedOrders,
      },
    });
  });

  app.get("/checkout/start", (_req, res) => {
    res.type("html").send(renderCheckoutStartPage());
  });

  app.get("/checkout/:sessionId", (req, res) => {
    const session = checkoutSessions.get(req.params.sessionId);
    if (!session) {
      res
        .status(404)
        .type("html")
        .send(renderMissingSessionPage(req.params.sessionId));
      return;
    }

    const plan = getPlan(session.planId);
    if (!plan) {
      res
        .status(500)
        .type("html")
        .send(
          renderPage("Checkout Error", "<h1>Invalid plan for session.</h1>")
        );
      return;
    }

    res.type("html").send(renderCheckoutSessionPage(session, plan));
  });

  app.get("/billing/:sessionId", (req, res) => {
    const session = checkoutSessions.get(req.params.sessionId);
    if (!session) {
      res
        .status(404)
        .type("html")
        .send(renderMissingSessionPage(req.params.sessionId));
      return;
    }

    res.type("html").send(renderBillingPage(session));
  });

  app.get("/payment/:sessionId", (req, res) => {
    const session = checkoutSessions.get(req.params.sessionId);
    if (!session) {
      res
        .status(404)
        .type("html")
        .send(renderMissingSessionPage(req.params.sessionId));
      return;
    }

    const queryMethod =
      typeof req.query.method === "string" ? req.query.method : undefined;
    const method =
      queryMethod && isPaymentMethod(queryMethod)
        ? queryMethod
        : parseMethod(session.paymentMethod);

    res.type("html").send(renderPaymentPage(session, method));
  });

  app.get("/3ds/:sessionId", (req, res) => {
    const session = checkoutSessions.get(req.params.sessionId);
    if (!session) {
      res
        .status(404)
        .type("html")
        .send(renderMissingSessionPage(req.params.sessionId));
      return;
    }

    res.type("html").send(renderThreeDSPage(session));
  });

  app.get("/confirm/:sessionId", (req, res) => {
    const session = checkoutSessions.get(req.params.sessionId);
    if (!session) {
      res
        .status(404)
        .type("html")
        .send(renderMissingSessionPage(req.params.sessionId));
      return;
    }

    res.type("html").send(renderConfirmPage(session));
  });

  app.get("/fail/:sessionId", (req, res) => {
    const sessionId = req.params.sessionId;
    res.type("html").send(renderFailPage(sessionId));
  });

  const staticPath = resolveStaticPath();
  if (staticPath) {
    app.use(express.static(staticPath));
  }

  app.get("*", (_req, res) => {
    if (staticPath) {
      res.sendFile(path.join(staticPath, "index.html"));
      return;
    }

    res.status(404).json({
      error: "route not found",
      message:
        "No static SPA build found. Run frontend dev server on :3000 and proxy checkout/api routes.",
      baseUrl: BASE_URL,
    });
  });

  server.listen(PORT, () => {
    console.log(
      `Checkout simulation server running on ${BASE_URL} (listening on port ${PORT})`
    );
    console.log(`CORS origins: ${allowedOrigins.join(", ")}`);
    console.log(
      `Simulation defaults -> CHECKOUT_FAILURE_RATE=${CHECKOUT_FAILURE_RATE}, CHECKOUT_DELAY_MS=${CHECKOUT_DELAY_MS}, REQUIRE_3DS_RATE=${REQUIRE_3DS_RATE}`
    );
  });
}

startServer().catch(error => {
  console.error("Failed to start server", error);
  process.exit(1);
});
