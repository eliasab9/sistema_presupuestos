// Budget delivery workflow orchestrator
// Coordinates workflow: 1) File generation -> 2) Drive upload -> 3) Email send

import type { Budget, CompanyId, BudgetMeta, Customer } from '@/types/budget';
import { COMPANIES } from '@/types/budget';

// Minimal budget fields used directly by the workflow orchestrator.
// Both Budget and NewEquipmentBudget satisfy this shape.
export interface WorkflowBudget {
  id: string;
  companyId: CompanyId;
  meta: BudgetMeta;
  customer: Partial<Customer>;
}
import type {
  DeliverySettings,
  DeliveryWorkflowState,
  DeliveryWorkflowResult,
  GeneratedBudgetFile,
  DeliveryStep,
} from '@/types/delivery';
import { createInitialWorkflowState } from '@/types/delivery';
import { exportToPDFBlob } from '@/lib/document/export-pdf';
import { uploadFileToDrive } from './google-drive';
import { sendBudgetEmail } from './email-service';
import { parseEmailList } from './email-builder';
import { ensurePdfFileName } from './file-builder';
import { registerRepairBudgetInSheets } from './sheets-service';

// Type for workflow progress callback
export type WorkflowProgressCallback = (state: DeliveryWorkflowState) => void;

// Optional adapters to override default file generation and sheets registration
export interface WorkflowAdapters {
  /** El formato siempre es 'pdf': el envío no admite otro. */
  generateFile?: (format: 'pdf') => Promise<Blob>;
  registerInSheets?: () => Promise<void>;
}

/**
 * Validate delivery settings before running workflow
 */
export function validateDeliverySettings(
  budget: WorkflowBudget,
  settings: DeliverySettings
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  // Validate file name
  if (!ensurePdfFileName(settings.fileName)) {
    errors.push('El nombre del archivo es requerido');
  }
  
  // Validate email settings if sending email
  if (settings.sendEmail) {
    if (!settings.emailTo) {
      errors.push('El email del destinatario es requerido para enviar');
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(settings.emailTo)) {
        errors.push('El formato del email no es válido');
      }
    }
    
    if (!settings.emailSubject) {
      errors.push('El asunto del email es requerido');
    }
    
    if (!settings.emailBody) {
      errors.push('El cuerpo del email es requerido');
    }
  }
  
  // Validate drive settings if saving to drive
  if (settings.saveToDrive) {
    if (!settings.driveDestination.rootFolder) {
      errors.push('La carpeta destino de Drive es requerida');
    }
  }
  
  // At least one action must be selected
  if (!settings.saveToDrive && !settings.sendEmail) {
    errors.push('Debe seleccionar al menos una acción (guardar en Drive o enviar por email)');
  }
  
  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * ¿Están cumplidos (o omitidos a propósito) los tres pasos del envío?
 *
 * La planilla queda afuera: es un registro interno y no define si el
 * presupuesto le llegó al cliente.
 *
 * Lo comparten el workflow y el reintento. El reintento lo necesita porque
 * marcaba el proceso como completo con que saliera bien SU paso: reintentar
 * Drive con el correo todavía fallado dejaba el presupuesto dado por enviado.
 */
export function isDeliveryComplete(steps: DeliveryWorkflowResult['steps']): boolean {
  return (
    steps.generate.success &&
    (steps.drive.success || steps.drive.skipped) &&
    (steps.email.success || steps.email.skipped)
  );
}

/**
 * Update a step in the workflow state
 */
function updateStep(
  state: DeliveryWorkflowState,
  stepId: 'generate' | 'drive' | 'email',
  updates: Partial<DeliveryStep>
): DeliveryWorkflowState {
  return {
    ...state,
    steps: {
      ...state.steps,
      [stepId]: {
        ...state.steps[stepId],
        ...updates,
      },
    },
  };
}

/**
 * Run the complete delivery workflow
 * Order: 1) Generate file -> 2) Save to Drive -> 3) Send email
 */
export async function runDeliveryWorkflow(
  budget: WorkflowBudget,
  requestedSettings: DeliverySettings,
  onProgress?: WorkflowProgressCallback,
  adapters?: WorkflowAdapters
): Promise<DeliveryWorkflowResult> {
  // El nombre es editable a mano: acá se asegura el `.pdf` para Drive y correo.
  const settings = {
    ...requestedSettings,
    fileName: ensurePdfFileName(requestedSettings.fileName),
  };
  let state = createInitialWorkflowState();
  state.isRunning = true;
  
  const notify = (newState: DeliveryWorkflowState) => {
    state = newState;
    onProgress?.(state);
  };
  
  // Initialize result
  const result: DeliveryWorkflowResult = {
    success: false,
    partialSuccess: false,
    steps: {
      generate: { success: false },
      sheets: { success: false },
      drive: { success: false, skipped: !settings.saveToDrive },
      email: { success: false, skipped: !settings.sendEmail },
    },
    generatedFile: null,
    summary: '',
  };
  
  try {
    // ========================================
    // STEP 1: Generate file
    // ========================================
    state = updateStep(state, 'generate', {
      status: 'running',
      startedAt: new Date().toISOString(),
    });
    state.currentStep = 'generate';
    notify(state);
    
    let fileBlob: Blob;
    try {
      // Siempre PDF: es el único formato que se le manda al cliente.
      fileBlob = adapters?.generateFile
        ? await adapters.generateFile('pdf')
        : await exportToPDFBlob(budget as Budget);

      const generatedFile: GeneratedBudgetFile = {
        id: `file_${Date.now()}`,
        name: settings.fileName,
        format: 'pdf',
        blob: fileBlob,
        size: fileBlob.size,
        createdAt: new Date().toISOString(),
        budgetId: budget.id,
        budgetNumber: budget.meta.number,
      };

      state.generatedFile = generatedFile;
      result.generatedFile = generatedFile;
      result.steps.generate.success = true;

      state = updateStep(state, 'generate', {
        status: 'success',
        completedAt: new Date().toISOString(),
        message: `Archivo generado: ${settings.fileName}`,
      });
      notify(state);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Error al generar el archivo';
      result.steps.generate.error = errorMessage;
      
      state = updateStep(state, 'generate', {
        status: 'error',
        completedAt: new Date().toISOString(),
        error: errorMessage,
      });
      notify(state);
      
      // Cannot continue without file
      result.summary = `Error en generación de archivo: ${errorMessage}`;
      state.isRunning = false;
      notify(state);
      return result;
    }

    // ========================================
    // STEP 2: Register in Google Sheets
    // ========================================
    // La planilla es un registro interno: si falla, el presupuesto igual tiene
    // que llegarle al cliente. El registro ahora lanza cuando la planilla lo
    // rechaza, así que NO puede compartir el try de generación: ahí abortaría
    // Drive y el correo, y encima le echaría la culpa al PDF.
    try {
      if (adapters?.registerInSheets) {
        await adapters.registerInSheets();
      } else {
        await registerRepairBudgetInSheets(budget as Budget);
      }
      result.steps.sheets.success = true;
    } catch (error) {
      result.steps.sheets.error =
        error instanceof Error ? error.message : 'Error al registrar en la planilla';
    }

    // ========================================
    // STEP 3: Save to Google Drive
    // ========================================
    if (settings.saveToDrive) {
      state = updateStep(state, 'drive', {
        status: 'running',
        startedAt: new Date().toISOString(),
      });
      state.currentStep = 'drive';
      notify(state);
      
      try {
        // Get the root Drive folder ID (from settings, falling back to company default)
        const company = COMPANIES[budget.companyId];
        const rootFolderId = settings.driveDestination.rootFolder || company.driveFolderId;

        // El archivo va directo a la carpeta configurada, sin subcarpetas.
        const uploadResult = await uploadFileToDrive(
          state.generatedFile!.blob,
          settings.fileName,
          rootFolderId
        );

        state.driveResult = uploadResult;

        // Build display path for user
        const displayPath = [
          settings.driveDestination.rootFolderName || `Presupuestos ${company.name}`,
          settings.fileName,
        ].join('/');
        
        if (uploadResult.success) {
          result.steps.drive.success = true;
          result.steps.drive.fileId = uploadResult.fileId;
          result.steps.drive.webViewLink = uploadResult.webViewLink;
          
          state = updateStep(state, 'drive', {
            status: 'success',
            completedAt: new Date().toISOString(),
            message: `Guardado en: ${displayPath}`,
          });
        } else {
          result.steps.drive.error = uploadResult.error;
          
          state = updateStep(state, 'drive', {
            status: 'error',
            completedAt: new Date().toISOString(),
            error: uploadResult.error,
          });
        }
        notify(state);
        
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Error al guardar en Drive';
        result.steps.drive.error = errorMessage;
        
        state = updateStep(state, 'drive', {
          status: 'error',
          completedAt: new Date().toISOString(),
          error: errorMessage,
        });
        notify(state);
      }
    } else {
      state = updateStep(state, 'drive', {
        status: 'skipped',
        message: 'Omitido por configuración',
      });
      notify(state);
    }
    
    // ========================================
    // STEP 4: Send email
    // ========================================
    if (settings.sendEmail) {
      state = updateStep(state, 'email', {
        status: 'running',
        startedAt: new Date().toISOString(),
      });
      state.currentStep = 'email';
      notify(state);
      
      try {
        const ccEmails = settings.emailCc ? parseEmailList(settings.emailCc) : undefined;

        // Resolve signature image (inline in HTML body)
        let sigImage: { base64: string; mime: string } | undefined;
        if (budget.meta.sellerSignatureFileBase64 && budget.meta.sellerSignatureFileName) {
          const ext = budget.meta.sellerSignatureFileName.split('.').pop()?.toLowerCase() ?? 'jpg';
          const mimeMap: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
          sigImage = { base64: budget.meta.sellerSignatureFileBase64, mime: mimeMap[ext] ?? 'image/jpeg' };
        }

        const emailResult = await sendBudgetEmail(
          settings.emailTo,
          budget.customer.attention || budget.customer.name,
          settings.emailSubject,
          settings.emailBody,
          {
            name: settings.fileName,
            content: state.generatedFile!.blob,
          },
          ccEmails,
          budget.companyId,
          sigImage,
          settings.emailThread
        );

        state.emailResult = emailResult;
        
        if (emailResult.success) {
          result.steps.email.success = true;
          result.steps.email.messageId = emailResult.messageId;
          
          state = updateStep(state, 'email', {
            status: 'success',
            completedAt: new Date().toISOString(),
            message: `Email enviado a: ${settings.emailTo}`,
          });
        } else {
          result.steps.email.error = emailResult.error;
          
          state = updateStep(state, 'email', {
            status: 'error',
            completedAt: new Date().toISOString(),
            error: emailResult.error,
          });
        }
        notify(state);
        
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Error al enviar email';
        result.steps.email.error = errorMessage;
        
        state = updateStep(state, 'email', {
          status: 'error',
          completedAt: new Date().toISOString(),
          error: errorMessage,
        });
        notify(state);
      }
    } else {
      state = updateStep(state, 'email', {
        status: 'skipped',
        message: 'Omitido por configuración',
      });
      notify(state);
    }
    
    // ========================================
    // Build summary
    // ========================================
    // La planilla queda afuera del conteo a propósito: es un registro interno y
    // no define si el presupuesto llegó al cliente. Se avisa en el resumen.
    const successCount = [
      result.steps.generate.success,
      result.steps.drive.success || result.steps.drive.skipped,
      result.steps.email.success || result.steps.email.skipped,
    ].filter(Boolean).length;

    result.success = isDeliveryComplete(result.steps);
    result.partialSuccess = !result.success && successCount > 0;

    if (result.success) {
      result.summary = 'Proceso completado exitosamente';
    } else if (result.partialSuccess) {
      const failedSteps: string[] = [];
      if (!result.steps.generate.success) failedSteps.push('generación');
      if (!result.steps.drive.success && !result.steps.drive.skipped) failedSteps.push('guardado en Drive');
      if (!result.steps.email.success && !result.steps.email.skipped) failedSteps.push('envío de email');
      result.summary = `Proceso parcial. Falló: ${failedSteps.join(', ')}`;
    } else {
      result.summary = 'El proceso falló';
    }

    if (!result.steps.sheets.success) {
      result.summary += ` — No se registró en la planilla: ${result.steps.sheets.error}`;
    }
    
  } finally {
    state.isRunning = false;
    state.currentStep = null;
    notify(state);
  }
  
  return result;
}

/**
 * Retry a failed step in the workflow
 *
 * Devuelve también los datos del paso (el archivo de Drive, el Message-ID del
 * correo): el reintento que completa el proceso termina guardándose en la base
 * igual que un envío de una, y ahí el link de Drive hace falta.
 */
export async function retryWorkflowStep(
  stepId: 'drive' | 'email',
  budget: WorkflowBudget,
  requestedSettings: DeliverySettings,
  generatedFile: GeneratedBudgetFile,
  onProgress?: WorkflowProgressCallback
): Promise<{
  success: boolean;
  error?: string;
  fileId?: string;
  webViewLink?: string;
  messageId?: string;
}> {
  const settings = {
    ...requestedSettings,
    fileName: ensurePdfFileName(requestedSettings.fileName),
  };

  if (stepId === 'drive') {
    const company = COMPANIES[budget.companyId];
    const rootFolderId = settings.driveDestination.rootFolder || company.driveFolderId;

    const result = await uploadFileToDrive(
      generatedFile.blob,
      settings.fileName,
      rootFolderId
    );
    return {
      success: result.success,
      error: result.error,
      fileId: result.fileId,
      webViewLink: result.webViewLink,
    };
  }
  
  if (stepId === 'email') {
    const ccEmails = settings.emailCc ? parseEmailList(settings.emailCc) : undefined;
    let sigImage: { base64: string; mime: string } | undefined;
    if (budget.meta.sellerSignatureFileBase64 && budget.meta.sellerSignatureFileName) {
      const ext = budget.meta.sellerSignatureFileName.split('.').pop()?.toLowerCase() ?? 'jpg';
      const mimeMap: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
      sigImage = { base64: budget.meta.sellerSignatureFileBase64, mime: mimeMap[ext] ?? 'image/jpeg' };
    }
    const result = await sendBudgetEmail(
      settings.emailTo,
      budget.customer.attention || budget.customer.name,
      settings.emailSubject,
      settings.emailBody,
      { name: settings.fileName, content: generatedFile.blob },
      ccEmails,
      budget.companyId,
      sigImage,
      settings.emailThread
    );
    return { success: result.success, error: result.error, messageId: result.messageId };
  }

  return { success: false, error: 'Paso no válido para reintentar' };
}
