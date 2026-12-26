import { vi } from 'vitest';
import { requireJson } from '../../src/middlewares/json.js';

function fakeRes() {
  return {
    statusCode: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  };
}

describe('requireJson middleware', () => {
  test('CART-MW-001: aceita application/json e bloqueia demais Content-Types com 415', () => {
    const acceptedRes = fakeRes();
    const acceptedNext = vi.fn();
    const acceptedReq = { is: vi.fn(() => 'application/json') };

    requireJson(acceptedReq, acceptedRes, acceptedNext);

    expect(acceptedReq.is).toHaveBeenCalledWith('application/json');
    expect(acceptedNext).toHaveBeenCalledTimes(1);
    expect(acceptedRes.statusCode).toBeNull();

    for (const result of [false, null, undefined]) {
      const res = fakeRes();
      const next = vi.fn();
      requireJson({ is: vi.fn(() => result) }, res, next);

      expect(res.statusCode).toBe(415);
      expect(next).not.toHaveBeenCalled();
    }
  });
});
