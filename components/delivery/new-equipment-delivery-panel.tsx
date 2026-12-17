'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  HardDrive,
  Mail,
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ExternalLink,
  FolderOpen,
  ChevronDown,
  ChevronUp,
  Paperclip,
  Save,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useNewEquipment } from '@/lib/new-equipment-context';
import { COMPANIES } from '@/types/budget';
import { buildNewEquipmentEmailBody } from '@/lib/delivery/email-builder';
import type { DeliverySettings, DeliveryWorkflowState, DeliveryWorkflowResult, DeliveryStep } from '@/types/delivery';
import { getDefaultDeliverySettings, createInitialWorkflowState } from '@/types/delivery';

import { exportNewEquipmentToPDFBlob } from '@/lib/document/export-pdf';
import { runDeliveryWorkflow } from '@/lib/delivery/workflow';
import { ensurePdfFileName, replaceBudgetNumberInFileName } from '@/lib/delivery/file-builder';
import { registerNewEquipmentBudgetInSheets, reserveBudgetNumber } from '@/lib/delivery/sheets-service';
import { syncSentBudgetToDb } from '@/lib/storage/budgets-api';
import type { NewEquipmentBudget } from '@/types/budget';
import { ConfirmSendModal } from './confirm-send-modal';
import { useSyncedFileName } from './use-synced-file-name';
import { NewEquipmentPreview } from '@/components/preview/new-equipment-preview';

// Build file name for new equipment budget
export function buildNewEquipmentFileName(budget: NewEquipmentBudget): string {
  const rawName = budget.customer.name || 'CLIENTE';
  const clientPart = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, ' ')
    .trim()
    .split(/\s+/)[0]
    .toUpperCase()
    .substring(0, 20);
  const numPart = budget.meta.number ? `cot ${budget.meta.number}` : 'cot 0';
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yy = String(now.getFullYear()).slice(-2);
  return `${clientPart}_${numPart}_${dd}-${mm}-${yy}.pdf`;
}

function buildNewEquipmentEmailSubject(): string {
  return 'Presupuesto equipo nuevo';
}

function getStepDisplay(step: DeliveryStep) {
  switch (step.status) {
    case 'pending':
      return { icon: <div className="w-4 h-4 rounded-full border-2 border-muted-foreground" />, color: 'text-muted-foreground' };
    case 'running':
      return { icon: <Loader2 className="w-4 h-4 animate-spin" />, color: 'text-primary' };
    case 'success':
      return { icon: <CheckCircle2 className="w-4 h-4" />, color: 'text-green-600' };
    case 'error':
      return { icon: <AlertCircle className="w-4 h-4" />, color: 'text-red-600' };
    case 'skipped':
      return { icon: <div className="w-4 h-4 rounded-full bg-muted" />, color: 'text-muted-foreground' };
    default:
      return { icon: null, color: '' };
  }
}

export function NewEquipmentDeliveryPanel() {
  const { budget, setMeta, resetBudget } = useNewEquipment();
  const company = COMPANIES[budget.companyId];

  const [settings, setSettings] = useState<DeliverySettings>(() => getDefaultDeliverySettings());
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [workflowState, setWorkflowState] = useState<DeliveryWorkflowState>(() => createInitialWorkflowState());
  const [workflowResult, setWorkflowResult] = useState<DeliveryWorkflowResult | null>(null);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [pendingAction, setPendingAction] = useState<null | 'full' | 'drive' | 'email'>(null);

  // Signature editor state
  const [sigText, setSigText] = useState(budget.meta.sellerSignature ?? '');
  const [sigFileName, setSigFileName] = useState(budget.meta.sellerSignatureFileName ?? '');
  const [sigFile, setSigFile] = useState<File | null>(null);
  const [savingSig, setSavingSig] = useState(false);
  const [sigExpanded, setSigExpanded] = useState(!budget.meta.sellerSignature);
  const sigFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const sig = budget.meta.sellerSignature ?? '';
    setSigText(sig);
    setSigFileName(budget.meta.sellerSignatureFileName ?? '');
    setSigFile(null);
    setSigExpanded(!sig);
  }, [budget.meta.sellerId]);

  // El cuerpo se regenera cuando cambia el texto que sale, no sólo al cambiar
  // de presupuesto: así el saludo y el listado siguen los datos del formulario.
  const generatedEmailBody = buildNewEquipmentEmailBody(budget);

  useSyncedFileName(budget, buildNewEquipmentFileName(budget), setSettings);

  // Auto-fill settings from budget data
  useEffect(() => {
    setSettings(prev => ({
      ...prev,
      emailSubject: buildNewEquipmentEmailSubject(),
      emailBody: generatedEmailBody,
      emailTo: budget.customer.email || '',
      driveDestination: {
        ...prev.driveDestination,
        rootFolder: company.driveNewEquipmentFolderId ?? company.driveFolderId,
        rootFolderName: `Presupuestos ${company.name}`,
      },
    }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [budget.id, budget.customer.email, budget.companyId, budget.meta.responsable, generatedEmailBody]);

  const validate = useCallback(() => {
    const errors: string[] = [];
    if (!ensurePdfFileName(settings.fileName)) errors.push('El nombre del archivo es requerido');
    if (settings.sendEmail) {
      if (!settings.emailTo) errors.push('El email del destinatario es requerido');
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.emailTo)) errors.push('El formato del email no es válido');
      if (!settings.emailSubject) errors.push('El asunto del email es requerido');
      if (!settings.emailBody) errors.push('El cuerpo del email es requerido');
    }
    if (settings.saveToDrive && !settings.driveDestination.rootFolder) {
      errors.push('La carpeta destino de Drive es requerida');
    }
    if (!settings.saveToDrive && !settings.sendEmail) {
      errors.push('Debe seleccionar al menos una acción');
    }
    setValidationErrors(errors);
    return errors.length === 0;
  }, [settings]);

  // Build effective settings for a given action (used by modal preview + execute)
  const settingsForAction = useCallback((action: 'full' | 'drive' | 'email'): DeliverySettings => {
    // Con el `.pdf` ya puesto: es el nombre que se confirma y se guarda en la base.
    const base = { ...settings, fileName: ensurePdfFileName(settings.fileName) };
    if (action === 'drive') return { ...base, saveToDrive: true, sendEmail: false };
    if (action === 'email') return { ...base, saveToDrive: false, sendEmail: true };
    return base;
  }, [settings]);

  const openPreview = () => {
    if (!validate()) return;
    setPendingAction('full');
  };

  const handleConfirmSend = async () => {
    if (!pendingAction) return;
    let effective = settingsForAction(pendingAction);
    setPendingAction(null);

    setWorkflowResult(null);

    // Recién acá se fija el número. El que se mostró mientras se editaba es
    // tentativo: si otra sesión envió en el medio, este presupuesto tomaría el
    // mismo. Reservarlo al confirmar cierra esa ventana.
    let budgetToSend = budget;
    // Un presupuesto reabierto ya tiene número y fila propia en la planilla:
    // reservar de nuevo lo renumeraría y dejaría una fila duplicada.
    if (!budget.sentAt) {
      const reserved = await reserveBudgetNumber(budget.companyId);
      if (reserved && reserved !== budget.meta.number) {
        setMeta({ number: reserved });
        budgetToSend = { ...budget, meta: { ...budget.meta, number: reserved } };
        // El nombre del archivo lleva el número. Se cambia sólo eso: rearmarlo
        // entero borraba lo agregado a mano (la sucursal de Cencosud).
        effective = {
          ...effective,
          fileName: replaceBudgetNumberInFileName(effective.fileName, budget.meta.number, reserved),
        };
      }
    }

    const result = await runDeliveryWorkflowInternal(effective, budgetToSend);
    setWorkflowResult(result);

    // La fila de la planilla queda con el número y sin los datos: hay que
    // completarla a mano. Antes este fallo no dejaba ni un rastro en consola.
    if (!result.steps.sheets.success) {
      toast.warning(
        `No se registró en la planilla: ${result.steps.sheets.error}. ` +
        `Completá a mano la fila del Nº ${budgetToSend.meta.number}.`
      );
    }

    if (result.success) {
      const sentAt = new Date().toISOString();
      let persisted = true;
      try {
        await syncSentBudgetToDb(budgetToSend, {
          budgetType: 'equipo_nuevo',
          status: 'pending',
          sentAt,
          driveFileId: result.steps.drive.fileId,
          driveWebViewLink: result.steps.drive.webViewLink,
          fileName: effective.fileName,
          fileFormat: 'pdf',
        });
      } catch (e) {
        console.error('Failed to sync sent equipo_nuevo budget to DB:', e);
        persisted = false;
      }

      if (!persisted) {
        // El cliente ya recibió el presupuesto: no se puede deshacer. Lo que sí
        // se puede es NO limpiar el formulario, que es lo único que queda del
        // detalle si el guardado no entró.
        toast.error(
          'El presupuesto se envió, pero no se pudo guardar en la base. ' +
          'No lo limpies: reintentá el envío o avisá, o se pierde el detalle.'
        );
        return;
      }

      toast.success('Presupuesto enviado y archivado como pendiente');
      // El próximo presupuesto arranca limpio: antes quedaban cargados los
      // equipos del anterior. `resetBudget` ya pide el número siguiente.
      // Con un poco de aire para que se vea el estado de éxito.
      setTimeout(() => {
        resetBudget();
        setWorkflowResult(null);
        setWorkflowState(createInitialWorkflowState());
      }, 1500);
    }
    // Éxito parcial: NO se renumera. El número ya quedó reclamado en la planilla
    // por `reserveBudgetNumber` (escribe la columna A) y es el que lleva el PDF
    // que se generó y la fila que registró el workflow. Moverlo dejaba el número
    // en pantalla distinto del que el cliente ya tiene en el archivo, y un
    // segundo envío reserva uno nuevo igual: no hacía falta para nada.
  };

  const runDeliveryWorkflowInternal = async (
    effective: DeliverySettings,
    target: NewEquipmentBudget
  ) => {
    return runDeliveryWorkflow(
      target,
      effective,
      (newState) => setWorkflowState(newState),
      {
        generateFile: () => exportNewEquipmentToPDFBlob(target),
        registerInSheets: () => registerNewEquipmentBudgetInSheets(target),
      }
    );
  };

  const isRunning = workflowState.isRunning;

  const handleSigFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setSigFile(file);
    if (file) setSigFileName(file.name);
  };

  const handleSaveSig = async () => {
    if (!budget.meta.sellerId) {
      toast.error('Seleccioná un vendedor antes de guardar la firma');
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
      setMeta({
        sellerSignature: sigText,
        ...(base64 !== undefined && { sellerSignatureFileBase64: base64, sellerSignatureFileName: fileName }),
      });
      if (sigFile) {
        setSettings(prev => ({
          ...prev,
          emailSignatureAttachment: { fileName: sigFile.name, file: sigFile },
        }));
      }
      toast.success('Firma guardada');
    } catch {
      toast.error('No se pudo guardar la firma');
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
        {/* File name */}
        <div className="space-y-2">
          <Label>Nombre del archivo</Label>
          <div className="flex gap-2">
            <Input
              value={settings.fileName}
              onChange={(e) => setSettings(prev => ({ ...prev, fileName: e.target.value }))}
              disabled={isRunning}
              className="flex-1"
            />
            <Button variant="outline" size="icon" disabled={isRunning} onClick={() => setSettings(prev => ({ ...prev, fileName: buildNewEquipmentFileName(budget) }))} title="Regenerar nombre">
              <RefreshCw className="w-4 h-4" />
            </Button>
          </div>
        </div>

        {/* Actions toggles */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-muted/50 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-blue-600" />
              <Label htmlFor="ne-saveToDrive" className="cursor-pointer">Guardar en Google Drive</Label>
            </div>
            <Switch id="ne-saveToDrive" checked={settings.saveToDrive} onCheckedChange={(v) => setSettings(prev => ({ ...prev, saveToDrive: v }))} disabled={isRunning} />
          </div>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-green-600" />
              <Label htmlFor="ne-sendEmail" className="cursor-pointer">Enviar por email al cliente</Label>
            </div>
            <Switch id="ne-sendEmail" checked={settings.sendEmail} onCheckedChange={(v) => setSettings(prev => ({ ...prev, sendEmail: v }))} disabled={isRunning} />
          </div>
        </div>

        {/* Drive settings */}
        {settings.saveToDrive && (
          <div className="space-y-3 p-4 border rounded-lg">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-medium text-blue-600">
                <FolderOpen className="w-4 h-4" />
                Configuración de Google Drive
              </div>
              <a href={`https://drive.google.com/drive/folders/${company.driveNewEquipmentFolderId ?? company.driveFolderId}`} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline flex items-center gap-1">
                Ver carpeta <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <Label className="text-xs text-muted-foreground">Carpeta raíz: {settings.driveDestination.rootFolderName || `Presupuestos ${company.name}`}</Label>
            <div className="text-xs text-muted-foreground flex items-center gap-1">
              <span>Ruta:</span>
              <code className="bg-muted px-1 py-0.5 rounded">{drivePath}/{settings.fileName}</code>
            </div>
          </div>
        )}

        {/* Email settings */}
        {settings.sendEmail && (
          <div className="space-y-4 p-4 border rounded-lg">
            <div className="flex items-center gap-2 text-sm font-medium text-green-600">
              <Mail className="w-4 h-4" />
              Configuración del Email
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Destinatario</Label>
                <Input type="email" value={settings.emailTo} onChange={(e) => setSettings(prev => ({ ...prev, emailTo: e.target.value }))} disabled={isRunning} placeholder="cliente@empresa.com" />
              </div>
              <div className="space-y-2">
                <Label>CC (opcional)</Label>
                <Input value={settings.emailCc || ''} onChange={(e) => setSettings(prev => ({ ...prev, emailCc: e.target.value }))} disabled={isRunning} placeholder="copia@empresa.com" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Asunto</Label>
              <Input value={settings.emailSubject} onChange={(e) => setSettings(prev => ({ ...prev, emailSubject: e.target.value }))} disabled={isRunning} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>Cuerpo del mensaje</Label>
                <Button variant="ghost" size="sm" onClick={() => setSettings(prev => ({ ...prev, emailBody: generatedEmailBody }))} disabled={isRunning} className="text-xs">
                  <RefreshCw className="w-3 h-3 mr-1" />Regenerar
                </Button>
              </div>
              <Textarea value={settings.emailBody} onChange={(e) => setSettings(prev => ({ ...prev, emailBody: e.target.value }))} disabled={isRunning} rows={3} />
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
                    <input ref={sigFileRef} type="file" accept="image/*,.pdf" className="hidden" onChange={handleSigFileChange} />
                    <Button variant="outline" size="sm" type="button" onClick={() => sigFileRef.current?.click()} disabled={isRunning}>
                      <Paperclip className="w-3.5 h-3.5 mr-1.5" />
                      {sigFileName ? sigFileName : 'Adjuntar archivo'}
                    </Button>
                    {sigFileName && (
                      <span className="text-xs text-muted-foreground truncate max-w-[180px]">{sigFileName}</span>
                    )}
                    <Button variant="outline" size="sm" type="button" onClick={handleSaveSig} disabled={isRunning || savingSig || !budget.meta.sellerId}>
                      {savingSig ? <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Save className="w-3.5 h-3.5 mr-1.5" />}
                      Guardar firma
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Validation errors */}
        {validationErrors.length > 0 && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-lg">
            <div className="flex items-center gap-2 text-red-700 font-medium mb-1">
              <AlertCircle className="w-4 h-4" />Errores de validación
            </div>
            <ul className="list-disc list-inside text-sm text-red-600 space-y-1">
              {validationErrors.map((e, i) => <li key={i}>{e}</li>)}
            </ul>
          </div>
        )}

        {/* Workflow progress */}
        {(isRunning || workflowResult) && (
          <div className="space-y-3 p-4 bg-muted/30 rounded-lg">
            <div className="text-sm font-medium">Estado del proceso</div>
            <div className="space-y-2">
              {(['generate', 'drive', 'email'] as const).map((step) => (
                <div key={step} className="flex items-center gap-3">
                  <span className={getStepDisplay(workflowState.steps[step]).color}>
                    {getStepDisplay(workflowState.steps[step]).icon}
                  </span>
                  <span className="text-sm flex-1">{workflowState.steps[step].name}</span>
                  {workflowState.steps[step].message && (
                    <span className="text-xs text-muted-foreground">{workflowState.steps[step].message}</span>
                  )}
                </div>
              ))}
            </div>
            {workflowResult && (
              <div className={`mt-3 p-2 rounded text-sm ${workflowResult.success ? 'bg-green-100 text-green-800' : workflowResult.partialSuccess ? 'bg-yellow-100 text-yellow-800' : 'bg-red-100 text-red-800'}`}>
                {workflowResult.summary}
              </div>
            )}
          </div>
        )}

        {/* Main action button */}
        <Button
          onClick={openPreview}
          disabled={isRunning || (!settings.saveToDrive && !settings.sendEmail)}
          className="w-full text-white"
          style={{ backgroundColor: company.primaryColor }}
        >
          {isRunning ? (
            <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Procesando...</>
          ) : (
            <><Send className="w-4 h-4 mr-2" />
              {settings.saveToDrive && settings.sendEmail ? 'Guardar y enviar presupuesto' : settings.saveToDrive ? 'Guardar en Drive' : 'Enviar por email'}
            </>
          )}
        </Button>
      </CardContent>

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
          previewNode={<NewEquipmentPreview />}
        />
      )}
    </Card>
  );
}
