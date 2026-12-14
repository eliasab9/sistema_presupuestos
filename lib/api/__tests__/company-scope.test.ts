import { describe, it, expect } from 'vitest';
import { companyIdFromQuery, companyIdRequired } from '../company-scope';

/**
 * El filtro por empresa de las rutas `[id]` arranca acá: lo que esta función
 * devuelva es lo que entra al WHERE. Si pasara cualquier string, el scope no
 * serviría de nada.
 */
describe('companyIdFromQuery', () => {
  it('acepta las dos empresas', () => {
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=bemec')).toBe('bemec');
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=bamore')).toBe('bamore');
  });

  it('rechaza una empresa que no existe', () => {
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=otra')).toBeNull();
  });

  it('rechaza cuando falta o viene vacía', () => {
    expect(companyIdFromQuery('http://x/api/budgets/1')).toBeNull();
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=')).toBeNull();
  });

  it('no deja pasar claves del prototipo de COMPANIES', () => {
    // Con `value in COMPANIES` esto habría devuelto 'toString' como empresa
    // válida y el WHERE habría filtrado por una empresa inexistente.
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=toString')).toBeNull();
    expect(companyIdFromQuery('http://x/api/budgets/1?companyId=constructor')).toBeNull();
  });

  it('no se confunde con otros parámetros', () => {
    expect(companyIdFromQuery('http://x/api/budgets/1?onlySent=true&companyId=bamore')).toBe(
      'bamore'
    );
  });
});

describe('companyIdRequired', () => {
  it('responde 400', () => {
    expect(companyIdRequired().status).toBe(400);
  });
});
