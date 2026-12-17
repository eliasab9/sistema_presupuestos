// File name and path building utilities

import type { Budget } from '@/types/budget';
import type { DriveDestination, FileFormat } from '@/types/delivery';
import { COMPANIES } from '@/types/budget';

/**
 * Sanitize a string for use in file names
 * Removes special characters and replaces spaces with underscores
 */
export function sanitizeForFileName(str: string): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Remove accents
    .replace(/[^a-zA-Z0-9\s-]/g, '') // Remove special chars
    .replace(/\s+/g, '_') // Replace spaces with underscores
    .replace(/_+/g, '_') // Remove multiple underscores
    .trim();
}

/**
 * Build the budget file name.
 * Format: CLIENTE_cot NNN_DD-MM-YY.[format]
 * Example: ELIAS_cot 945_12-04-26.pdf
 */
export function buildBudgetFileName(budget: Budget, format: FileFormat): string {
  // Client: first word of name, uppercased, accents removed
  const rawName = budget.customer.name || 'CLIENTE';
  const clientPart = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, ' ')
    .trim()
    .split(/\s+/)[0]
    .toUpperCase()
    .substring(0, 20);

  // Budget number
  const numPart = budget.meta.number ? `cot ${budget.meta.number}` : 'cot 0';

  // Date: today in DD-MM-YY
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  const datePart = `${dd}-${mm}-${yy}`;

  return `${clientPart}_${numPart}_${datePart}.${format}`;
}

/**
 * Garantiza que el nombre termine en `.pdf`.
 *
 * El nombre del archivo se puede editar a mano en el panel de entrega. A Cencosud
 * le agregan la sucursal al final (`….pdf- VEA 36`) y, al no terminar en `.pdf`,
 * el correo declaraba el PDF como documento de Word y le llegaba un `.docx`. Lo
 * que se envía es siempre PDF, así que la extensión no depende de lo que se escriba.
 *
 * Devuelve '' si no hay nombre, para que la validación lo rechace.
 */
export function ensurePdfFileName(fileName: string): string {
  const base = fileName
    .trim()
    // También en el medio: la sucursal se agrega al final, después del `.pdf`.
    .replace(/\.(pdf|docx?)(?=$|[^a-z0-9])/gi, '')
    .replace(/[.\s]+$/, '');
  return base ? `${base}.pdf` : '';
}

/**
 * Cambia el número de presupuesto dentro de un nombre de archivo, sin tocar el resto.
 *
 * El número definitivo se reserva al confirmar el envío y puede no ser el que se
 * mostraba. Rearmar el nombre desde cero borraba lo agregado a mano (la sucursal
 * de Cencosud). Se busca el `cot NNN` del nombre automático; si lo sacaron, el
 * número anterior suelto. Si no aparece ninguno, el nombre queda como está.
 */
export function replaceBudgetNumberInFileName(
  fileName: string,
  previousNumber: string,
  newNumber: string
): string {
  const cot = /(^|[^a-z0-9])(cot\s*)\d+/i;
  if (cot.test(fileName)) {
    return fileName.replace(cot, (_m, pre, label) => `${pre}${label}${newNumber}`);
  }
  if (!/^\d+$/.test(previousNumber)) return fileName;
  return fileName.replace(
    new RegExp(`(^|\\D)${previousNumber}(?!\\d)`),
    (_m, pre) => `${pre}${newNumber}`
  );
}

/**
 * Pasa al nombre automático nuevo conservando lo que se haya editado a mano.
 *
 * Sin editar, devuelve el nuevo. Con texto agregado al final, cambia la parte
 * automática y deja el agregado. Con cualquier otra edición, sólo el número.
 */
export function mergeAutoFileName(current: string, previousAuto: string, nextAuto: string): string {
  if (!current.trim() || current === previousAuto) return nextAuto;

  const previousBase = previousAuto.replace(/\.pdf$/i, '');
  if (current.startsWith(previousBase)) {
    return nextAuto.replace(/\.pdf$/i, '') + current.slice(previousBase.length);
  }

  const numberOf = (name: string) => name.match(/_cot (\d+)_/)?.[1] ?? '';
  const previousNumber = numberOf(previousAuto);
  const nextNumber = numberOf(nextAuto);
  if (!nextNumber || nextNumber === previousNumber) return current;
  // `cot 0` es "todavía sin número": no se busca un 0 suelto en el nombre.
  return replaceBudgetNumberInFileName(
    current,
    previousNumber === '0' ? '' : previousNumber,
    nextNumber
  );
}

/**
 * Nombre y tipo con los que sale un adjunto. El tipo lo decide el CONTENIDO (un
 * PDF empieza con `%PDF-`), no la extensión. Si no es un PDF no se inventa un
 * tipo: `contentType` queda sin definir y nodemailer lo deduce del nombre.
 */
export function resolveAttachment(
  fileName: string,
  content: Uint8Array
): { filename: string; contentType?: string } {
  const isPdf = String.fromCharCode(...content.subarray(0, 5)) === '%PDF-';
  if (!isPdf) return { filename: fileName };
  return {
    filename: ensurePdfFileName(fileName) || 'Presupuesto.pdf',
    contentType: 'application/pdf',
  };
}

/**
 * Alias that uses the same standard format as buildBudgetFileName.
 * Kept for backwards compatibility with any callers.
 */
export function buildDatePrefixedFileName(budget: Budget, format: FileFormat): string {
  return buildBudgetFileName(budget, format);
}

/**
 * Build the Google Drive folder path for the budget
 */
export function buildDrivePath(
  budget: Budget,
  destination: DriveDestination
): string {
  // Custom path override
  if (destination.customPath) {
    return destination.customPath;
  }

  // El archivo va directo a la carpeta configurada: no se arman subcarpetas
  // por año ni por cliente.
  const company = COMPANIES[budget.companyId];
  return destination.rootFolder || `Presupuestos ${company.name}`;
}

/**
 * Get the full file path in Drive
 */
export function getFullDrivePath(
  budget: Budget,
  destination: DriveDestination,
  fileName: string
): string {
  const folderPath = buildDrivePath(budget, destination);
  return `${folderPath}/${fileName}`;
}

/**
 * Validate file name
 */
export function validateFileName(fileName: string): { valid: boolean; error?: string } {
  if (!fileName) {
    return { valid: false, error: 'El nombre del archivo es requerido' };
  }
  
  if (fileName.length > 200) {
    return { valid: false, error: 'El nombre del archivo es demasiado largo (máx. 200 caracteres)' };
  }
  
  const invalidChars = /[<>:"/\\|?*]/;
  if (invalidChars.test(fileName)) {
    return { valid: false, error: 'El nombre contiene caracteres no válidos' };
  }
  
  return { valid: true };
}
