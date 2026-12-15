interface StripePaymentElementMountOptions {
  appearance: Record<string, unknown>;
  clientSecret: string;
  mountPoint: HTMLElement;
  onChange?: (event: { complete?: boolean; empty?: boolean }) => void;
  onReady?: () => void;
  stripe: any;
}

interface MountedStripePaymentHandle {
  elements: any;
  paymentElement: any;
  unmount: () => void;
}

function getCountryCodeFromNavigator(): string {
  const userLang = (typeof navigator !== 'undefined' && navigator.language) || 'en-US';
  const detectedCountry = (userLang.includes('-') ? userLang.split('-')[1] : 'US').toUpperCase();
  return detectedCountry.length === 2 ? detectedCountry : 'US';
}

function mountStripePaymentElement(options: StripePaymentElementMountOptions): MountedStripePaymentHandle {
  const elements = options.stripe.elements({
    appearance: options.appearance,
    clientSecret: options.clientSecret,
  });

  const paymentElement = elements.create('payment', {
    fields: {
      billingDetails: {
        address: { country: 'never' },
      },
    },
    terms: { card: 'never' },
    wallets: {
      applePay: 'never',
      googlePay: 'never',
      link: 'never',
    },
  });

  paymentElement.mount(options.mountPoint);

  if (options.onReady) {
    paymentElement.on('ready', options.onReady);
  }
  if (options.onChange) {
    paymentElement.on('change', options.onChange);
  }

  return {
    elements,
    paymentElement,
    unmount: () => {
      try {
        paymentElement.unmount();
      } catch {}
    },
  };
}

async function confirmStripePaymentElement(options: {
  elements: any;
  returnUrl: string;
  stripe: any;
}): Promise<{ error?: { message?: string }; paymentIntent?: { id: string; status: string } }> {
  return options.stripe.confirmPayment({
    confirmParams: {
      payment_method_data: {
        billing_details: {
          address: {
            country: getCountryCodeFromNavigator(),
          },
        },
      },
      return_url: options.returnUrl,
    },
    elements: options.elements,
    redirect: 'if_required',
  });
}

function extractRedirectPaymentIntentId(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const pi = params.get('payment_intent');
  const status = params.get('redirect_status');
  if (!pi) return null;
  if (status && status !== 'succeeded' && status !== 'processing') {
    return null;
  }
  return pi;
}

export {
  confirmStripePaymentElement,
  extractRedirectPaymentIntentId,
  getCountryCodeFromNavigator,
  mountStripePaymentElement
};

export type {
  MountedStripePaymentHandle,
  StripePaymentElementMountOptions
};
