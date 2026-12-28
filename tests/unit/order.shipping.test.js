import { calculateShipping } from '../../src/modules/orders/order.service.js';

describe('order shipping', () => {
  test('ORDER-SHIPPING-001: calculateShipping retorna frete fixo "0.00"', async () => {
    const shipping = await calculateShipping({
      address: 'Rua das Flores, 123',
      city: 'São Paulo',
      state: 'SP',
      zipCode: '01001-000',
      complement: 'Apto 1',
    });

    expect(shipping).toBe('0.00');
  });
});
