import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { DeliverySettings, GeneratedBudgetFile } from '@/types/delivery';
import { getDefaultDeliverySettings } from '@/types/delivery';
import type { WorkflowBudget } from '../workflow';

/**
 * El reintento de un paso fallado tenía dos agujeros:
 *
 * 1. Reintentaba con los datos del formulario, no con los del presupuesto que se
 *    generó: si la reserva había cambiado el número, el PDF se subía a Drive con
 *    el nombre del número viejo. Eso se arregla en el panel (pasa el
 *    `budgetToSend`/`effective` guardados), pero `retryWorkflowStep` tiene que
 *    usar lo que se le pasa y devolver los datos del paso, porque el reintento
 *    exitoso termina guardándose en la base y ahí hace falta el link de Drive.
 * 2. Marcaba todo el proceso como exitoso con que saliera bien SU paso: eso lo
 *    fija `isDeliveryComplete`.
 */

vi.mock('@/lib/document/export-pdf', () => ({
  exportToPDFBlob: vi.fn(),
}));
vi.mock('../google-drive', () => ({
  uploadFileToDrive: vi.fn(),
}));
vi.mock('../email-service', () => ({
  sendBudgetEmail: vi.fn(),
}));
vi.mock('../sheets-service', () => ({
  registerRepairBudgetInSheets: vi.fn(),
}));

const { uploadFileToDrive } = await import('../google-drive');
const { sendBudgetEmail } = await import('../email-service');
const { retryWorkflowStep, isDeliveryComplete } = await import('../workflow');

const budget = {
  id: 'b1',
  companyId: 'bemec',
  meta: { number: '7144' },
  customer: { name: 'Cliente SA', attention: 'Juan' },
} as unknown as WorkflowBudget;

const generatedFile = {
  id: 'f1',
  name: 'CLIENTE_pre 7144_01-08-26.pdf',
  format: 'pdf',
  blob: new Blob(['pdf']),
  size: 3,
  createdAt: '2026-08-01T00:00:00.000Z',
  budgetId: 'b1',
  budgetNumber: '7144',
} as GeneratedBudgetFile;

/** Los settings que armó el envío: el nombre lleva el número ya reservado. */
const settings: DeliverySettings = {
  ...getDefaultDeliverySettings(),
  fileName: 'CLIENTE_pre 7144_01-08-26.pdf',
  emailTo: 'cliente@ejemplo.com',
  emailSubject: 'Presupuesto 7144',
  emailBody: 'Adjunto.',
  driveDestination: {
    ...getDefaultDeliverySettings().driveDestination,
    rootFolder: 'folder-123',
  },
};

const steps = (over?: Partial<{
  generate: boolean;
  driveOk: boolean;
  driveSkipped: boolean;
  emailOk: boolean;
  emailSkipped: boolean;
}>) => ({
  generate: { success: over?.generate ?? true },
  sheets: { success: false },
  drive: { success: over?.driveOk ?? true, skipped: over?.driveSkipped ?? false },
  email: { success: over?.emailOk ?? true, skipped: over?.emailSkipped ?? false },
});

beforeEach(() => {
  vi.mocked(uploadFileToDrive).mockReset();
  vi.mocked(sendBudgetEmail).mockReset();
});

describe('retryWorkflowStep', () => {
  it('sube a Drive con el nombre de archivo que se le pasa, no con otro', async () => {
    vi.mocked(uploadFileToDrive).mockResolvedValue({
      success: true,
      fileId: 'drive-9',
      webViewLink: 'https://drive/9',
    });

    const result = await retryWorkflowStep('drive', budget, settings, generatedFile);

    expect(uploadFileToDrive).toHaveBeenCalledWith(
      generatedFile.blob,
      'CLIENTE_pre 7144_01-08-26.pdf',
      'folder-123'
    );
    // Sin esto, el reintento que completa el envío guardaba el presupuesto en la
    // base sin el link de Drive y el archivo no se podía reabrir del historial.
    expect(result).toEqual({
      success: true,
      error: undefined,
      fileId: 'drive-9',
      webViewLink: 'https://drive/9',
    });
  });

  it('el correo sale con .pdf aunque el nombre editado a mano no lo tenga', async () => {
    vi.mocked(sendBudgetEmail).mockResolvedValue({ success: true, messageId: 'm1' });

    await retryWorkflowStep(
      'email',
      budget,
      { ...settings, fileName: 'CENCOSUD OC 4500123' },
      generatedFile
    );

    expect(vi.mocked(sendBudgetEmail).mock.calls[0][4]).toEqual({
      name: 'CENCOSUD OC 4500123.pdf',
      content: generatedFile.blob,
    });
  });

  it('propaga el error de Drive sin datos de archivo', async () => {
    vi.mocked(uploadFileToDrive).mockResolvedValue({ success: false, error: 'sin permisos' });

    const result = await retryWorkflowStep('drive', budget, settings, generatedFile);

    expect(result.success).toBe(false);
    expect(result.error).toBe('sin permisos');
    expect(result.fileId).toBeUndefined();
  });

  it('devuelve el Message-ID del correo reenviado', async () => {
    vi.mocked(sendBudgetEmail).mockResolvedValue({ success: true, messageId: '<abc@bemec>' });

    const result = await retryWorkflowStep('email', budget, settings, generatedFile);

    expect(vi.mocked(sendBudgetEmail).mock.calls[0][0]).toBe('cliente@ejemplo.com');
    // El adjunto va con el nombre del envío, no con el que tenga el formulario.
    expect(vi.mocked(sendBudgetEmail).mock.calls[0][4]).toEqual({
      name: 'CLIENTE_pre 7144_01-08-26.pdf',
      content: generatedFile.blob,
    });
    expect(result).toEqual({ success: true, error: undefined, messageId: '<abc@bemec>' });
  });
});

describe('isDeliveryComplete', () => {
  it('es true con los tres pasos cumplidos', () => {
    expect(isDeliveryComplete(steps())).toBe(true);
  });

  it('cuenta como cumplido el paso omitido por configuración', () => {
    expect(isDeliveryComplete(steps({ driveOk: false, driveSkipped: true }))).toBe(true);
  });

  it('es false si todavía falla el otro paso', () => {
    // El caso del reintento: Drive salió, el correo sigue caído. Antes el panel
    // daba el envío por completado y archivaba el presupuesto.
    expect(isDeliveryComplete(steps({ emailOk: false }))).toBe(false);
  });

  it('es false si no se generó el archivo', () => {
    expect(isDeliveryComplete(steps({ generate: false }))).toBe(false);
  });

  it('ignora la planilla: es un registro interno', () => {
    // `sheets` va en false en todos los fixtures y aun así el envío se completa.
    expect(isDeliveryComplete(steps())).toBe(true);
  });
});
