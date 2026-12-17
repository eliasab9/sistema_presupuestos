import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  sanitizeForFileName,
  buildBudgetFileName,
  ensurePdfFileName,
  mergeAutoFileName,
  replaceBudgetNumberInFileName,
  resolveAttachment,
  validateFileName,
  buildDrivePath,
} from '../file-builder';
import type { Budget } from '@/types/budget';
import type { DriveDestination } from '@/types/delivery';

// Minimal Budget fixture — only fields used by file-builder
function makeBudget(overrides: { customerName?: string; number?: string } = {}): Budget {
  return {
    id: 'test-id',
    companyId: 'bemec',
    customer: { name: overrides.customerName ?? 'ACME Corp', email: '' },
    meta: { number: overrides.number ?? '123', date: '01/01/2026' },
    equipment: { type: 'motor_electrico', power: 10, quantity: 1 },
  } as unknown as Budget;
}

function makeDestination(overrides: Partial<DriveDestination> = {}): DriveDestination {
  return {
    rootFolder: '',
    rootFolderName: '',
    customPath: '',
    createIfNotExists: true,
    ...overrides,
  };
}

// ─── sanitizeForFileName ────────────────────────────────────────────────────

describe('sanitizeForFileName', () => {
  it('removes accents', () => {
    expect(sanitizeForFileName('Córdoba')).toBe('Cordoba');
  });

  it('removes special characters', () => {
    expect(sanitizeForFileName('file@name!')).toBe('filename');
  });

  it('replaces spaces with underscores', () => {
    expect(sanitizeForFileName('hello world')).toBe('hello_world');
  });

  it('collapses multiple spaces into one underscore', () => {
    expect(sanitizeForFileName('a  b   c')).toBe('a_b_c');
  });

  it('returns empty string for empty input', () => {
    expect(sanitizeForFileName('')).toBe('');
  });

  it('handles mixed accented and special chars', () => {
    expect(sanitizeForFileName('Señor García & Cía')).toBe('Senor_Garcia_Cia');
  });
});

// ─── buildBudgetFileName ───────────────────────────────────────────────────

describe('buildBudgetFileName', () => {
  beforeEach(() => {
    // Fix "today" to 2026-03-15 so the date part is deterministic
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds correct PDF file name', () => {
    const budget = makeBudget({ customerName: 'ACME Corp', number: '945' });
    expect(buildBudgetFileName(budget, 'pdf')).toBe('ACME_cot 945_15-03-26.pdf');
  });

  it('builds correct DOCX file name', () => {
    const budget = makeBudget({ customerName: 'ACME Corp', number: '945' });
    expect(buildBudgetFileName(budget, 'docx')).toBe('ACME_cot 945_15-03-26.docx');
  });

  it('uses first word of customer name only', () => {
    const budget = makeBudget({ customerName: 'Empresa Larga de Argentina', number: '1' });
    expect(buildBudgetFileName(budget, 'pdf')).toMatch(/^EMPRESA_/);
  });

  it('falls back to CLIENTE when customer name is empty', () => {
    const budget = makeBudget({ customerName: '', number: '1' });
    expect(buildBudgetFileName(budget, 'pdf')).toMatch(/^CLIENTE_/);
  });

  it('truncates client part to 20 chars', () => {
    const budget = makeBudget({ customerName: 'Averylongnamethatexceedstwentycharacters', number: '1' });
    const fileName = buildBudgetFileName(budget, 'pdf');
    const clientPart = fileName.split('_')[0];
    expect(clientPart.length).toBeLessThanOrEqual(20);
  });

  it('uses cot 0 when budget number is empty', () => {
    const budget = makeBudget({ number: '' });
    expect(buildBudgetFileName(budget, 'pdf')).toContain('cot 0');
  });

  it('removes accents from customer name', () => {
    const budget = makeBudget({ customerName: 'Córdoba Motores', number: '10' });
    expect(buildBudgetFileName(budget, 'pdf')).toMatch(/^CORDOBA_/);
  });
});

// ─── validateFileName ──────────────────────────────────────────────────────

describe('validateFileName', () => {
  it('accepts a valid file name', () => {
    expect(validateFileName('ACME_cot 945_15-03-26.pdf')).toEqual({ valid: true });
  });

  it('rejects empty string', () => {
    const result = validateFileName('');
    expect(result.valid).toBe(false);
    expect(result.error).toBeTruthy();
  });

  it('rejects names longer than 200 characters', () => {
    const result = validateFileName('a'.repeat(201));
    expect(result.valid).toBe(false);
  });

  it('rejects names with invalid characters', () => {
    expect(validateFileName('file<name>').valid).toBe(false);
    expect(validateFileName('path/name').valid).toBe(false);
    expect(validateFileName('name:ext').valid).toBe(false);
  });

  it('accepts names with dashes, underscores and dots', () => {
    expect(validateFileName('file_name-v2.pdf')).toEqual({ valid: true });
  });
});

// ─── buildDrivePath ────────────────────────────────────────────────────────

describe('buildDrivePath', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date('2026-03-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('devuelve la carpeta configurada', () => {
    const budget = makeBudget();
    const dest = makeDestination({ rootFolder: 'Presupuestos BEMEC' });
    expect(buildDrivePath(budget, dest)).toBe('Presupuestos BEMEC');
  });

  it('no arma subcarpetas por año ni por cliente', () => {
    const budget = makeBudget({ customerName: 'ACME Corp' });
    const dest = makeDestination({ rootFolder: 'Root' });
    expect(buildDrivePath(budget, dest)).toBe('Root');
  });

  it('cae al nombre por defecto de la empresa sin carpeta configurada', () => {
    const budget = makeBudget();
    expect(buildDrivePath(budget, makeDestination())).toBe('Presupuestos BEMEC');
  });

  it('uses customPath when provided', () => {
    const budget = makeBudget();
    const dest = makeDestination({ customPath: 'custom/override/path' });
    expect(buildDrivePath(budget, dest)).toBe('custom/override/path');
  });
});

// ─── El adjunto siempre sale como PDF ───────────────────────────────────────

describe('ensurePdfFileName', () => {
  it.each([
    ['CENCOSUD_cot 945_15-12-26.pdf', 'CENCOSUD_cot 945_15-12-26.pdf'],
    ['CENCOSUD OC 4500123', 'CENCOSUD OC 4500123.pdf'],
    ['CENCOSUD S.A.', 'CENCOSUD S.A.pdf'],
    ['CENCOSUD 15.12.26', 'CENCOSUD 15.12.26.pdf'],
    ['CENCOSUD.PDF', 'CENCOSUD.pdf'],
    // Nombres reales que le llegaron a Cencosud como Word.
    ['CENCOSUD_cot 11367_14-12-26.pdf- VEA 36', 'CENCOSUD_cot 11367_14-12-26- VEA 36.pdf'],
    ['CENCOSUD_cot 11337_16-11-26.pdf VEA GODOY CRUZ', 'CENCOSUD_cot 11337_16-11-26 VEA GODOY CRUZ.pdf'],
    ['CENCOSUD.pdf ', 'CENCOSUD.pdf'],
    ['CENCOSUD.docx', 'CENCOSUD.pdf'],
    ['CENCOSUD.docx.pdf', 'CENCOSUD.pdf'],
  ])('%s → %s', (input, expected) => {
    expect(ensurePdfFileName(input)).toBe(expected);
  });

  it('sin nombre devuelve vacío para que la validación lo rechace', () => {
    expect(ensurePdfFileName('  ')).toBe('');
    expect(ensurePdfFileName('.pdf')).toBe('');
  });
});

describe('resolveAttachment', () => {
  const pdf = new TextEncoder().encode('%PDF-1.3 contenido');

  it('un PDF con nombre sin extensión sale como PDF, no como Word', () => {
    expect(resolveAttachment('CENCOSUD OC 4500123', pdf)).toEqual({
      filename: 'CENCOSUD OC 4500123.pdf',
      contentType: 'application/pdf',
    });
  });

  it('no declara como PDF algo que no lo es', () => {
    const otro = new TextEncoder().encode('PK contenido');
    expect(resolveAttachment('nota.docx', otro)).toEqual({ filename: 'nota.docx' });
  });
});

// ─── replaceBudgetNumberInFileName ──────────────────────────────────────────

describe('replaceBudgetNumberInFileName', () => {
  it.each([
    // Conserva la sucursal agregada a mano.
    ['CENCOSUD_cot 11367_14-12-26- VEA 36.pdf', 'CENCOSUD_cot 11368_14-12-26- VEA 36.pdf'],
    ['CENCOSUD_cot 11367_14-12-26.pdf', 'CENCOSUD_cot 11368_14-12-26.pdf'],
    // El nombre puede traer un número más viejo que el del presupuesto.
    ['CENCOSUD_cot 11360_14-12-26.pdf', 'CENCOSUD_cot 11368_14-12-26.pdf'],
    ['CENCOSUD_cot 0_14-12-26.pdf', 'CENCOSUD_cot 11368_14-12-26.pdf'],
    // Sin `cot`: el número anterior suelto, nunca como parte de otro.
    ['VEA 36 - 11367.pdf', 'VEA 36 - 11368.pdf'],
    ['VEA 113670.pdf', 'VEA 113670.pdf'],
    // Nombre propio sin número: se respeta.
    ['Bomba VEA 36.pdf', 'Bomba VEA 36.pdf'],
    ['MASCOT 5.pdf', 'MASCOT 5.pdf'],
  ])('%s → %s', (input, expected) => {
    expect(replaceBudgetNumberInFileName(input, '11367', '11368')).toBe(expected);
  });

  it('sin número anterior no toca un nombre sin `cot`', () => {
    expect(replaceBudgetNumberInFileName('VEA 36.pdf', '', '11368')).toBe('VEA 36.pdf');
  });
});

// ─── mergeAutoFileName ──────────────────────────────────────────────────────

describe('mergeAutoFileName', () => {
  const PREV = 'CENCOSUD_cot 11367_14-12-26.pdf';
  const NEXT = 'CENCOSUD_cot 11368_15-12-26.pdf';

  it.each([
    ['sin editar', PREV, NEXT],
    ['vacío', '', NEXT],
    ['sucursal después del .pdf', 'CENCOSUD_cot 11367_14-12-26.pdf- VEA 36', 'CENCOSUD_cot 11368_15-12-26.pdf- VEA 36'],
    ['sucursal antes del .pdf', 'CENCOSUD_cot 11367_14-12-26 VEA 36.pdf', 'CENCOSUD_cot 11368_15-12-26 VEA 36.pdf'],
    ['sucursal en el medio', 'CENCOSUD VEA 36_cot 11367_14-12-26.pdf', 'CENCOSUD VEA 36_cot 11368_14-12-26.pdf'],
    ['nombre propio', 'Bomba VEA 36.pdf', 'Bomba VEA 36.pdf'],
  ])('%s', (_caso, current, expected) => {
    expect(mergeAutoFileName(current, PREV, NEXT)).toBe(expected);
  });

  it('no toca nada si el nombre automático no cambió', () => {
    const edited = 'CENCOSUD_cot 11367_14-12-26.pdf- VEA 36';
    expect(mergeAutoFileName(edited, PREV, PREV)).toBe(edited);
  });

  it('cuando llega el número, no confunde un 0 suelto con `cot 0`', () => {
    expect(mergeAutoFileName('VEA 0.pdf', 'CENCOSUD_cot 0_14-12-26.pdf', PREV)).toBe('VEA 0.pdf');
  });
});
