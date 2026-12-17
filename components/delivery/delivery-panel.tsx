'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  HardDrive,
  Mail,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  Loader2,
  RefreshCw,
  ExternalLink,
  FolderOpen,
  Paperclip,
  Save,
  Reply,
  Check,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useBudget, withSyncedSections } from '@/lib/budget-context';
import { COMPANIES } from '@/types/budget';
import type { Budget } from '@/types/budget';
import { saveBudget } from '@/lib/storage/budgets';
import { syncSentBudgetToDb } from '@/lib/storage/budgets-api';
import { WorkflowProgress } from './workflow-progress';
import { ConfirmSendModal } from './confirm-send-modal';
import { useSyncedFileName } from './use-synced-file-name';
import { toast as showToast } from 'sonner';
import type {
  DeliverySettings,
  DeliveryWorkflowState,
  DeliveryWorkflowResult,
} from '@/types/delivery';
import { 
  getDefaultDeliverySettings, 
  createInitialWorkflowState,
  DEFAULT_DRIVE_DESTINATION,
} from '@/types/delivery';
import { buildBudgetFileName, ensurePdfFileName, replaceBudgetNumberInFileName } from '@/lib/delivery/file-builder';
import { buildBudgetEmailSubject, buildBudgetEmailBody } from '@/lib/delivery/email-builder';
import { parseEmailThreadRef, buildReplySubject } from '@/lib/delivery/email-thread';
import {
  runDeliveryWorkflow,
  validateDeliverySettings,
  retryWorkflowStep,
  isDeliveryComplete,
} from '@/lib/delivery/workflow';
import { reserveBudgetNumber } from '@/lib/delivery/sheets-service';
import { validateBudgetPricing } from '@/lib/pricing/calculations';

export function DeliveryPanel() {
  const { budget, setMeta, resetBudget } = useBudget();
  const company = COMPANIES[budget.companyId];

  // Settings state
  const [settings, setSettings] = useState<DeliverySettings>(() => getDefaultDeliverySettings());
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);

  // Workflow state
  const [workflowState, setWorkflowState] = useState<DeliveryWorkflowState>(() => createInitialWorkflowState());
  const [workflowResult, setWorkflowResult] = useState<DeliveryWorkflowResult | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Preview/confirmation modal state
  const [pendingAction, setPendingAction] = useState<null | 'full' | 'drive' | 'email'>(null);

  /**
   * Lo que se envió de verdad en el último intento.
   *
   * El reintento tiene que usar esto y no `budget`/`settings`: cuando la reserva
   * cambia el número, `budgetToSend` y `effective.fileName` se rearman con el
   * número nuevo, pero eso vive sólo dentro de `handleConfirmSend`. Reintentando
   * con el estado del formulario el archivo se subía a Drive con otro nombre que
   * el que ya tenía el PDF generado.
   */
  const lastSendRef = useRef<{
    action: 'full' | 'drive' | 'email';
    budget: Budget;
    settings: DeliverySettings;
  } | null>(null);

  // Hilo de correo: texto pegado por el usuario. Vacío = mail nuevo.
  const [threadRaw, setThreadRaw] = useState('');
  const [threadOpen, setThreadOpen] = useState(false);

  // Signature editor state (mirrors budget.meta but editable independently)
  const [sigText, setSigText] = useState(budget.meta.sellerSignature ?? '');
  const [sigFileName, setSigFileName] = useState(budget.meta.sellerSignatureFileName ?? '');
  const [sigFile, setSigFile] = useState<File | null>(null);
  const [savingSig, setSavingSig] = useState(false);
  const [sigExpanded, setSigExpanded] = useState(!budget.meta.sellerSignature);
  const sigFileRef = useRef<HTMLInputElement>(null);

  // Sync signature state when seller changes
  useEffect(() => {
    const sig = budget.meta.sellerSignature ?? '';
    setSigText(sig);
    setSigFileName(budget.meta.sellerSignatureFileName ?? '');
    setSigFile(null);
    setSigExpanded(!sig); // collapsed when signature already loaded
  }, [budget.meta.sellerId]);
  
  // El cuerpo lista TODOS los equipos, así que necesita el presupuesto
  // sincronizado: lo editado en la pestaña activa todavía no está en allSections.
  // Se regenera cuando cambia el texto, no sólo al cambiar de presupuesto.
  const generatedEmailBody = buildBudgetEmailBody(withSyncedSections(budget));

  useSyncedFileName(budget, buildBudgetFileName(budget, 'pdf'), setSettings);

  // Auto-fill settings based on budget data
  useEffect(() => {
    const emailSubject = buildBudgetEmailSubject(budget);
    const emailBody = generatedEmailBody;
    const emailTo = budget.customer.email || '';
    
    // Use real Google Drive folder ID from company config
    const rootFolder = company.driveFolderId;
    const rootFolderName = `Presupuestos ${company.name}`;
    
    setSettings(prev => ({
      ...prev,
      emailSubject,
      emailBody,
      emailTo,
      driveDestination: {
        ...prev.driveDestination,
        rootFolder,
        rootFolderName,
      },
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budget.id, budget.customer.email, budget.companyId, budget.meta.responsable, generatedEmailBody]);
  
  /**
   * El usuario pega los encabezados del correo original (o sólo su Message-ID).
   * Si se puede leer un Message-ID, el presupuesto se manda como respuesta y el
   * asunto pasa a `Re: …`. Si no, se envía como conversación nueva.
   */
  const handleThreadRawChange = (raw: string) => {
    setThreadRaw(raw);
    const thread = parseEmailThreadRef(raw);
    setSettings(prev => ({
      ...prev,
      emailThread: thread ?? undefined,
      emailSubject: thread?.subject ? buildReplySubject(thread.subject) : prev.emailSubject,
    }));
  };

  /**
   * Valida los settings Y los precios.
   *
   * `validateDeliverySettings` nunca miró la plata: con el TC en 0 un rodamiento
   * se cotiza en $ 0 y el renglón sale en cero en el PDF que firma el cliente.
   */
  const validateFor = useCallback((s: DeliverySettings) => {
    const errors = [
      ...validateDeliverySettings(budget, s).errors,
      ...validateBudgetPricing(budget),
    ];
    setValidationErrors(errors);
    return errors.length === 0;
  }, [budget]);

  // Build effective settings for a given action (used by modal preview + execute)
  const settingsForAction = useCallback((action: 'full' | 'drive' | 'email'): DeliverySettings => {
    // Con el `.pdf` ya puesto: es el nombre que se confirma y se guarda en la base.
    const base = { ...settings, fileName: ensurePdfFileName(settings.fileName) };
    if (action === 'drive') return { ...base, saveToDrive: true, sendEmail: false };
    if (action === 'email') return { ...base, saveToDrive: false, sendEmail: true };
    return base;
  }, [settings]);

  // Open preview modal after validation
  const handleRunWorkflow = () => {
    if (!validateFor(settings)) return;
    setPendingAction('full');
  };

  const handleSaveToDrive = () => {
    if (!validateFor(settingsForAction('drive'))) return;
    setPendingAction('drive');
  };

  const handleSendEmail = () => {
    if (!validateFor(settingsForAction('email'))) return;
    setPendingAction('email');
  };

  /**
   * Cierra un envío exitoso: archiva, persiste en la base y limpia el formulario.
   *
   * Lo comparten el envío y el reintento. Antes el reintento no llamaba nunca a
   * `syncSentBudgetToDb`: si el correo fallaba y después salía por reintento, el
   * cliente tenía su presupuesto y en Postgres no quedaba nada.
   */
  const finishSuccessfulSend = async (
    sent: Budget,
    effective: DeliverySettings,
    drive: { fileId?: string; webViewLink?: string }
  ) => {
    const sentAt = new Date().toISOString();
    // Archive sent budget as "pending" and clear form for next budget
    try {
      saveBudget({ ...sent, status: 'pending', sentAt });
    } catch (e) {
      console.error('Failed to archive sent budget:', e);
    }

    // Persist to DB so the budget is accessible from any device, including
    // the Drive link so the file can be reopened from the history page.
    try {
      await syncSentBudgetToDb(sent, {
        budgetType: 'reparacion',
        status: 'pending',
        sentAt,
        driveFileId: drive.fileId,
        driveWebViewLink: drive.webViewLink,
        fileName: effective.fileName,
        fileFormat: 'pdf',
        emailThreadId: effective.emailThread?.threadId,
        emailMessageId: effective.emailThread?.messageId,
        emailReferences: effective.emailThread?.references,
      });
    } catch (e) {
      console.error('Failed to sync sent budget to DB:', e);
      // El cliente ya recibió el presupuesto, así que esto no se puede deshacer.
      // Lo que sí se puede es NO limpiar el formulario: mientras siga en
      // pantalla hay de dónde reintentar el guardado.
      showToast.error(
        'El presupuesto se envió, pero no se pudo guardar en la base. ' +
        'No lo limpies: reintentá el envío o avisá, o se pierde el detalle.'
      );
      return;
    }

    showToast.success('Presupuesto enviado y archivado como pendiente');
    // Slight delay so the user sees the success state before the form clears
    setTimeout(() => {
      resetBudget();
      setWorkflowResult(null);
      setWorkflowState(createInitialWorkflowState());
    }, 1500);
  };

  // Execute the workflow after user confirms in the preview modal
  const handleConfirmSend = async () => {
    if (!pendingAction) return;
    let effective = settingsForAction(pendingAction);
    setPendingAction(null);

    setWorkflowResult(null);
    setWorkflowState(createInitialWorkflowState());

    // Recién acá se fija el número. El que se mostró mientras se editaba es
    // tentativo: si otra sesión envió en el medio, este presupuesto tomaría el
    // mismo. Reservarlo al confirmar cierra esa ventana.
    // withSyncedSections vuelca lo editado del equipo activo a allSections: es
    // lo único que se persiste, y sin esto el presupuesto se guarda vacío.
    let budgetToSend = withSyncedSections(budget);
    // Un presupuesto reabierto ya tiene número y fila propia en la planilla:
    // reservar de nuevo lo renumeraría y dejaría una fila duplicada.
    if (!budget.sentAt) {
      const reserved = await reserveBudgetNumber(budget.companyId);
      if (reserved && reserved !== budget.meta.number) {
        setMeta({ number: reserved });
        budgetToSend = { ...budgetToSend, meta: { ...budget.meta, number: reserved } };
        // El nombre del archivo lleva el número. Se cambia sólo eso: rearmarlo
        // entero borraba lo agregado a mano (la sucursal de Cencosud).
        effective = {
          ...effective,
          fileName: replaceBudgetNumberInFileName(effective.fileName, budget.meta.number, reserved),
        };
      }
    }

    // El reintento reusa exactamente esto: el número reservado y el nombre de
    // archivo con el que se generó el PDF.
    lastSendRef.current = { action: pendingAction, budget: budgetToSend, settings: effective };

    const result = await runDeliveryWorkflow(
      budgetToSend,
      effective,
      (state) => setWorkflowState(state)
    );

    setWorkflowResult(result);

    // La fila de la planilla queda con el número y sin los datos: hay que
    // completarla a mano. Antes este fallo no dejaba ni un rastro en consola.
    if (!result.steps.sheets.success) {
      showToast.warning(
        `No se registró en la planilla: ${result.steps.sheets.error}. ` +
        `Completá a mano la fila del Nº ${budgetToSend.meta.number}.`
      );
    }

    if (pendingAction === 'full' && result.success) {
      await finishSuccessfulSend(budgetToSend, effective, result.steps.drive);
    }
    // Éxito parcial: NO se renumera. El número ya quedó reclamado en la planilla
    // por `reserveBudgetNumber` (escribe la columna A) y es el que lleva el PDF
    // que se generó y la fila que registró el workflow. Moverlo dejaba el número
    // en pantalla distinto del que el cliente ya tiene en el archivo, y un
    // segundo envío reserva uno nuevo igual: no hacía falta para nada.
  };

  // Retry a failed step
  const handleRetry = async (stepId: 'drive' | 'email') => {
    const sent = lastSendRef.current;
    if (!workflowResult?.generatedFile || !sent) return;

    const result = await retryWorkflowStep(
      stepId,
      sent.budget,
      sent.settings,
      workflowResult.generatedFile,
      (state) => setWorkflowState(state)
    );

    if (!result.success) return;

    const steps: DeliveryWorkflowResult['steps'] =
      stepId === 'drive'
        ? {
            ...workflowResult.steps,
            drive: {
              success: true,
              skipped: false,
              fileId: result.fileId,
              webViewLink: result.webViewLink,
            },
          }
        : {
            ...workflowResult.steps,
            email: { success: true, skipped: false, messageId: result.messageId },
          };

    // Un paso puede salir bien y el otro seguir fallando: antes cualquier
    // reintento exitoso marcaba todo el proceso como completado.
    const done = isDeliveryComplete(steps);

    setWorkflowResult(prev => prev ? {
      ...prev,
      steps,
      partialSuccess: !done,
      success: done,
      summary: done ? 'Proceso completado exitosamente' : prev.summary,
    } : null);

    if (done && sent.action === 'full') {
      await finishSuccessfulSend(sent.budget, sent.settings, steps.drive);
    }
  };
  
  const isRunning = workflowState.isRunning;

  // Handle signature file upload
  const handleSigFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSigFile(file);
    if (file) setSigFileName(file.name);
  };

  // Save signature to DB and update budget meta
  const handleSaveSig = async () => {
    if (!budget.meta.sellerId) {
      showToast.error('Seleccioná un vendedor antes de guardar la firma');
      return;
    }
    setSavingSig(true);
    try {
      let base64: string | undefined;
      let fileName: string | undefined;
      if (sigFile) {
        const buf = await sigFile.arrayBuffer();
        base64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
        fileName = sigFile.name;
      }
      const body: Record<string, unknown> = { signature: sigText };
      if (base64 !== undefined) { body.signatureFileBase64 = base64; body.signatureFileName = fileName; }
      // La empresa va en la query: cada empresa tiene su propio Elías/Pablo/
      // Natalia y la ruta filtra por id Y por empresa para no pisar al homónimo.
      const url = `/api/sellers/${budget.meta.sellerId}?companyId=${encodeURIComponent(budget.companyId)}`;
      const res = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error('Error al guardar');
      // Update budget meta so email body regenerates
      setMeta({
        sellerSignature: sigText,
        ...(base64 !== undefined && { sellerSignatureFileBase64: base64, sellerSignatureFileName: fileName }),
      });
      // Sync signature attachment into settings for the next send
      if (sigFile) {
        setSettings(prev => ({
          ...prev,
          emailSignatureAttachment: { fileName: sigFile.name, file: sigFile },
        }));
      }
      showToast.success('Firma guardada');
    } catch {
      showToast.error('No se pudo guardar la firma');
    } finally {
      setSavingSig(false);
    }
  };

  // El presupuesto se guarda directo en la carpeta configurada.
  const drivePath = settings.driveDestination.rootFolderName || `Presupuestos ${company.name}`;
  
  return (
    <Card className="border-2">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-lg">
          <Send className="w-5 h-5" style={{ color: company.primaryColor }} />
          Entrega del Presupuesto
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Nombre del archivo — el formato no se elige: el envío es siempre PDF. */}
        <div className="space-y-2">
          <Label>Nombre del archivo (PDF)</Label>
          <div className="flex gap-2">
            <Input
              value={settings.fileName}
              onChange={(e) => setSettings(prev => ({ ...prev, fileName: e.target.value }))}
              disabled={isRunning}
              className="flex-1"
            />
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                const fileName = buildBudgetFileName(budget, 'pdf');
                setSettings(prev => ({ ...prev, fileName }));
              }}
              disabled={isRunning}
              title="Regenerar nombre"
            >
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        </div>
        
        {/* Actions Toggles */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-muted/50 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-blue-600" />
              <Label htmlFor="saveToDrive" className="cursor-pointer">Guardar en Google Drive</Label>
            </div>
            <Switch
              id="saveToDrive"
              checked={settings.saveToDrive}
              onCheckedChange={(checked) => setSettings(prev => ({ ...prev, saveToDrive: checked }))}
              disabled={isRunning}
            />
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-green-600" />
              <Label htmlFor="sendEmail" className="cursor-pointer">Enviar por email al cliente</Label>
            </div>
            <Switch
              id="sendEmail"
              checked={settings.sendEmail}
              onCheckedChange={(checked) => setSettings(prev => ({ ...prev, sendEmail: checked }))}
              disabled={isRunning}
            />
          </div>
        </div>
        
        {/* Drive Settings */}
        {settings.saveToDrive && (
          <div className="space-y-3 p-4 border rounded-lg">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-blue-600">
                <FolderOpen className="w-4 h-4" />
                Configuración de Google Drive
              </div>
              <a 
                href={`https://drive.google.com/drive/folders/${company.driveFolderId}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-blue-600 hover:underline flex items-center gap-1"
              >
                Ver carpeta
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <div className="space-y-2">
              <Label className="text-xs text-muted-foreground">Carpeta raíz: {settings.driveDestination.rootFolderName || `Presupuestos ${company.name}`}</Label>
            </div>
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <span>Ruta:</span>
              <code className="bg-muted px-1 py-0.5 rounded">{drivePath}/{settings.fileName}</code>
            </div>
          </div>
        )}
        
        {/* Email Settings */}
        {settings.sendEmail && (
          <div className="space-y-4 p-4 border rounded-lg">
            <div className="flex items-center gap-2 text-sm font-medium text-green-600">
              <Mail className="w-4 h-4" />
              Configuración del Email
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Destinatario</Label>
                <Input
                  type="email"
                  value={settings.emailTo}
                  onChange={(e) => setSettings(prev => ({ ...prev, emailTo: e.target.value }))}
                  disabled={isRunning}
                  placeholder="cliente@empresa.com"
                />
              </div>
              <div className="space-y-2">
                <Label>CC (opcional)</Label>
                <Input
                  type="text"
                  value={settings.emailCc || ''}
                  onChange={(e) => setSettings(prev => ({ ...prev, emailCc: e.target.value }))}
                  disabled={isRunning}
                  placeholder="copia@empresa.com, otro@empresa.com"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Asunto</Label>
              <Input
                value={settings.emailSubject}
                onChange={(e) => setSettings(prev => ({ ...prev, emailSubject: e.target.value }))}
                disabled={isRunning}
              />
            </div>

            {/* Responder dentro de un hilo existente. Opcional: si el pedido
                llegó por teléfono o WhatsApp no hay nada que pegar. */}
            <Collapsible open={threadOpen} onOpenChange={setThreadOpen}>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground">
                  <Reply className="w-3 h-3 mr-1" />
                  Responder a un correo existente (opcional)
                  {settings.emailThread && <Check className="w-3 h-3 ml-1 text-green-600" />}
                  {threadOpen
                    ? <ChevronUp className="w-3 h-3 ml-1" />
                    : <ChevronDown className="w-3 h-3 ml-1" />}
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-2 pt-2">
                <Textarea
                  value={threadRaw}
                  onChange={(e) => handleThreadRawChange(e.target.value)}
                  disabled={isRunning}
                  rows={3}
                  className="font-mono text-xs"
                  placeholder={'Pegá acá los encabezados del correo del cliente, o sólo su Message-ID.\nEj: <AM0PR09MB1234@EURPRD09.prod.outlook.com>'}
                />
                {threadRaw.trim() && !settings.emailThread && (
                  <p className="text-xs text-amber-600">
                    No se encontró un Message-ID válido. El presupuesto se va a enviar como
                    un correo nuevo.
                  </p>
                )}
                {settings.emailThread && (
                  <p className="text-xs text-green-600 break-all">
                    Se va a responder dentro del hilo de{' '}
                    <code>{settings.emailThread.messageId}</code>
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  En Outlook: abrí el correo → Archivo → Propiedades → copiá los
                  &quot;Encabezados de Internet&quot;. En Gmail: ⋮ → Mostrar original.
                </p>
              </CollapsibleContent>
            </Collapsible>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Cuerpo del mensaje</Label>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setSettings(prev => ({ ...prev, emailBody: generatedEmailBody }))}
                  disabled={isRunning}
                  className="text-xs"
                >
                  <RefreshCw className="w-3 h-3 mr-1" />
                  Regenerar
                </Button>
              </div>
              <Textarea
                value={settings.emailBody}
                onChange={(e) => setSettings(prev => ({ ...prev, emailBody: e.target.value }))}
                disabled={isRunning}
                rows={3}
              />
            </div>

            {/* Firma del vendedor */}
            <div className="pt-2 border-t">
              <div className="flex items-center justify-between">
                <div className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Firma del vendedor</div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 text-xs text-muted-foreground"
                  onClick={() => setSigExpanded(v => !v)}
                >
                  {sigExpanded ? (
                    <><ChevronUp className="w-3 h-3 mr-1" />Ocultar</>
                  ) : (
                    <><ChevronDown className="w-3 h-3 mr-1" />{budget.meta.sellerSignature ? 'Modificar firma' : 'Agregar firma'}</>
                  )}
                </Button>
              </div>
              {sigExpanded && (
                <div className="space-y-3 mt-3">
                  <Textarea
                    value={sigText}
                    onChange={(e) => setSigText(e.target.value)}
                    disabled={isRunning}
                    rows={4}
                    placeholder="Escribí la firma del correo aquí..."
                    className="text-sm font-mono"
                  />
                  <div className="flex items-center gap-2 flex-wrap">
                    <input
                      ref={sigFileRef}
                      type="file"
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={handleSigFileChange}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={() => sigFileRef.current?.click()}
                      disabled={isRunning}
                    >
                      <Paperclip className="w-3.5 h-3.5 mr-1.5" />
                      {sigFileName ? sigFileName : 'Adjuntar archivo'}
                    </Button>
                    {sigFileName && (
                      <span className="text-xs text-muted-foreground truncate max-w-[180px]">{sigFileName}</span>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      onClick={handleSaveSig}
                      disabled={isRunning || savingSig || !budget.meta.sellerId}
                    >
                      {savingSig ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                      Guardar firma
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        
        {/* Validation Errors */}
        {validationErrors.length > 0 && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-center gap-2 text-red-700 font-medium mb-1">
              <AlertCircle className="w-4 h-4" />
              Errores de validación
            </div>
            <ul className="list-disc list-inside text-sm text-red-600 space-y-1">
              {validationErrors.map((error, i) => (
                <li key={i}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        
        {/* Workflow Progress */}
        {(workflowState.isRunning || workflowResult) && (
          <WorkflowProgress
            workflowState={workflowState}
            workflowResult={workflowResult}
            onRetry={handleRetry}
          />
        )}
        
        {/* Action Buttons */}
        <div className="flex flex-wrap gap-3 pt-2">
          <Button
            onClick={handleRunWorkflow}
            disabled={isRunning || (!settings.saveToDrive && !settings.sendEmail)}
            className="flex-1 text-white"
            style={{ backgroundColor: company.primaryColor }}
          >
            {isRunning ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Procesando...
              </>
            ) : (
              <>
                <Send className="w-4 h-4 mr-2" />
                {settings.saveToDrive && settings.sendEmail 
                  ? 'Guardar y enviar presupuesto'
                  : settings.saveToDrive 
                    ? 'Guardar en Drive'
                    : 'Enviar por email'}
              </>
            )}
          </Button>
        </div>
        
        {/* Secondary Actions */}
        <Collapsible open={isAdvancedOpen} onOpenChange={setIsAdvancedOpen}>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="w-full text-muted-foreground">
              {isAdvancedOpen ? <ChevronUp className="w-4 h-4 mr-2" /> : <ChevronDown className="w-4 h-4 mr-2" />}
              Acciones individuales
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-3">
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handleSaveToDrive}
                disabled={isRunning}
              >
                <HardDrive className="w-4 h-4 mr-2" />
                Solo guardar en Drive
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleSendEmail}
                disabled={isRunning}
              >
                <Mail className="w-4 h-4 mr-2" />
                Solo enviar email
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>
      </CardContent>

      {/* Preview / confirmation modal */}
      {pendingAction && (
        <ConfirmSendModal
          open={pendingAction !== null}
          onOpenChange={(open) => { if (!open) setPendingAction(null); }}
          pendingAction={pendingAction}
          effectiveSettings={settingsForAction(pendingAction)}
          drivePath={drivePath}
          company={company}
          isRunning={isRunning}
          onConfirm={handleConfirmSend}
        />
      )}
    </Card>
  );
}
