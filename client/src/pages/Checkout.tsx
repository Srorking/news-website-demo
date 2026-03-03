import { confirmCheckout, postSdkEvent, startCheckout } from "@/lib/backend";
import Layout from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useState } from "react";
import { useLocation } from "wouter";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

const PLAN_PRICING = {
  monthly: { amount: 9.99, currency: "USD" },
  yearly: { amount: 99.99, currency: "USD" },
} as const;

type BillingPlan = keyof typeof PLAN_PRICING;

function parsePlan(value: string | null): BillingPlan {
  return value === "yearly" ? "yearly" : "monthly";
}

function getCardToken(cardNumber: string): string {
  const lastFour = cardNumber.replaceAll(" ", "").slice(-4);
  return `tok_${lastFour || "test"}`;
}

export default function Checkout() {
  const [, setLocation] = useLocation();
  const searchParams = new URLSearchParams(window.location.search);
  const initialPlan = parsePlan(searchParams.get("plan"));

  const [step, setStep] = useState(1);
  const [plan, setPlan] = useState<BillingPlan>(initialPlan);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [cvc, setCvc] = useState("");
  const [simulate3ds, setSimulate3ds] = useState(false);
  const [checkoutId, setCheckoutId] = useState<string | null>(null);
  const [threeDsRedirectUrl, setThreeDsRedirectUrl] = useState<string | null>(
    null
  );
  const [backendStatus, setBackendStatus] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  async function trackEvent(type: string, extra: Record<string, unknown>) {
    try {
      await postSdkEvent({
        type,
        timestamp: new Date().toISOString(),
        plan,
        ...extra,
      });
    } catch {
      // Event tracking is best-effort for local simulation.
    }
  }

  async function processCheckout(is3dsCompletion: boolean) {
    setError("");
    setIsLoading(true);

    try {
      let activeCheckoutId = checkoutId;
      if (!activeCheckoutId) {
        const pricing = PLAN_PRICING[plan];
        const created = await startCheckout({
          amount: pricing.amount,
          currency: pricing.currency,
        });

        activeCheckoutId = created.checkoutId;
        setCheckoutId(created.checkoutId);
        setBackendStatus(`Checkout created: ${created.checkoutId}`);

        await trackEvent("checkout_start", {
          checkoutId: created.checkoutId,
          amount: created.amount,
          currency: created.currency,
          status: created.status,
        });
      }

      const confirmed = await confirmCheckout({
        checkoutId: activeCheckoutId,
        cardToken: getCardToken(cardNumber),
        simulate3ds: is3dsCompletion ? false : simulate3ds,
      });

      await trackEvent("checkout_confirm", {
        checkoutId: activeCheckoutId,
        status: confirmed.status,
      });

      if (confirmed.status === "requires_3ds") {
        setThreeDsRedirectUrl(confirmed.redirectUrl ?? null);
        setBackendStatus(
          "3DS verification is required before payment can complete."
        );
        return;
      }

      setThreeDsRedirectUrl(null);

      if (confirmed.status === "failed") {
        setBackendStatus("Payment failed in simulation.");
        setError("Payment failed. Try again or toggle 3DS simulation.");
        return;
      }

      setBackendStatus("Payment confirmed.");
      setStep(4);
    } catch (caughtError) {
      const message =
        caughtError instanceof Error
          ? caughtError.message
          : "Checkout request failed.";

      setError(message);
      setBackendStatus("Backend request failed.");

      await trackEvent("checkout_error", {
        checkoutId,
        message,
      });
    } finally {
      setIsLoading(false);
    }
  }

  const handleNext = () => {
    setError("");

    if (step === 1) {
      if (!email || !email.includes("@")) {
        setError("Please enter a valid email address.");
        return;
      }

      if (!password || password.length < 6) {
        setError("Password must be at least 6 characters.");
        return;
      }

      void trackEvent("checkout_step", { step: "account_complete" });
      setStep(2);
      return;
    }

    if (step === 2) {
      void trackEvent("checkout_step", { step: "plan_selected", plan });
      setStep(3);
      return;
    }

    if (!cardNumber || cardNumber.replaceAll(" ", "").length < 16) {
      setError("Please enter a valid card number.");
      return;
    }

    if (!expiry || !cvc) {
      setError("Please complete all payment fields.");
      return;
    }

    void processCheckout(false);
  };

  const handleBack = () => {
    if (step <= 1) {
      return;
    }

    setError("");

    if (step === 3) {
      setThreeDsRedirectUrl(null);
    }

    setStep(current => current - 1);
  };

  const handlePlanChange = (value: string) => {
    const nextPlan = value === "yearly" ? "yearly" : "monthly";
    setPlan(nextPlan);
    setCheckoutId(null);
    setThreeDsRedirectUrl(null);
    setBackendStatus("");
  };

  const handlePrimaryAction = () => {
    if (step === 3 && threeDsRedirectUrl) {
      void processCheckout(true);
      return;
    }

    handleNext();
  };

  return (
    <Layout>
      <div className="container mx-auto py-12 max-w-2xl">
        {/* Progress Bar */}
        <div className="flex justify-between mb-12 relative">
          <div className="absolute top-1/2 left-0 w-full h-0.5 bg-muted -z-10" />
          {[1, 2, 3, 4].map(s => (
            <div
              key={s}
              className={`flex flex-col items-center gap-2 bg-background px-2 ${s <= step ? "text-primary" : "text-muted-foreground"}`}
            >
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center border-2 font-bold text-sm ${s <= step ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground bg-background"}`}
              >
                {s < step ? <CheckCircle2 className="w-5 h-5" /> : s}
              </div>
              <span className="text-xs font-bold uppercase tracking-wider hidden sm:block">
                {s === 1
                  ? "Account"
                  : s === 2
                    ? "Plan"
                    : s === 3
                      ? "Payment"
                      : "Done"}
              </span>
            </div>
          ))}
        </div>

        <div className="bg-card border border-border p-8 shadow-sm">
          {step === 1 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <h2 className="font-serif text-2xl font-bold">
                Create your account
              </h2>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="password">Password</Label>
                  <Input
                    id="password"
                    type="password"
                    placeholder="Create a password"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                  />
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <h2 className="font-serif text-2xl font-bold">
                Select your plan
              </h2>
              <RadioGroup
                value={plan}
                onValueChange={handlePlanChange}
                className="space-y-4"
              >
                <div
                  className={`flex items-center justify-between p-4 border-2 rounded-lg cursor-pointer hover:bg-muted/50 ${plan === "monthly" ? "border-primary bg-muted/30" : "border-border"}`}
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="monthly" id="monthly" />
                    <Label htmlFor="monthly" className="cursor-pointer">
                      <span className="block font-bold text-lg">Monthly</span>
                      <span className="block text-sm text-muted-foreground">
                        Billed monthly, cancel anytime
                      </span>
                    </Label>
                  </div>
                  <span className="font-serif font-bold text-xl">$9.99</span>
                </div>

                <div
                  className={`flex items-center justify-between p-4 border-2 rounded-lg cursor-pointer hover:bg-muted/50 ${plan === "yearly" ? "border-primary bg-muted/30" : "border-border"}`}
                >
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="yearly" id="yearly" />
                    <Label htmlFor="yearly" className="cursor-pointer">
                      <span className="block font-bold text-lg">Yearly</span>
                      <span className="block text-sm text-muted-foreground">
                        Billed annually, save 17%
                      </span>
                    </Label>
                  </div>
                  <span className="font-serif font-bold text-xl">$99.99</span>
                </div>
              </RadioGroup>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4">
              <h2 className="font-serif text-2xl font-bold">Payment Details</h2>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="card">Card Number</Label>
                  <Input
                    id="card"
                    placeholder="0000 0000 0000 0000"
                    value={cardNumber}
                    onChange={e => setCardNumber(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="expiry">Expiry Date</Label>
                    <Input
                      id="expiry"
                      placeholder="MM/YY"
                      value={expiry}
                      onChange={e => setExpiry(e.target.value)}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="cvc">CVC</Label>
                    <Input
                      id="cvc"
                      placeholder="123"
                      value={cvc}
                      onChange={e => setCvc(e.target.value)}
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={simulate3ds}
                    onChange={event => setSimulate3ds(event.target.checked)}
                    disabled={isLoading || Boolean(threeDsRedirectUrl)}
                  />
                  Simulate 3DS challenge on first confirm
                </label>
                {backendStatus && (
                  <p className="text-sm text-muted-foreground">
                    {backendStatus}
                  </p>
                )}
                {threeDsRedirectUrl && (
                  <p className="text-sm text-primary">
                    3DS required. Redirect URL:{" "}
                    <code>{threeDsRedirectUrl}</code>
                  </p>
                )}
              </div>
            </div>
          )}

          {step === 4 && (
            <div className="text-center space-y-6 py-8 animate-in fade-in zoom-in-95">
              <div className="w-16 h-16 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div>
                <h2 className="font-serif text-3xl font-bold mb-2">
                  Welcome Aboard!
                </h2>
                <p className="text-muted-foreground">
                  Your subscription has been confirmed. You now have unlimited
                  access.
                </p>
              </div>
              <Button
                onClick={() => setLocation("/")}
                size="lg"
                className="w-full font-bold uppercase tracking-wider"
              >
                Start Reading
              </Button>
            </div>
          )}

          {/* Error Message */}
          {error && (
            <div className="mt-6 p-3 bg-destructive/10 text-destructive flex items-center gap-2 text-sm font-medium rounded-md">
              <AlertCircle className="w-4 h-4" />
              {error}
            </div>
          )}

          {/* Navigation Buttons */}
          {step < 4 && (
            <div className="mt-8 flex justify-between pt-6 border-t border-border">
              {step > 1 ? (
                <Button
                  variant="ghost"
                  onClick={handleBack}
                  disabled={isLoading}
                >
                  Back
                </Button>
              ) : (
                <Button
                  variant="ghost"
                  onClick={() => setLocation("/subscribe")}
                  disabled={isLoading}
                >
                  Cancel
                </Button>
              )}

              <Button
                onClick={handlePrimaryAction}
                disabled={isLoading}
                className="min-w-[140px]"
              >
                {isLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : step === 3 && threeDsRedirectUrl ? (
                  "Complete 3DS"
                ) : step === 3 ? (
                  "Pay Now"
                ) : (
                  "Next"
                )}
              </Button>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
