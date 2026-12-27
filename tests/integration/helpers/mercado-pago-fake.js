import { vi } from 'vitest';

export const mercadoPagoMock = {
  createPreference: vi.fn(),
  getPayment: vi.fn(),
  validateWebhookSignature: vi.fn(),
};

export function resetMercadoPagoMock() {
  mercadoPagoMock.createPreference.mockReset();
  mercadoPagoMock.getPayment.mockReset();
  mercadoPagoMock.validateWebhookSignature.mockReset();

  mercadoPagoMock.createPreference.mockImplementation(async ({ order }) => ({
    preferenceId: `pref-${order.id}`,
    initPoint: `https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=pref-${order.id}`,
  }));

  mercadoPagoMock.validateWebhookSignature.mockReturnValue(true);
}

export function createPreference(...args) {
  return mercadoPagoMock.createPreference(...args);
}

export function getPayment(...args) {
  return mercadoPagoMock.getPayment(...args);
}

export function validateWebhookSignature(...args) {
  return mercadoPagoMock.validateWebhookSignature(...args);
}

resetMercadoPagoMock();
